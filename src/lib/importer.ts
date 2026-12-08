import { parsePointInput, parseWaypoints } from './geocoding';
import { readStop } from './snapshots';
import { newDay, stopsOf } from './trips';
import type { Day, Stop } from '../types/itinerary';

export const columns = ['start', 'waypoints', 'end', 'overnight', 'notes'] as const;
export type Column = typeof columns[number];
type Mapping = Record<Column, number>;
const aliases: Record<Column, RegExp> = { start: /^(start|origin|from)\b/i, end: /^(end|destination|finish|to)\b/i,
  waypoints: /waypoint|via/i, overnight: /accommodation|overnight|lodging/i, notes: /note/i };

function parseRows(input: string, delimiter: string) {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') {
      if (quoted && input[i + 1] === '"') { field += '"'; i++; }
      else if (quoted || field.length === 0) quoted = !quoted;
      else field += c;
    } else if (!quoted && c === delimiter) { row.push(field); field = ''; }
    else if (!quoted && (c === '\n' || c === '\r')) {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      if (row.some(s => s.trim())) rows.push(row);
      row = []; field = '';
    } else field += c;
  }
  if (quoted) throw new Error('Row ' + (rows.length + 1) + ': an opening quote is missing its closing quote.');
  row.push(field);
  if (row.some(s => s.trim())) rows.push(row);
  return rows;
}

export function readTable(text: string, header?: boolean) {
  if (!text.trim()) throw new Error('Paste rows or choose a file first.');
  if (text.length > 2_000_000) throw new Error('Import up to 2 MB at a time.');
  const rows = parseRows(text.replace(/^\uFEFF/, ''), /^[^\r\n]*\t/.test(text) ? '\t' : ',');
  const first = rows[0] ?? [];
  const hasHeader = header ?? (first.some(s => aliases.start.test(s)) || first.some(s => aliases.end.test(s)));
  const headers = hasHeader ? first : first.map((_, i) => 'Column ' + (i + 1));
  const mapping: Mapping = { start: 0, waypoints: first.length >= 3 ? 1 : -1,
    end: first.length >= 3 ? 2 : 1, overnight: -1, notes: -1 };
  if (hasHeader) for (const k of columns) mapping[k] = headers.findIndex(h => aliases[k].test(h.trim()));
  return { headers, hasHeader, rows: hasHeader ? rows.slice(1) : rows, mapping };
}

export function importPreview(table: ReturnType<typeof readTable>, mapping: Mapping) {
  if (mapping.start < 0 || mapping.end < 0 || mapping.start === mapping.end)
    throw new Error('Map Start and End to different columns.');
  if (!table.rows.length || table.rows.length > 365) throw new Error('Choose between 1 and 365 data rows.');
  const warnings: string[] = [];
  const stored = table.headers.indexOf('Pakiki stops v1');
  const days: Day[] = table.rows.map((row, index) => {
    const value = (key: Column) => {
      const s = row[mapping[key]] ?? '';
      return stored >= 0 ? s.replace(/^'(?=['\t\r]|\s*[=+@-])/, '') : s;
    };
    let saved: Stop[] = [];
    if (stored >= 0 && row[stored]) {
      const values: unknown = JSON.parse(row[stored]);
      if (!Array.isArray(values) || values.length < 2) throw new Error('Invalid saved stops on row ' + (index + 1));
      saved = values.map(readStop);
    }
    const middle = saved.slice(1, -1);
    const wp = value('waypoints');
    const waypoints = saved.length && wp === middle.map(s => s.name).join('; ')
      ? middle : parseWaypoints(wp, middle);
    const day: Day = { ...newDay(parsePointInput(value('start'), saved[0])), waypoints,
      destination: parsePointInput(value('end'), saved[saved.length - 1]),
      notes: value('notes'), overnight: value('overnight') };
    if (stopsOf(day).some(s => !s.coord))
      warnings.push('Day ' + (index + 1) + ': confirm missing places after import.');
    if (wp.includes(',') && !wp.includes(';') && waypoints.some(p => !p.coord))
      warnings.push('Day ' + (index + 1) + ': kept commas in one waypoint. Use semicolons for separate stops.');
    return day;
  });
  return { days, warnings };
}
