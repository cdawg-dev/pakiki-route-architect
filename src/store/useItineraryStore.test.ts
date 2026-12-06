import { vi } from 'vitest';
import { exampleTrip, parsePointInput } from '../lib/geocoding';
import { routeKey } from '../lib/routing';
import { newDay, newLibrary } from '../lib/trips';
import type { Day, RouteResult } from '../types/itinerary';
import { result } from '../../tests/fixture';
import { loadLibrary, migrateLegacy, saveLibrary } from './storage';
import { activeTrip, startRouting, useItineraryStore as store } from './useItineraryStore';

const trip = () => activeTrip(store.getState());
beforeEach(() => {
  localStorage.clear();
  store.setState({ library: newLibrary(exampleTrip()), jobs: {}, undo: null, ready: true });
});
it('adds a day at the previous finish and reorders without changing its identity', () => {
  store.getState().addDay();
  const last = trip().days[2];
  expect(last.origin).toEqual(trip().days[1].destination);
  store.getState().moveDay(last.id, -1);
  expect(trip().days[1].id).toBe(last.id);
  store.getState().removeDay(last.id);
  expect(trip().days).toHaveLength(2);
});
it('migrates old drafts and discards placeholder coordinates and simulated metrics', () => {
  const raw = JSON.stringify({ state: { title: 'Tour', legs: [{
    origin: { name: 'Day 1 start', lat: 0, lng: 0 }, destination: { name: 'Clyde' },
    waypoints: [{ name: 'Mystery hut', lat: 10, lng: 20 }], elevationGainM: 9999,
  }] } });
  const t = migrateLegacy(raw).trips[0];
  expect(t.title).toBe('Tour');
  expect(t.days[0]).toMatchObject({ origin: { name: '', coord: null }, waypoints: [{ name: 'Mystery hut', coord: null }], route: null });
  expect(t.days[0].destination.coord).toBeTruthy();
});
it('saves and restores an offline track with its owning day and selected day', async () => {
  const lib = newLibrary(exampleTrip()), t = lib.trips[0];
  t.days[1].route = result(t.days[1], routeKey(t.days[1])!);
  t.selectedId = t.days[1].id;
  await saveLibrary(lib);
  expect(await loadLibrary()).toEqual(lib);
});
it('allows undoing a bulk replacement as one action', () => {
  const old = trip();
  store.getState().importDays([newDay()], true);
  expect(trip().days).toHaveLength(1);
  store.getState().undoImport();
  expect(trip().days).toEqual(old.days);
  expect(trip().selectedId).toEqual(old.selectedId);
});
it('preserves a trip created by a second tab when the older tab saves edits', async () => {
  const original = newLibrary(exampleTrip()), sharedCopy = exampleTrip();
  await saveLibrary(original);
  await saveLibrary({ ...original, trips: [...original.trips, sharedCopy], activeId: sharedCopy.id }, original);
  await saveLibrary({ ...original, trips: [{ ...original.trips[0], title: 'Revised' }] }, original);
  const restored = await loadLibrary();
  expect(restored.trips.map(t => t.id)).toEqual([original.activeId, sharedCopy.id]);
  expect(restored.trips[0].title).toBe('Revised');
});
it('ignores a late result after editing a reordered day, without overwriting the other ride', async () => {
  const original = trip().days[0], pending = new Map<string, (r: RouteResult) => void>();
  const calculate = vi.fn((d: Day) => new Promise<RouteResult>(resolve => pending.set(routeKey(d)!, resolve)));
  const stop = startRouting(calculate);
  try {
    await vi.waitFor(() => expect(calculate).toHaveBeenCalledTimes(1));
    store.getState().moveDay(original.id, 1);
    store.getState().updateDay(original.id, { destination: parsePointInput('St Arnaud') });
    pending.get(routeKey(original)!)!(result(original, routeKey(original)!));
    await vi.waitFor(() => expect(calculate).toHaveBeenCalledTimes(2));
    expect(trip().days.every(d => d.route === null)).toBe(true);
    const other = trip().days[0];
    pending.get(routeKey(other)!)!(result(other, routeKey(other)!));
    await vi.waitFor(() => expect(calculate).toHaveBeenCalledTimes(3));
    expect(trip().days[0].route?.key).toBe(routeKey(other));
    const changed = trip().days[1];
    pending.get(routeKey(changed)!)!(result(changed, routeKey(changed)!));
    await vi.waitFor(() => expect(trip().days[1].route?.key).toBe(routeKey(changed)));
    store.getState().editTrip({ unit: 'mi' });
    store.getState().updateDay(original.id, { notes: 'Water here.' });
    await Promise.resolve();
    expect(calculate).toHaveBeenCalledTimes(3);
  } finally { stop(); }
});
