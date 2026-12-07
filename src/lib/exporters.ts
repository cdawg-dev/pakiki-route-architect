import type { Day, Trip } from '../types/itinerary';
import { stopsOf } from './trips';

export function download(content: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const fileStem = (title: string) => title.replace(/[^\p{L}\p{N}-]+/gu, '-').slice(0, 80).replace(/^-|-$/g, '') || 'pakiki-trip';
export const escapeXml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function itineraryToGpx(days: Day[], name: string) {
  if (!days.length || days.some(d => !d.route)) throw new Error('Every exported day needs a completed route.');
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Pakiki Route Architect" xmlns="http://www.topografix.com/GPX/1/1">',
    '<trk><name>' + escapeXml(name) + '</name>',
    ...days.map(d => '<trkseg>\n' + d.route!.geometry.map(([lat, lon]) =>
      '<trkpt lat="' + lat + '" lon="' + lon + '"/>').join('\n') + '\n</trkseg>'),
    '</trk></gpx>'].join('\n');
}

function quote(value: string) {
  // Quoting alone does not stop a spreadsheet evaluating a text cell as a formula.
  const safe = /^(\s*[=+@-]|['\t\r])/.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function itineraryToCsv(trip: Trip) {
  const rows = trip.days.map((d, index) => [String(index + 1), d.origin.name,
    d.waypoints.map(p => p.name).join('; '), d.destination.name, d.route ? String(d.route.distanceM / 1000) : '',
    d.overnight, d.notes, JSON.stringify(stopsOf(d))]);
  return [['Day', 'Start', 'Waypoints', 'End', 'Distance (km)', 'Accommodation', 'Notes', 'Pakiki stops v1'], ...rows]
    .map(row => row.map(quote).join(',')).join('\r\n');
}
