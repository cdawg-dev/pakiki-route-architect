import type { Coordinates } from '../../types/itinerary';
import { isCoord } from '../trips';

export interface Preset {
  name: string;
  coord: Coordinates;
  category?: string;
  notes?: string;
  radiusKm?: number;
}
type Vector = [number, number, number];
const rad = Math.PI / 180, radius = 6371008.8, epsilon = 1e-6;
function vector([lat, lon]: Coordinates): Vector {
  const a = lat * rad, b = lon * rad;
  return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)];
}
function cross(a: Vector, b: Vector): Vector {
  return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
}
const dot = (a: Vector, b: Vector) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const angle = (a: Vector, b: Vector) => Math.atan2(Math.hypot(...cross(a,b)), dot(a,b));

interface Edge { a: Vector; b: Vector; tangent: Vector; start: number; arc: number }
export function buildCourse(track: Coordinates[]) {
  const edges: Edge[] = [], distances: number[] = [0], seen = new Set<string>();
  let length = 0, retraced = false;
  if (!track.every(isCoord)) throw new Error('Saved course has invalid coordinates.');
  for (let i = 1; i < track.length; i++) {
    const a = vector(track[i-1]), b = vector(track[i]);
    const n = cross(a,b), norm = Math.hypot(...n), arc = Math.atan2(norm, dot(a,b));
    if (Math.PI - arc < 1e-12) throw new Error('Opposite points on Earth cannot define a unique course segment.');
    if (arc > 1e-14) {
      const key = [track[i-1].join(','), track[i].join(',')].sort().join(';');
      if (seen.has(key)) retraced = true;
      seen.add(key);
      const tangent = cross([n[0]/norm, n[1]/norm, n[2]/norm], a);
      edges.push({ a, b, arc, tangent, start: length });
      length += arc * radius;
    }
    distances.push(length);
  }
  if (!length) throw new Error('A course needs at least two distinct track positions.');
  return { edges, length, distances, retraced };
}
export type Course = ReturnType<typeof buildCourse>;

function project(p: Vector, e: Edge) {
  const t = Math.atan2(dot(p, e.tangent), dot(p, e.a));
  const interior = t > 0 && t < e.arc;
  const u = interior ? t : dot(p,e.a) >= dot(p,e.b) ? 0 : e.arc;
  const v: Vector = interior ? [0,1,2].map(i => e.a[i]*Math.cos(t) + e.tangent[i]*Math.sin(t)) as Vector
    : u === 0 ? e.a : e.b;
  const coord: Coordinates = [Math.atan2(v[2], Math.hypot(v[0],v[1]))/rad, Math.atan2(v[1],v[0])/rad];
  return { coord, along: e.start + u*radius, off: angle(p,v)*radius };
}
export interface Match extends ReturnType<typeof project> { stop: Preset; warnings: string[] }

export function matchStops(course: Course, stops: Preset[], maxKm: number) {
  if (!Number.isFinite(maxKm) || maxKm < 0) throw new Error('Enter a radius of zero or more kilometres.');
  const matches: Match[] = [], identities = new Set<string>();
  for (const stop of stops) {
    const p = vector(stop.coord), limit = Math.min(maxKm, stop.radiusKm ?? maxKm)*1000;
    const hits = new Map<number, ReturnType<typeof project>>();
    const { edges } = course;
    for (let i = 0; i < edges.length; i += 64) {
      const end = Math.min(i+64, edges.length);
      const span = (edges[end]?.start ?? course.length) - edges[i].start;
      if (angle(p, edges[i].a)*radius > span + limit + epsilon) continue;
      for (let j = i; j < end; j++) {
        const foot = project(p, edges[j]);
        if (foot.off <= limit + epsilon) hits.set(j, foot);
      }
    }
    let best: ReturnType<typeof project> | undefined;
    for (const f of hits.values()) {
      if (!best || Math.round(f.off*1e6) < Math.round(best.off*1e6)) best = f;
    }
    if (!best) continue;
    const key = JSON.stringify([stop.name, ...best.coord.map(v => v.toFixed(7))]);
    if (identities.has(key)) continue;
    identities.add(key);
    const warnings: string[] = [], passes: number[] = [];
    for (const [j, f] of hits) {
      // Only a local minimum is another pass; adjacent vertices on a straight are not.
      const edge = edges[j];
      if (f.along-edge.start < epsilon && (hits.get(j-1)?.off ?? Infinity) < f.off-epsilon) continue;
      if (edge.start+edge.arc*radius-f.along < epsilon && (hits.get(j+1)?.off ?? Infinity) < f.off-epsilon) continue;
      if (Math.abs(f.along-best.along) < 500 || passes.some(m => Math.abs(f.along-m) < 500)) continue;
      passes.push(f.along);
      const same = angle(vector(best.coord),vector(f.coord))*radius < 0.01;
      warnings.push('Also near another pass at km ' + (f.along/1000).toFixed(2) +
        (same ? '; coordinate-only points cannot distinguish these visits.' : '.'));
    }
    matches.push({ ...best, stop, warnings });
  }
  matches.sort((a,b) => a.along-b.along);
  for (let i = 0; i < matches.length; i++) for (let j = i+1; j < matches.length; j++) {
    const a = matches[i], b = matches[j];
    if (b.along-a.along <= 100 || angle(vector(a.coord),vector(b.coord))*radius <= 100) {
      a.warnings.push('Within 100 m of ' + b.stop.name + '.');
      b.warnings.push('Within 100 m of ' + a.stop.name + '.');
    }
  }
  return matches;
}
