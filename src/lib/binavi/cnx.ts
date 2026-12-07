import type { Coordinates, RouteResult } from '../../types/itinerary';
import { escapeXml } from '../exporters';
import { buildCourse, type Match } from './course';

export type Vertex = [lat: number, lon: number, heightM: number];
export function prepareTrack(route: Pick<RouteResult, 'geometry' | 'distanceM' | 'elevation'>) {
  const course = buildCourse(route.geometry);
  const samples = route.elevation?.samples ?? [];
  const hasElevation = route.distanceM > 0 && samples.length >= 2 && samples[0][0] === 0 &&
    Math.abs(samples[samples.length-1][0] - route.distanceM) < 0.001 &&
    samples.every(([m,h], i) => Number.isFinite(m) && Number.isFinite(h) && (!i || m > samples[i-1][0]));
  let j = 1;
  const vertices: Vertex[] = route.geometry.map(([lat,lon], i) => {
    // sampleTrack samples by horizontal fraction; makeElevation labels that fraction in provider metres.
    if (!hasElevation) return [lat,lon,0];
    const m = course.distances[i] / course.length * route.distanceM;
    while (j < samples.length-1 && samples[j][0] < m) j++;
    const [a,low] = samples[j-1], [b,high] = samples[j];
    return [lat,lon,low + (high-low)*Math.min(1, (m-a)/(b-a))];
  });
  return { course, vertices, hasElevation };
}

export function encodeTracks(vertices: Vertex[]) {
  const [lat,lon,h] = vertices[0];
  let y = Math.round(lat*1e7), x = Math.round(lon*1e7), dy = 0, dx = 0, z = 0;
  const base = Math.round(h*1000);
  const rows = [[(y/1e7).toFixed(7),(x/1e7).toFixed(7),base].join(',')];
  for (let i = 1; i < vertices.length; i++) {
    const [a,b,height] = vertices[i], ny = Math.round(a*1e7), nx = Math.round(b*1e7);
    const nz = Math.round((height*1000-base)/10);
    rows.push([ny-y-dy,nx-x-dx,nz-z].join(','));
    dy = ny-y; dx = nx-x; y = ny; x = nx; z = nz;
  }
  return rows.join(';') + ';';
}

export function decodeTracks(payload: string): Vertex[] {
  let x = 0, y = 0, mm = 0, dy = 0, dx = 0;
  return payload.replace(/;$/, '').split(';').map((row,i) => {
    const [a,b,c] = row.split(',').map(Number);
    if (i === 0) { y = Math.round(a*1e7); x = Math.round(b*1e7); mm = c; }
    else { dy += a; dx += b; y += dy; x += dx; mm += 10*c; }
    return [y/1e7, x/1e7, mm/1000];
  });
}
function pointXml([lat,lon]: Coordinates, name: string, type: number) {
  return '<Point><Lat>' + lat.toFixed(7) + '</Lat><Lng>' + lon.toFixed(7) +
    '</Lng><Type>' + type + '</Type><Descr>' + escapeXml(name) + '</Descr></Point>';
}
export async function writeCnx(track: ReturnType<typeof prepareTrack>, matches: Match[],
  { genericWaypoints = false } = {}) {
  const { course, vertices } = track;
  const tracks = encodeTracks(vertices);
  let ascent = 0, descent = 0;
  decodeTracks(tracks).forEach(([lat,lon,z], i) => {
    const [a,b,h] = vertices[i];
    if (Math.abs(lat-a)>5.01e-8 || Math.abs(lon-b)>5.01e-8 || Math.abs(z-h)>0.0051)
      throw new Error('Saved geometry failed the CNX round-trip check.');
    if (i) {
      const dz = h-vertices[i-1][2];
      ascent += Math.max(0,dz); descent += Math.min(0,dz);
    }
  });
  const points = matches.map(m => {
    const supply = ['water','food','resupply'].includes(m.stop.category?.toLowerCase() ?? '');
    return pointXml(m.coord, m.stop.name, !genericWaypoints && supply ? 7 : 0);
  });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode([tracks, ...points].join('\n')));
  const id = String(1000000n + new DataView(digest).getBigUint64(0) % 9000000n);
  // The standard BiNavi samples use singular PointCount before Points, and no Duration.
  const xml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Route>',
    '<Id>' + id + '</Id>',
    '<Distance>' + course.length.toFixed(2) + '</Distance>',
    '<Ascent>' + Math.round(ascent) + '</Ascent>',
    '<Descent>' + Math.round(descent) + '</Descent>',
    '<Encode>2</Encode>',
    '<Lang>0</Lang>',
    '<TracksCount>' + vertices.length + '</TracksCount>',
    '<Tracks>' + tracks + '</Tracks>',
    '<Navs />',
    '<PointCount>' + points.length + '</PointCount>',
    ...(points.length ? ['<Points>', ...points, '</Points>'] : ['<Points />']),
    '</Route>',
  ].join('\n');
  return { id, xml };
}
