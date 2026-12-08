import { decodeTracks, encodeTracks, prepareTrack, writeCnx, type Vertex } from './cnx';
import { buildCourse, matchDayWaypoints, matchStops } from './course';
import { readPresets } from './presets';
import type { Coordinates } from '../../types/itinerary';

const geometry: Coordinates[] = [[-45,169], [-44.98,169], [-44.96,169]];
const catalogue = 'name,lat,lon,category,notes,radius_km\nHut,-44.965,168.999,hut,,\n' +
  '"Camp, ""Hāwea""",-44.990,169.002,campsite,"Line 1\nLine 2",0.5\n' +
  'Water & <food>,-44.9896,169.001,water,,\nShop,-44.98,169.080,resupply,,10';

describe('BiNavi day export', () => {
  it('includes both planned waypoints on an existing saved track without a CSV or search radius', async () => {
    const track = prepareTrack({geometry, distanceM:5000, elevation:null});
    const waypoints = [{name:'-44.99, 169.001', coord:[-44.99,169.001] as Coordinates},
      {name:'Hut & water',coord:[-44.97,169.001] as Coordinates}];
    const planned = matchDayWaypoints(track.course, {geometry}, waypoints);
    const matches = matchStops(track.course, [], 0, planned);
    expect(matches.map(m => m.stop.name)).toEqual(['Waypoint 1','Hut & water']);
    expect(matches.every(m => m.planned && m.off > 0)).toBe(true);
    const { xml } = await writeCnx(track, matches);
    expect(xml).toContain('<PointCount>2</PointCount>');
    expect(xml).toContain('<Type>0</Type><Descr>Hut &amp; water</Descr>');
  });

  it('uses the routed visit on a retraced course and skips an identical extra CSV point', () => {
    const geometry: Coordinates[] = [[0,0],[0,0.01],[0,0.02],[0,0.01],[0,0]];
    const course = buildCourse(geometry);
    const turn = {name:'Turn',coord:geometry[2]}, hut = {name:'Hut',coord:geometry[3]};
    const waypoints = matchDayWaypoints(course,{geometry,waypointIndices:[2,3]},[turn,hut]);
    expect(waypoints.map(m => m.along)).toEqual([course.distances[2],course.distances[3]]);
    expect(matchStops(course,[turn],2,waypoints)).toHaveLength(2);
    expect(matchDayWaypoints(course,{geometry},[turn,hut])[1].along).toBeCloseTo(course.distances[3],5);
  });
  it('matches the supplied Python hand-calculated codec fixture in both directions', () => {
    const vertices: Vertex[] = [[-45,169,123.456],[-44.99999,168.99998,123.476],[-44.99997,168.99997,123.426]];
    const wire = '-45.0000000,169.0000000,123456;100,-200,2;100,100,-5;';
    expect(encodeTracks(vertices)).toBe(wire);
    expect(decodeTracks(wire)).toEqual(vertices);
  });
  it('bounds quantization error without accumulating drift', () => {
    const original: Vertex[] = Array.from({length:10000}, (_,i) =>
      [-45+i*0.00000123456,169-i*0.00000345678,100+i*0.0023]);
    const back = decodeTracks(encodeTracks(original));
    expect(back.every((p,i) => p.every((v,j) => Math.abs(v-original[i][j]) <= (j===2 ? 0.0051 : 5.01e-8)))).toBe(true);
  });
  it('maps each vertex fraction to provider metres, including a nonuniformly spaced vertex', () => {
    const route = { geometry: [[0,0],[0,0.01],[0,0.04]] as Coordinates[], distanceM: 20000,
      elevation: { samples: [[0,100],[10000,200],[20000,150]] as Coordinates[], gainM:100, lossM:50 } };
    expect(prepareTrack(route).vertices[1][2]).toBeCloseTo(150,8);
    expect(prepareTrack(route).vertices[2][2]).toBe(150);
    expect(prepareTrack({...route, elevation:null}).vertices.map(p => p[2])).toEqual([0,0,0]);
  });
  it('reproduces the demo: ordered interior projections, nearby warning, exclusions and types', async () => {
    const track = prepareTrack({geometry, distanceM:5000, elevation:null});
    const stops = readPresets('\uFEFF'+catalogue);
    const matches = matchStops(track.course, stops, 2);
    expect(matches.map(m => [m.stop.name, (m.along/1000).toFixed(2), Math.round(m.off)])).toEqual([
      ['Camp, "Hāwea"', '1.11',157], ['Water & <food>','1.16',79], ['Hut','3.89',79]]);
    expect(matches[0].coord[1]).toBeCloseTo(169,7);
    expect(matches[0].warnings.join()).toContain('100 m');
    expect(matches[0].stop.notes).toContain('\n');
    expect(matchStops(track.course, [{...stops[1],radiusKm:0.1}],2)).toHaveLength(0);
    const output = await writeCnx(track,matches), { id, xml } = output;
    const parse = (text: string) => new DOMParser().parseFromString(text, 'application/xml').documentElement;
    const root = parse(xml);
    expect(root.tagName).toBe('Route');
    // Both standard BiNavi samples declare PointCount before the point list.
    expect(Array.from(root.children, el => el.tagName)).toEqual([
      'Id', 'Distance', 'Ascent', 'Descent', 'Encode', 'Lang', 'TracksCount', 'Tracks', 'Navs', 'PointCount', 'Points',
    ]);
    expect(id).toMatch(/^\d{7}$/);
    expect(root.querySelector('Id')?.textContent).toBe(id);
    expect(root.querySelector('Encode')?.textContent).toBe('2');
    expect(root.querySelector('TracksCount')?.textContent).toBe('3');
    expect(root.querySelector('PointCount')?.textContent).toBe('3');
    expect(root.querySelectorAll('Points > Point')).toHaveLength(3);
    expect(Array.from(root.querySelector('Point')!.children, el => el.tagName)).toEqual(['Lat', 'Lng', 'Type', 'Descr']);
    expect(xml).toContain('<Type>7</Type><Descr>Water &amp; &lt;food&gt;');
    expect(xml).toContain('<Type>0</Type><Descr>Camp, &quot;Hāwea&quot;');
    expect(await writeCnx(track,matches)).toEqual(output);
    const generic = await writeCnx(track,matches,{ genericWaypoints:true });
    expect(generic.id).not.toBe(id);
    expect(Array.from(parse(generic.xml).querySelectorAll('Point > Type'), t => t.textContent)).toEqual(['0','0','0']);
    expect(parse(generic.xml).querySelectorAll('Descr')[1].textContent).toBe('Water & <food>');
    const empty = parse((await writeCnx(track,[])).xml);
    expect(empty.querySelector('PointCount')?.textContent).toBe('0');
    expect(empty.querySelector('Points')?.children).toHaveLength(0);
  });
  it('chooses the earlier tied pass, warns about retracing but not adjacent edges on a straight', () => {
    const stop = readPresets(catalogue)[1];
    const course = buildCourse([geometry[0],geometry[2],geometry[0]]);
    expect(course.retraced).toBe(true);
    const [m] = matchStops(course,[stop],2);
    expect(m.along/1000).toBeCloseTo(1.11,2);
    expect(m.warnings.join()).toMatch(/another pass at km 7.78.+cannot distinguish/);
    const straight = buildCourse(Array.from({length:300},(_,i) => [0,i*0.001]));
    expect(matchStops(straight,[{ name:'Tap', coord:[0.001,0.13] }],2)[0].warnings).toEqual([]);
  });
  it('rejects bad data with a column name and record number', () => {
    expect(() => readPresets('name,latitude,lon\nA,0,0')).toThrow(/column: lat/);
    for (const [row, column] of [['A,,0,','lat'],['A,91,0,','lat'],['A,0,181,','lon'],['A,0,0,-1','radius_km']])
      expect(() => readPresets('name,lat,lon,radius_km\nGood,0,0,\n'+row)).toThrow(new RegExp('row 3: '+column));
  });
});
