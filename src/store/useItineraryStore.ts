import { create } from 'zustand';
import type { Day, Library, RouteResult, Trip } from '../types/itinerary';
import { newDay, newLibrary } from '../lib/trips';
import { loadElevation, routeKey, routeLeg } from '../lib/routing';
import { libraryKey, loadLibrary, saveLibrary } from './storage';

type Job = { revision: number; status: 'routing' | 'error'; message?: string };
type DayEdit = Partial<Pick<Day, 'origin' | 'destination' | 'waypoints' | 'notes' | 'overnight'>>;
type TripEdit = Partial<Pick<Trip, 'title' | 'unit' | 'packing'>>;
interface ItineraryState {
  library: Library;
  ready: boolean;
  storageStatus: string;
  jobs: Record<string, Job>;
  undo: { tripId: string; days: Day[]; selectedId: string } | null;
  selectTrip(id: string): void;
  addTrip(trip: Trip): void;
  removeTrip(id: string): void;
  editTrip(patch: TripEdit): void;
  selectDay(id: string): void;
  addDay(): void;
  removeDay(id: string): void;
  moveDay(id: string, by: number): void;
  updateDay(id: string, patch: DayEdit): void;
  retryDay(id: string): void;
  retryProfile(id: string): Promise<void>;
  importDays(days: Day[], replace: boolean): void;
  undoImport(): void;
}
export function activeTrip(s: Pick<ItineraryState, 'library'>) {
  return s.library.trips.find(t => t.id === s.library.activeId)!;
}
function replaceTrip(lib: Library, trip: Trip): Library {
  return { ...lib, trips: lib.trips.map(t => t.id === trip.id ? trip : t) };
}
export const useItineraryStore = create<ItineraryState>((set, get) => {
  function edit(fn: (t: Trip) => Trip) {
    const s = get(), trip = fn(activeTrip(s));
    set({ library: replaceTrip(s.library, { ...trip, updatedAt: Date.now() }), undo: null });
  }
  return {
    library: newLibrary(), ready: false, storageStatus: '', jobs: {}, undo: null,
    selectTrip: id => set(s => s.library.trips.some(t => t.id === id)
      ? { library: { ...s.library, activeId: id }, undo: null } : {}),
    addTrip: trip => set(s => ({ library: { ...s.library, activeId: trip.id, trips: [...s.library.trips, trip] }, undo: null })),
    removeTrip: id => set(s => {
      const trips = s.library.trips.filter(t => t.id !== id);
      return { undo: null, library: trips.length ? { ...s.library, trips,
        activeId: s.library.activeId === id ? trips[0].id : s.library.activeId } : newLibrary() };
    }),
    editTrip: patch => edit(t => ({ ...t, ...patch })),
    selectDay: id => set(s => {
      const t = activeTrip(s);
      if (t.selectedId === id || !t.days.some(d => d.id === id)) return {};
      return { library: replaceTrip(s.library, { ...t, selectedId: id }) };
    }),
    addDay: () => edit(t => {
      const day = newDay(t.days[t.days.length - 1].destination);
      return { ...t, days: [...t.days, day], selectedId: day.id };
    }),
    removeDay: id => edit(t => {
      const days = t.days.filter(d => d.id !== id);
      if (!days.length) days.push(newDay());
      return { ...t, days, selectedId: t.selectedId === id ? days[0].id : t.selectedId };
    }),
    moveDay: (id, by) => edit(t => {
      const days = [...t.days], from = days.findIndex(d => d.id === id), to = from + by;
      if (from < 0 || !Number.isInteger(to) || to < 0 || to >= days.length) return t;
      days.splice(to, 0, ...days.splice(from, 1));
      return { ...t, days };
    }),
    updateDay: (id, patch) => edit(t => ({ ...t, days: t.days.map(d => {
      if (d.id !== id) return d;
      const updated = { ...d, ...patch };
      if (routeKey(d) !== routeKey(updated)) {
        updated.revision++;
        updated.route = null;
      }
      return updated;
    }) })),
    retryDay: id => edit(t => ({ ...t, days: t.days.map(d => d.id === id
      ? { ...d, revision: d.revision + 1, route: null } : d) })),
    retryProfile: async id => {
      const trip = activeTrip(get()), saved = trip.days.find(d => d.id === id)?.route;
      if (!saved || saved.elevation) return;
      const elevation = await loadElevation(saved.geometry, saved.distanceM);
      if (!elevation) throw new Error('Elevation data is unavailable for this track.');
      set(s => {
        const owner = s.library.trips.find(t => t.id === trip.id);
        if (!owner || owner.days.find(d => d.id === id)?.route !== saved) return {};
        return { library: replaceTrip(s.library, { ...owner, days: owner.days.map(d => d.id === id
          ? { ...d, route: { ...saved, elevation, computedAt: Date.now() } } : d) }) };
      });
    },
    importDays: (days, replace) => set(s => {
      const t = activeTrip(s);
      if (!days.length) return {};
      return { undo: { tripId: t.id, days: t.days, selectedId: t.selectedId },
        library: replaceTrip(s.library, { ...t, days: replace ? days : [...t.days, ...days],
          selectedId: days[0].id, updatedAt: Date.now() }) };
    }),
    undoImport: () => set(s => {
      const t = activeTrip(s);
      if (!s.undo || s.undo.tripId !== t.id) return {};
      return { undo: null, library: replaceTrip(s.library, { ...t, days: s.undo.days,
        selectedId: s.undo.selectedId, updatedAt: Date.now() }) };
    }),
  };
});

// One worker services the active itinerary. Every completion is checked against
// the originating trip, stable day ID, revision and ordered coordinates.
export function startRouting(calculate = routeLeg) {
  const store = useItineraryStore;
  const cache = new Map<string, RouteResult>();
  let running = false, stopped = false;
  async function pump() {
    if (running || stopped || !store.getState().ready) return;
    const s = store.getState(), t = activeTrip(s);
    const day = t.days.find(d => !d.route && routeKey(d) && s.jobs[d.id]?.revision !== d.revision);
    if (!day) return;
    running = true;
    const key = routeKey(day)!;
    const finish = (result: RouteResult | null, message?: string) => {
      if (stopped) return;
      store.setState(current => {
        const trip = current.library.trips.find(x => x.id === t.id);
        const target = trip?.days.find(d => d.id === day.id);
        const jobs = { ...current.jobs };
        delete jobs[day.id];
        if (!trip || !target || target.revision !== day.revision || routeKey(target) !== key) return { jobs };
        if (!result) return { jobs: { ...jobs, [day.id]: { status: 'error', revision: day.revision, message } } };
        return { jobs, library: replaceTrip(current.library, { ...trip,
          days: trip.days.map(d => d.id === day.id ? { ...d, route: result } : d) }) };
      });
    };
    try {
      store.setState({ jobs: { ...s.jobs, [day.id]: { revision: day.revision, status: 'routing' } } });
      const cached = cache.get(key);
      const result = cached && cached.elevation && Date.now() - cached.computedAt < 6 * 3600000
        ? cached : await calculate(day);
      if (cache.size >= 48) cache.delete(cache.keys().next().value!);
      cache.set(key, result);
      finish(result);
    } catch (err) {
      finish(null, err instanceof Error ? err.message : 'Route service unavailable.');
    } finally {
      running = false;
      queueMicrotask(pump);
    }
  }
  const off = store.subscribe(() => queueMicrotask(pump));
  queueMicrotask(pump);
  return () => { stopped = true; off(); };
}

export async function initializePlanner() {
  const store = useItineraryStore;
  let count = 0;
  try {
    const library = await loadLibrary();
    store.setState({ library, ready: true });
    let received: Library | undefined;
    function persist(library: Library, previous?: Library) {
      const seq = ++count;
      void saveLibrary(library, previous).then(() => {
        if (seq === count) store.setState({ storageStatus: '' });
      }, () => {
        if (seq === count) store.setState({ storageStatus: 'Device storage is full or unavailable. Download a trip file to keep your edits.' });
      });
    }
    store.subscribe((next, prev) => {
      if (next.library !== prev.library && next.library !== received) persist(next.library, prev.library);
    });
    if (!localStorage.getItem(libraryKey)) persist(library);
    window.addEventListener('storage', async e => {
      if (e.key !== libraryKey || !e.newValue) return;
      const before = store.getState().library;
      try {
        const latest = await loadLibrary();
        if (store.getState().library !== before || localStorage.getItem(libraryKey) !== e.newValue) return;
        received = { ...latest, activeId: latest.trips.some(t => t.id === before.activeId) ? before.activeId : latest.activeId };
        store.setState({ library: received, undo: null });
      } catch { /* Keep the open draft usable during a storage interruption. */ }
    });
  } catch {
    // Preserve the original record if storage is blocked or a newer schema is encountered.
    store.setState({ ready: true, storageStatus: 'Could not open this device library. This session is temporary. Download a trip file to keep edits.' });
  }
  startRouting();
}
