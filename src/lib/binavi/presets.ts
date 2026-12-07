import { readTable } from '../importer';
import type { Preset } from './course';

export function readPresets(text: string): Preset[] {
  const { headers, rows } = readTable(text, true);
  const keys = headers.map(h => h.trim().toLowerCase());
  for (const key of ['name', 'lat', 'lon', 'category', 'notes', 'radius_km']) {
    const count = keys.filter(h => h === key).length;
    if (!count && ['name','lat','lon'].includes(key)) throw new Error('Missing required CSV column: ' + key);
    if (count > 1) throw new Error('Duplicate CSV column: ' + key);
  }
  return rows.map((row,i) => {
    const fail = (msg: string): never => { throw new Error('CSV row ' + (i+2) + ': ' + msg); };
    if (row.length > keys.length) fail('too many fields. Quote names or notes that contain commas.');
    const field = (key: string) => row[keys.indexOf(key)]?.trim() ?? '';
    const number = (key: string, min: number, max: number) => {
      const s = field(key), n = Number(s);
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s) || !Number.isFinite(n) || n < min || n > max)
        fail(key + ' must be ' + (max === Infinity ? 'a nonnegative decimal number.' : 'a decimal between ' + min + ' and ' + max + '.'));
      return n;
    };
    const name = field('name');
    if (!name) fail('enter a stop name.');
    return { name, coord: [number('lat', -90, 90), number('lon', -180, 180)], category: field('category'),
      notes: field('notes'), radiusKm: field('radius_km') ? number('radius_km', 0, Infinity) : undefined };
  });
}
