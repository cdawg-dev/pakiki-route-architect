import type { Day, Stop, Trip } from '../types/itinerary';
import { id, isCoord, newDay, newTrip } from './trips';

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid trip data.');
  return value as Record<string, unknown>;
}
export function readStop(value: unknown): Stop {
  const s = record(value);
  if (typeof s.name !== 'string' || (s.coord !== null && !isCoord(s.coord))) throw new Error('Invalid stop.');
  return { name: s.name, coord: s.coord };
}
export function readDay(value: unknown): Day {
  const d = record(value);
  if (!Array.isArray(d.waypoints)) throw new Error('Expected an ordered waypoint list.');
  return { ...newDay(readStop(d.origin)), destination: readStop(d.destination), waypoints: d.waypoints.map(readStop),
    notes: typeof d.notes === 'string' ? d.notes : '', overnight: typeof d.overnight === 'string' ? d.overnight : '' };
}

export interface ShareOptions { notes: boolean; overnight: boolean; packing: boolean }
export const privateDefaults: ShareOptions = { notes: false, overnight: false, packing: false };
export function snapshot(trip: Trip, include: ShareOptions) {
  return JSON.stringify({ version: 1, title: trip.title, unit: trip.unit,
    days: trip.days.map(d => ({
      origin: d.origin, waypoints: d.waypoints, destination: d.destination,
      ...(include.overnight && { overnight: d.overnight }), ...(include.notes && { notes: d.notes }),
    })), ...(include.packing && { packing: trip.packing.map(({ name, checked }) => ({ name, checked })) }) });
}

export function readSnapshot(json: string): Trip {
  if (json.length > 2_000_000) throw new Error('Trip file exceeds 2 MB.');
  const data = record(JSON.parse(json));
  if (data.version !== 1 || typeof data.title !== 'string' || !Array.isArray(data.days) ||
      !data.days.length || data.days.length > 365) throw new Error('Expected a version 1 Pakiki trip with 1 to 365 days.');
  const trip = newTrip(data.title, data.days.map(readDay));
  trip.unit = data.unit === 'mi' ? 'mi' : 'km';
  if (Array.isArray(data.packing)) trip.packing = data.packing.map(item => {
    const p = record(item);
    if (typeof p.name !== 'string') throw new Error('Invalid packing item.');
    return { id: id(), name: p.name, checked: p.checked === true };
  });
  return trip;
}

export function shareUrl(json: string, page: string): string | null {
  const url = new URL(page);
  url.searchParams.delete('embed');
  url.hash = 'trip=' + encodeURIComponent(json);
  return url.href.length <= 8000 ? url.href : null;
}
