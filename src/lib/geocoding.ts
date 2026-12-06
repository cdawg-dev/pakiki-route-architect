import type { Coordinates, Stop } from '../types/itinerary';
import { blankStop, isCoord, newDay, newTrip } from './trips';

const places: Record<string, Coordinates> = {
  'Castle Hill Village': [-43.2291, 171.7153],
  'Arthurs Pass': [-42.9457, 171.5684],
  'Lake Coleridge': [-43.4027, 171.4914],
  'St Arnaud': [-41.8041, 172.8483],
  'Molesworth Station': [-42.2218, 173.0913],
  'Clyde': [-45.1882, 169.3175],
  'Alexandra': [-45.2495, 169.3803],
  'Chatto Creek': [-45.1686, 169.4953],
};
const number = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const coordPattern = new RegExp('^(' + number + ')\\s*,\\s*(' + number + ')$');
export function parsePointInput(input: string, previous?: Stop): Stop {
  const name = input.trim();
  if (!name) return blankStop();
  if (previous?.name === name) return previous;
  const pair = name.match(coordPattern);
  if (pair) {
    const coord = pair.slice(1).map(Number);
    return { name, coord: isCoord(coord) ? coord : null };
  }
  const key = Object.keys(places).find(key => key.toLowerCase() === name.toLowerCase());
  return key ? { name: key, coord: places[key] } : { name, coord: null };
}

export function parseWaypoints(text: string, previous: Stop[] = []) {
  return text.split(';').map(s => s.trim()).filter(Boolean)
    .map(s => parsePointInput(s, previous.find(p => p.name === s)));
}

export function exampleTrip() {
  const clyde = parsePointInput('Clyde');
  const alexandra = parsePointInput('Alexandra');
  return newTrip('Central Otago overnighter', [
    { ...newDay(clyde), destination: alexandra, overnight: 'Alexandra', notes: 'Check supplies before leaving town.' },
    { ...newDay(alexandra), destination: parsePointInput('Chatto Creek'), overnight: 'Chatto Creek' },
  ]);
}

const searches = new Map<string, Stop[]>();
export async function searchPlaces(query: string, signal: AbortSignal): Promise<Stop[]> {
  const q = query.trim();
  const cached = searches.get(q.toLowerCase());
  if (cached) return cached;
  const url = new URL(import.meta.env.VITE_GEOCODER_URL || 'https://photon.komoot.io/api/');
  url.searchParams.set('q', q);
  url.searchParams.set('limit', '5');
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Place search unavailable. Enter coordinates or drop a map pin.');
  const data = await response.json() as { features: { geometry: { coordinates: number[] };
    properties: { name?: string; city?: string; state?: string; country?: string } }[] };
  const found = data.features.flatMap(f => {
    const [lng, lat] = f.geometry.coordinates;
    const coord = [lat, lng];
    if (!isCoord(coord)) return [];
    const p = f.properties;
    const name = [...new Set([p.name, p.city, p.state, p.country].filter(Boolean))].join(', ');
    return [{ name: name || String(coord), coord }];
  });
  if (searches.size >= 100) searches.clear();
  searches.set(q.toLowerCase(), found);
  return found;
}
