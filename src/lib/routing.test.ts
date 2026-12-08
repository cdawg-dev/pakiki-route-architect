import { vi } from 'vitest';
import { decodePolyline, makeElevation, routeKey, routeLeg, sampleTrack } from './routing';
import { exampleTrip, parsePointInput, parseWaypoints } from './geocoding';
import { duration } from './trips';
import { encode } from '../../tests/fixture';
import type { Coordinates } from '../types/itinerary';

const day = exampleTrip().days[0];
const middle = parsePointInput('-45.2, 169.35');
const payload = { trip: { summary: { length: 12.45, time: 3599 }, legs: [
  { shape: encode([day.origin.coord!, middle.coord!]) }, { shape: encode([middle.coord!, day.destination.coord!]) },
] } };
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const limit = { error_code: 154, error: 'Path distance exceeds the max distance limit: 150000 meters' };
const longDay = { ...day, origin: parsePointInput('0,0'), waypoints: [parsePointInput('0,1')],
  destination: parsePointInput('0,2') };
function section(points: Coordinates[], length: number, time: number) {
  return response({ trip: { summary: { length, time }, legs: [{ shape: encode(points) }] } });
}
afterEach(() => vi.unstubAllGlobals());
describe('stop resolution and Valhalla', () => {
  it('distinguishes unresolved stops from valid zero coordinates and keeps comma pairs intact', () => {
    expect(parsePointInput('Unknown', day.origin).coord).toBeNull();
    expect(parsePointInput('91,2').coord).toBeNull();
    expect(parsePointInput('0,0').coord).toEqual([0,0]);
    expect(parseWaypoints('-45, 169; Dunedin, NZ')).toEqual([
      { name: '-45, 169', coord: [-45,169] }, { name: 'Dunedin, NZ', coord: null },
    ]);
    expect(routeKey({ ...day, destination: parsePointInput('Unknown') })).toBeNull();
  });
  it('decodes each leg independently, removes its shared boundary, and preserves real provider time', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response(payload)).mockImplementationOnce(async (_url, opts) => {
      const shape = JSON.parse(opts.body).shape;
      return response({ height: shape.map((_: unknown, i: number) => 80 + i) });
    });
    vi.stubGlobal('fetch', fetcher);
    const r = await routeLeg({ ...day, waypoints: [middle] });
    expect(r.geometry).toEqual([day.origin.coord, middle.coord, day.destination.coord]);
    expect(r.waypointIndices).toEqual([1]);
    expect(r.elevation!.gainM).toBeGreaterThan(0);
    const samples = r.elevation!.samples;
    expect(samples[samples.length - 1][0]).toBe(12450);
    expect(duration(r.seconds)).toBe('1h 00m');
    expect(JSON.parse(fetcher.mock.calls[0][1].body).costing).toBe('bicycle');
  });
  it.each([170, 171, 441, 442])('retries no-path code %i on foot and preserves the route on elevation failure', async code => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ error_code: code }, 400))
      .mockResolvedValueOnce(response(payload)).mockResolvedValueOnce(response({}, 503));
    vi.stubGlobal('fetch', fetcher);
    const route = await routeLeg(day);
    expect(route).toMatchObject({ mode: 'pedestrian', elevation: null, seconds: 3599 });
    expect(JSON.parse(fetcher.mock.calls[1][1].body).costing).toBe('pedestrian');
  });
  it.each([429, 503])('does not try walking on service failure %i', async status => {
    const fetcher = vi.fn().mockResolvedValue(response({}, status));
    vi.stubGlobal('fetch', fetcher);
    await expect(routeLeg(day)).rejects.toThrow('busy');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('reports both modes failing without manufacturing a line', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => response({ error_code: 442 }, 400)));
    await expect(routeLeg(day)).rejects.toThrow('No mapped path');
  });
  it('routes a long day in order using existing waypoints, combining totals and sampling elevation once', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response(limit, 400))
      .mockResolvedValueOnce(section([[0,0],[0,0.5],[0,1]], 115, 13000))
      .mockResolvedValueOnce(section([[0,1],[0,1.5],[0,2]], 118, 14000))
      .mockImplementationOnce(async (_url, opts) => response({
        height: JSON.parse(opts.body).shape.map(() => 100),
      }));
    vi.stubGlobal('fetch', fetcher);
    const route = await routeLeg(longDay);
    expect(route).toMatchObject({ mode:'bicycle', distanceM:233000, seconds:27000, waypointIndices:[2],
      geometry:[[0,0],[0,0.5],[0,1],[0,1.5],[0,2]] });
    expect(route.elevation?.samples.slice(-1)[0]).toEqual([233000,100]);
    const [full, left, right, elevation] = fetcher.mock.calls.map(([,opts]) => JSON.parse(opts.body));
    expect([full,left,right].map(r => r.locations.map((p: { lon: number }) => p.lon)))
      .toEqual([[0,1,2],[0,1],[1,2]]);
    expect([full,left,right].map(r => r.costing)).toEqual(['bicycle','bicycle','bicycle']);
    expect(elevation.shape).toHaveLength(240);
  });
  it('asks for an intermediate waypoint when an individual pair exceeds the limit, without walking or guessing a midpoint', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response({ error: limit.error },400));
    vi.stubGlobal('fetch', fetcher);
    await expect(routeLeg({ ...longDay, waypoints:[] })).rejects.toThrow(/Start to End.*150 km.*Add a waypoint/);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('rejects a long day if the independently routed sections snap to different points', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(response(limit,400))
      .mockResolvedValueOnce(section([[0,0],[0,1]],115,13000))
      .mockResolvedValueOnce(section([[0.001,1],[0,2]],118,14000));
    vi.stubGlobal('fetch', fetcher);
    await expect(routeLeg(longDay)).rejects.toThrow(/Route sections do not meet at Waypoint 1/);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it('stops creating long-route requests after reaching the per-day budget', async () => {
    const fetcher = vi.fn().mockImplementation(async (_url, opts) => {
      const locations: { lat: number; lon: number }[] = JSON.parse(opts.body).locations;
      return locations.length > 2 ? response(limit,400) : section(locations.map(p => [p.lat,p.lon]),115,13000);
    });
    vi.stubGlobal('fetch', fetcher);
    const waypoints = Array.from({length:10}, (_,i) => parsePointInput('0,' + (i+1)));
    await expect(routeLeg({ ...longDay, waypoints, destination: parsePointInput('0,11') }))
      .rejects.toThrow('too many routing requests');
    expect(fetcher).toHaveBeenCalledTimes(12);
  });
  it('rejects truncated geometry and missing elevations, smooths one-sample spikes', () => {
    expect(() => decodePolyline('_')).toThrow();
    expect(makeElevation([1,null,4], 3, 100)).toBeNull();
    expect(makeElevation([1,100,2,3], 4, 60)).toMatchObject({ gainM: 2, lossM: 0 });
    expect(sampleTrack([[-44,179],[-44,-179]])).toHaveLength(240);
  });
});
