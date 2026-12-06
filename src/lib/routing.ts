import type { Coordinates, Day, Elevation, Mode, RouteResult } from '../types/itinerary';
import { isCoord, stopsOf } from './trips';

const base = (import.meta.env.VITE_VALHALLA_URL || 'https://valhalla1.openstreetmap.de').replace(/\/$/, '');
const heightUrl = import.meta.env.VITE_ELEVATION_URL || base + '/height';
export function routeKey(day: Day): string | null {
  const points = stopsOf(day).map(s => s.coord);
  return points.every(isCoord) ? JSON.stringify([1, base, heightUrl, 'cross', points]) : null;
}

export function decodePolyline(shape: string): Coordinates[] {
  const points: Coordinates[] = [];
  let pos = 0, lat = 0, lng = 0;
  function delta() {
    let value = 0, shift = 0;
    while (pos < shape.length && shift <= 30) {
      const b = shape.charCodeAt(pos++) - 63;
      if (b < 0 || b > 63) break;
      value += (b & 31) * 2 ** shift;
      if (b < 32) return value % 2 ? -(value + 1) / 2 : value / 2;
      shift += 5;
    }
    throw new Error('The route service returned an incomplete track.');
  }
  while (pos < shape.length) {
    lat += delta();
    lng += delta();
    const point: Coordinates = [lat / 1e6, lng / 1e6];
    if (!isCoord(point)) throw new Error('Invalid track coordinates.');
    points.push(point);
  }
  return points;
}

function segmentMetres(a: Coordinates, b: Coordinates) {
  const rad = Math.PI / 180;
  const h = Math.sin((b[0] - a[0]) * rad / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Interpolate along the actual track so short, densely digitised turns do not
// receive a disproportionate share of the elevation samples.
export function sampleTrack(track: Coordinates[]) {
  const lengths = [0];
  for (let i = 1; i < track.length; i++)
    lengths.push(lengths[i - 1] + segmentMetres(track[i - 1], track[i]));
  const total = lengths[lengths.length - 1];
  const intervals = Math.max(1, Math.min(239, Math.ceil(total / 100)));
  let i = 1;
  return Array.from({ length: intervals + 1 }, (_, n) => {
    const m = total * n / intervals;
    while (i < track.length - 1 && lengths[i] < m) i++;
    const [a, b] = [track[i - 1], track[i]];
    const t = (m - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
    const dlng = ((b[1] - a[1] + 540) % 360) - 180;
    return { lat: a[0] + t * (b[0] - a[0]), lon: (a[1] + t * dlng + 540) % 360 - 180 };
  });
}

export function makeElevation(heights: unknown, count: number, distanceM: number): Elevation | null {
  if (!Array.isArray(heights) || heights.length !== count || count < 2 ||
      !heights.every(h => typeof h === 'number' && Number.isFinite(h) && h !== -32768)) return null;
  // A 3-sample median suppresses isolated DEM spikes. Preserve both endpoints.
  const samples: Elevation['samples'] = heights.map((h: number, i) => [
    distanceM * i / (count - 1), i === 0 || i === count - 1 ? h :
      [heights[i - 1], h, heights[i + 1]].sort((a, b) => a - b)[1],
  ]);
  let gainM = 0, lossM = 0;
  for (let i = 1; i < samples.length; i++) {
    const delta = samples[i][1] - samples[i - 1][1];
    gainM += Math.max(0, delta);
    lossM += Math.max(0, -delta);
  }
  return { samples, gainM, lossM };
}

interface Reply {
  error?: string;
  error_code?: number;
  height?: unknown;
  trip?: { summary: { length: number; time: number }; legs: { shape: string }[] };
}
class NoRoute extends Error {}

let nextRequest = 0;
async function post(url: string, payload: object): Promise<Reply> {
  // All jobs in this client share the same public-provider request budget.
  const now = Date.now();
  const start = Math.max(nextRequest, now);
  nextRequest = start + (import.meta.env.MODE === 'test' ? 0 : 1100);
  if (start > now) await new Promise(resolve => setTimeout(resolve, start - now));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (new URL(url, location.href).hostname === 'valhalla1.openstreetmap.de')
      headers['X-Client-Id'] = 'pakiki.net-route-architect';
    const r = await fetch(url, { method: 'POST', headers,
      body: JSON.stringify(payload), signal: controller.signal });
    if (r.status === 429 || r.status >= 500) throw new Error('Route service is busy. Try again shortly.');
    const data = await r.json() as Reply;
    if (!r.ok || data.error || data.error_code) {
      if ([170, 171, 441, 442].includes(data.error_code ?? -1) ||
          /no route|no path could be found|no suitable edges/i.test(data.error ?? ''))
        throw new NoRoute('No mapped path between these stops.');
      throw new Error(data.error || 'Route service rejected these stops.');
    }
    return data;
  } catch (error) {
    if (controller.signal.aborted || error instanceof TypeError)
      throw new Error('Cannot reach the routing service. Check your connection and retry.');
    throw error;
  } finally { clearTimeout(timeout); }
}

export async function loadElevation(geometry: Coordinates[], distanceM: number) {
  const shape = sampleTrack(geometry);
  const data = await post(heightUrl, { shape });
  return makeElevation(data.height, shape.length, distanceM);
}

export async function routeLeg(day: Day): Promise<RouteResult> {
  const key = routeKey(day);
  if (!key) throw new Error('Confirm all stops first.');
  const locations = stopsOf(day).map(({ coord }) => ({ lat: coord![0], lon: coord![1], type: 'break' }));
  const request = (costing: Mode) => post(base + '/route', { locations, costing, units: 'kilometers',
    shape_format: 'polyline6', directions_type: 'none',
    ...(costing === 'bicycle' ? { costing_options: { bicycle: { bicycle_type: 'Cross' } } } : {}) });
  let mode: Mode = 'bicycle', response: Reply;
  try { response = await request(mode); }
  catch (e) {
    if (!(e instanceof NoRoute)) throw e;
    mode = 'pedestrian';
    response = await request(mode);
  }
  const trip = response.trip;
  if (!trip?.legs?.length || !Number.isFinite(trip.summary?.length) || trip.summary.length < 0 ||
      !Number.isFinite(trip.summary.time) || trip.summary.time < 0) throw new Error('Invalid route response.');
  const geometry: Coordinates[] = [];
  for (const leg of trip.legs) {
    if (typeof leg.shape !== 'string' || !leg.shape.length) throw new Error('Route service omitted a track section.');
    for (const p of decodePolyline(leg.shape)) {
      const prev = geometry[geometry.length - 1];
      if (!prev || p[0] !== prev[0] || p[1] !== prev[1]) geometry.push(p);
    }
  }
  if (geometry.length < 2) throw new Error('Choose two distinct stops on the route network.');
  const distanceM = trip.summary.length * 1000;
  let elevation: Elevation | null = null;
  try {
    elevation = await loadElevation(geometry, distanceM);
  } catch { /* The track and provider time are still usable without a profile. */ }
  return { key, provider: base, mode, distanceM, seconds: trip.summary.time, geometry, elevation, computedAt: Date.now() };
}
