import type { Coordinates, Day, RouteResult } from '../src/types/itinerary';

// Encode each leg from its own origin, as the Valhalla wire format does.
export function encode(points: Coordinates[]) {
  let lat = 0, lng = 0, shape = '';
  function delta(value: number) {
    let v = value < 0 ? -2 * value - 1 : 2 * value;
    while (v >= 32) { shape += String.fromCharCode(63 + 32 + (v % 32)); v = Math.floor(v / 32); }
    shape += String.fromCharCode(63 + v);
  }
  for (const [a, b] of points) {
    const x = Math.round(a * 1e6), y = Math.round(b * 1e6);
    delta(x - lat); delta(y - lng); lat = x; lng = y;
  }
  return shape;
}

export function result(day: Day, key: string, patch: Partial<RouteResult> = {}): RouteResult {
  return { key, computedAt: Date.now(), provider: 'fixture', mode: 'bicycle', distanceM: 12450,
    seconds: 3599, geometry: [day.origin.coord!, ...day.waypoints.map(s => s.coord!), day.destination.coord!],
    elevation: { samples: [[0, 42], [12450, 62]], gainM: 20, lossM: 0 }, ...patch };
}
