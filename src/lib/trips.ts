import type { Coordinates, Day, Library, Stop, Trip, Unit } from '../types/itinerary';

export const id = () => crypto.randomUUID();
export const blankStop = (): Stop => ({ name: '', coord: null });
export const stopsOf = (day: Day) => [day.origin, ...day.waypoints, day.destination];
export const isCoord = (v: unknown): v is Coordinates =>
  Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) &&
  Math.abs(v[0]) <= 90 && Math.abs(v[1]) <= 180;

export const newDay = (origin = blankStop()): Day => ({
  id: id(), origin, waypoints: [], destination: blankStop(),
  overnight: '', notes: '', route: null, revision: 0,
});

export function newTrip(title = 'My bikepacking trip', days = [newDay()]): Trip {
  return { id: id(), title, days, selectedId: days[0].id, unit: 'km', packing: [], updatedAt: Date.now() };
}

export function newLibrary(trip = newTrip()): Library {
  return { version: 1, trips: [trip], activeId: trip.id };
}

export function copyTrip(trip: Trip): Trip {
  const days = trip.days.map(day => ({ ...day, id: id() }));
  return { ...newTrip(trip.title + ' (copy)', days), unit: trip.unit,
    packing: trip.packing.map(item => ({ ...item, id: id() })) };
}

export function distance(metres: number, unit: Unit): string {
  return (metres / (unit === 'mi' ? 1609.344 : 1000)).toLocaleString('en-NZ', {
    minimumFractionDigits: 1, maximumFractionDigits: 1,
  }) + ' ' + unit;
}

export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return Math.floor(minutes / 60) + 'h ' + String(minutes % 60).padStart(2, '0') + 'm';
}

export function totals(trip: Trip) {
  const sum = { metres: 0, seconds: 0, gain: 0, loss: 0, routed: 0, profiled: 0 };
  for (const { route } of trip.days) {
    if (!route) continue;
    sum.routed++;
    sum.metres += route.distanceM;
    sum.seconds += route.seconds;
    if (route.elevation) {
      sum.profiled++;
      sum.gain += route.elevation.gainM;
      sum.loss += route.elevation.lossM;
    }
  }
  return sum;
}

export function mapsLink(day: Day): string | undefined {
  if (!day.route || stopsOf(day).some(s => !s.coord)) return;
  const params = new URLSearchParams({ api: '1', origin: String(day.origin.coord),
    destination: String(day.destination.coord), travelmode: day.route.mode === 'bicycle' ? 'bicycling' : 'walking' });
  if (day.waypoints.length) params.set('waypoints', day.waypoints.map(s => String(s.coord)).join('|'));
  return 'https://www.google.com/maps/dir/?' + params;
}
