import type { Day, Library, RouteResult, Stop, Trip } from '../types/itinerary';
import { parsePointInput } from '../lib/geocoding';
import { readDay, record } from '../lib/snapshots';
import { routeKey } from '../lib/routing';
import { blankStop, isCoord, newDay, newLibrary, newTrip } from '../lib/trips';

export const libraryKey = 'pakiki-library-v1';
const legacyKey = 'pakiki-itinerary';
const trackPrefix = 'pakiki-track:';
const saved = new Set<string>();
const inFlight = new Map<string, Promise<void>>();
type StoredTrip = Omit<Trip, 'days'> & { days: (Omit<Day, 'route'> & { ref?: string })[] };
const trackRef = (r: RouteResult) => r.key + ':' + r.computedAt;
let connection: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  if (!connection) connection = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('pakiki-tracks', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('tracks');
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => reject(new Error('Track storage unavailable.'));
  });
  return connection;
}

async function trackWrite(ref: string, route: RouteResult) {
  try {
    const db = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('tracks', 'readwrite');
      tx.objectStore('tracks').put(route, ref);
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } catch { localStorage.setItem(trackPrefix + ref, JSON.stringify(route)); }
  saved.add(ref);
}

async function trackRead(ref: string): Promise<RouteResult | null> {
  let value;
  try {
    const db = await database();
    value = await new Promise((resolve, reject) => {
      const req = db.transaction('tracks').objectStore('tracks').get(ref);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch { /* Private browsing can limit IndexedDB. */ }
  value ??= JSON.parse(localStorage.getItem(trackPrefix + ref) || 'null');
  const r = value as RouteResult | null;
  if (!r || !Array.isArray(r.geometry) || r.geometry.length < 2 || !r.geometry.every(isCoord) ||
      !Number.isFinite(r.distanceM) || !Number.isFinite(r.seconds) || !['bicycle','pedestrian'].includes(r.mode) ||
      (r.elevation && (!Array.isArray(r.elevation.samples) || !r.elevation.samples.every(p =>
        Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))))) return null;
  saved.add(ref);
  return r;
}

export async function saveLibrary(lib: Library, previous?: Library) {
  const pending: Promise<void>[] = [];
  const raw = localStorage.getItem(libraryKey);
  const latest = previous && raw ? record(JSON.parse(raw)) : null;
  if (latest && (latest.version !== 1 || !Array.isArray(latest.trips))) throw new Error('Unknown library format.');
  const disk = new Map<string, StoredTrip>();
  if (latest && Array.isArray(latest.trips)) for (const t of latest.trips) disk.set(t.id, t);
  for (const old of previous?.trips ?? []) {
    if (!lib.trips.some(t => t.id === old.id)) disk.delete(old.id);
  }
  // An older tab editing its trip must preserve other trips added in the meantime.
  for (const trip of lib.trips) {
    if (latest && previous?.trips.includes(trip)) continue;
    const days = trip.days.map(({ route, ...day }) => {
      if (!route) return day;
      const ref = trackRef(route);
      if (!saved.has(ref)) {
        const task = inFlight.get(ref) ?? trackWrite(ref, route).finally(() => inFlight.delete(ref));
        inFlight.set(ref, task);
        pending.push(task);
      }
      return { ...day, ref };
    });
    disk.set(trip.id, { ...trip, days });
  }
  localStorage.setItem(libraryKey, JSON.stringify({ ...lib, trips: Array.from(disk.values()) }));
  await Promise.all(pending);
  if (!previous || !latest) return;
  const replaced = previous.trips.filter(t => !lib.trips.includes(t));
  const refs = new Set(replaced.flatMap(t => t.days.flatMap(d => d.route ? [trackRef(d.route)] : [])));
  if (!refs.size) return;
  const db = await database().catch(() => null);
  // Another tab or an undo may have restored a reference while IndexedDB was opening.
  const current = JSON.parse(localStorage.getItem(libraryKey) || '{}') as { trips?: StoredTrip[] };
  for (const t of current.trips ?? []) for (const d of t.days) if (d.ref) refs.delete(d.ref);
  for (const ref of refs) {
    saved.delete(ref);
    localStorage.removeItem(trackPrefix + ref);
    db?.transaction('tracks', 'readwrite').objectStore('tracks').delete(ref);
  }
}

export function migrateLegacy(raw: string): Library {
  const state = record(record(JSON.parse(raw)).state);
  if (!Array.isArray(state.legs)) throw new Error('Unrecognised itinerary.');
  const point = (input: unknown): Stop => {
    const p = record(input);
    const name = typeof p.name === 'string' ? p.name : '';
    return /^Day \d+ (start|finish)$/i.test(name) ? blankStop() : parsePointInput(name);
  };
  const days = state.legs.map(input => {
    const d = record(input);
    return { ...newDay(point(d.origin)), destination: point(d.destination),
      waypoints: Array.isArray(d.waypoints) ? d.waypoints.map(point) : [] };
  });
  return newLibrary(newTrip(typeof state.title === 'string' ? state.title : undefined, days.length ? days : undefined));
}

export async function loadLibrary(): Promise<Library> {
  const raw = localStorage.getItem(libraryKey);
  if (!raw) {
    const legacy = localStorage.getItem(legacyKey);
    return legacy ? migrateLegacy(legacy) : newLibrary();
  }
  const data = record(JSON.parse(raw));
  if (data.version !== 1 || !Array.isArray(data.trips) || !data.trips.length) throw new Error('Unknown library format.');
  const trips = await Promise.all(data.trips.map(async input => {
    const t = record(input);
    if (!Array.isArray(t.days) || !t.days.length || typeof t.id !== 'string') throw new Error('Missing trip data.');
    const days = await Promise.all(t.days.map(async input => {
      const d = record(input), day = readDay(d);
      if (typeof d.id === 'string') day.id = d.id;
      day.revision = Number(d.revision) || 0;
      if (typeof d.ref === 'string') {
        const route = await trackRead(d.ref);
        if (route && route.key === routeKey(day)) day.route = route;
      }
      return day;
    }));
    const trip = newTrip(typeof t.title === 'string' ? t.title : undefined, days);
    trip.id = t.id;
    trip.unit = t.unit === 'mi' ? 'mi' : 'km';
    trip.updatedAt = Number(t.updatedAt) || Date.now();
    trip.selectedId = days.find(d => d.id === t.selectedId)?.id ?? days[0].id;
    if (Array.isArray(t.packing)) trip.packing = t.packing.filter(p =>
      p && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.checked === 'boolean');
    return trip;
  }));
  return { version: 1, trips, activeId: trips.find(t => t.id === data.activeId)?.id ?? trips[0].id };
}
