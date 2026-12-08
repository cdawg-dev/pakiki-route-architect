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
const markerPattern = new RegExp('!3d(' + number + ')!4d(' + number + ')(?=[!/]|$)', 'g');

function readCoordinates(value: string) {
  const coord = value.trim().match(coordPattern)?.slice(1).map(Number);
  return isCoord(coord) ? coord : null;
}

export function googleMapsInput(value: string): { name: string; coord: Coordinates | null } | 'unresolved' | null {
  let url: URL;
  try { url = new URL(value.trim()); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  if (url.hostname === 'maps.app.goo.gl' || (url.hostname === 'goo.gl' && url.pathname.startsWith('/maps/')))
    return 'unresolved';
  if (!/^(?:(?:www|maps)\.)?google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})$/.test(url.hostname)) return null;
  if (!(url.pathname === '/maps' || url.pathname.startsWith('/maps/') ||
      (url.hostname.startsWith('maps.') && url.pathname === '/'))) return null;
  if (url.pathname.startsWith('/maps/dir')) return 'unresolved';
  let path: string;
  try { path = decodeURIComponent(url.pathname.replace(/\+/g, ' ')); } catch { return 'unresolved'; }
  const query = url.searchParams.get('query')?.trim() || url.searchParams.get('q')?.trim();
  const place = path.match(/^\/maps\/(?:place|search)\/([^/@]+)/)?.[1]?.trim();
  const explicit = query || place || '';
  const coord = readCoordinates(explicit);
  if (coord) return { name: coord.join(', '), coord };
  // @lat,lng is the camera position, not necessarily the pin. Only use explicit marker data.
  if (path.startsWith('/maps/place/')) {
    const markers = [...path.matchAll(markerPattern)].map(m => m.slice(1).map(Number));
    if (markers.length === 1 && isCoord(markers[0]))
      return { name: place || markers[0].join(', '), coord: markers[0] };
  }
  return explicit && !coordPattern.test(explicit) && !explicit.startsWith('place_id:')
    ? { name: explicit, coord: null } : 'unresolved';
}

export function parsePointInput(input: string, previous?: Stop): Stop {
  const original = input.trim();
  const maps = googleMapsInput(original);
  const name = maps && maps !== 'unresolved' ? maps.name : original;
  if (!name) return blankStop();
  if (maps && maps !== 'unresolved' && maps.coord) return { name, coord: maps.coord };
  if (previous?.name === name) return previous;
  if (coordPattern.test(name)) return { name, coord: readCoordinates(name) };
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

const fingerprint = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/\b(?:rd|st|ave|dr|ln|hwy)\b/g, m => ({ rd: 'road', st: 'street', ave: 'avenue', dr: 'drive', ln: 'lane', hwy: 'highway' })[m]!)
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function addressSearch(address: string) {
  const full = address.normalize('NFC').replace(/\s+/g, ' ').trim();
  const nz = /(?:[\s,])(?:new zealand|nz)$/i.test(full);
  let short = nz ? full.replace(/[\s,]+(?:new zealand|nz)$/i, '') : full;
  const postcode = nz ? short.match(/(?:,|\s)(\d{4})$/)?.[1] : undefined;
  if (postcode) short = short.replace(/[\s,]+\d{4}$/, '');
  const parts = short.split(',').map(part => part.trim()).filter(Boolean);
  const numbered = /^(?:(?:unit|flat|apt|suite)\s+\S+\s+)?(?:\d+[a-z]?\/)?(\d+[a-z]?(?:-\d+[a-z]?)?)\s+(\p{L}.*)$/iu;
  const addressAt = parts.findIndex(part => numbered.test(part));
  const match = addressAt < 0 ? null : parts[addressAt].match(numbered);
  const fallback = match ? [...new Set([match[1] + ' ' + match[2], ...parts.slice(addressAt + 1)])].join(', ') : short;
  return { full, fallback, nz, postcode, house: match?.[1], street: match && fingerprint(match[2]) };
}

type PlaceSearch = { results: Stop[]; approximate: boolean };
type Feature = { geometry?: { coordinates?: number[] }; properties?: {
  name?: string; street?: string; housenumber?: string; district?: string; city?: string;
  locality?: string; state?: string; postcode?: string; country?: string; countrycode?: string;
} };
const searches = new Map<string, PlaceSearch>();

async function searchPhoton(q: string, signal: AbortSignal, nz = false): Promise<Feature[]> {
  const url = new URL(import.meta.env.VITE_GEOCODER_URL || 'https://photon.komoot.io/api/');
  url.searchParams.set('q', q);
  url.searchParams.set('limit', '5');
  if (nz) url.searchParams.set('countrycode', 'NZ');
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Place search unavailable. Enter coordinates or drop a map pin.');
  const data = await response.json() as { features: Feature[] };
  if (!Array.isArray(data.features)) throw new Error('Invalid place search response.');
  return data.features;
}

export async function searchPlaces(query: string, signal: AbortSignal): Promise<PlaceSearch> {
  const { full, fallback, nz, postcode, house, street } = addressSearch(query);
  const key = full.toLowerCase();
  const cached = searches.get(key);
  if (cached) return cached;
  const candidates = (features: Feature[]) => features.flatMap(f => {
    const [lng, lat] = f.geometry?.coordinates ?? [];
    const coord = [lat, lng];
    if (!isCoord(coord)) return [];
    const p = f.properties ?? {};
    if (nz && p.countrycode && p.countrycode.toUpperCase() !== 'NZ') return [];
    const address = [p.housenumber, p.street].filter(Boolean).join(' ');
    const addressStreet = fingerprint(p.street ?? '');
    const exact = !!(house && street && addressStreet &&
      p.housenumber?.toLowerCase() === house.toLowerCase() &&
      (street === addressStreet || street.startsWith(addressStreet + ' ')) &&
      (!postcode || p.postcode === postcode));
    const name = [...new Set([p.name, address, p.locality, p.district, p.city, p.state, p.postcode, p.country].filter(Boolean))].join(', ');
    return [{ stop: { name: name || String(coord), coord }, exact }];
  });
  const found = candidates(await searchPhoton(full, signal));
  if (fallback && fallback !== full && (!found.length || (house && !found.some(f => f.exact)))) {
    try { found.push(...candidates(await searchPhoton(fallback, signal, nz))); }
    catch (error) { if (!found.length || signal.aborted) throw error; }
  }
  const exact = found.some(f => f.exact), seen = new Set<string>();
  const results = found.sort((a,b) => Number(b.exact) - Number(a.exact)).filter(({ stop }) => {
    const id = String(stop.coord);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }).slice(0, 5).map(f => f.stop);
  const response = { results, approximate: !!house && !exact };
  if (results.length) {
    if (searches.size >= 100) searches.clear();
    searches.set(key, response);
  }
  return response;
}
