import { useMemo, useRef, useState } from 'react';
import type { Day, RouteResult } from '../types/itinerary';
import { download } from '../lib/exporters';
import { prepareTrack, writeCnx } from '../lib/binavi/cnx';
import { matchDayWaypoints, matchStops, type Preset } from '../lib/binavi/course';
import { readPresets } from '../lib/binavi/presets';
import { writeTcx } from '../lib/binavi/tcx';
import { Dialog } from './Dialog';

function attempt<T>(fn: () => T) {
  try { return { value: fn(), error: '' }; }
  catch (e) { return { value: null, error: e instanceof Error ? e.message : 'Invalid course data.' }; }
}

export function BiNaviDialog({ day, route, number, filename, close }: {
  day: Day; route: RouteResult; number: number; filename: string; close: () => void;
}) {
  const [presets, setPresets] = useState<Preset[]>([]), [radius, setRadius] = useState('2');
  const [overnight, setOvernight] = useState(false), [reading, setReading] = useState(false);
  const [genericWaypoints, setGenericWaypoints] = useState(false);
  const [writing, setWriting] = useState(false), [fileError, setFileError] = useState(''), [writeError, setWriteError] = useState('');
  const generation = useRef(0);
  const track = useMemo(() => attempt(() => prepareTrack(route)), [route]);
  const preview = useMemo(() => attempt(() => {
    if (!track.value) return [];
    const stops = overnight && day.destination.coord ? [...presets, { name: day.overnight, coord: day.destination.coord }] : presets;
    const planned = matchDayWaypoints(track.value.course, route, day.waypoints);
    return matchStops(track.value.course, stops, radius.trim() ? Number(radius) : NaN, planned);
  }), [track, route, presets, radius, overnight, day]);

  async function load(file?: File) {
    const request = ++generation.current;
    setFileError(''); setPresets([]); setReading(!!file);
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error('Choose a UTF-8 CSV smaller than 2 MB.');
      const parsed = readPresets(await file.text());
      if (generation.current === request) setPresets(parsed);
    } catch (e) { if (generation.current === request) setFileError(e instanceof Error ? e.message : 'Cannot read this CSV.'); }
    finally { if (generation.current === request) setReading(false); }
  }
  async function save() {
    if (!track.value || !preview.value) return;
    setWriting(true); setWriteError('');
    try {
      const { id, xml } = await writeCnx(track.value, preview.value, { genericWaypoints });
      download(xml, id + '_' + filename, 'application/xml;charset=utf-8');
      close();
    } catch (e) { setWriteError(e instanceof Error ? e.message : 'Could not generate CNX.'); }
    finally { setWriting(false); }
  }
  return <Dialog title={'Export to BiNavi: Day ' + number} close={close}><div className="stack">
    <p>Your itinerary waypoints are included automatically. Add a CSV only if you want extra stops. Exporting does not change the route.</p>
    <details className="note binavi-help">
      <summary>Transfer instructions: TCX, CNX or GPX?</summary>
      <div className="stack">
        <p><strong>TCX for wireless app sync.</strong> Download the TCX, open it through <strong>Routes → + → Import Route</strong> in iGPSPORT,
          then send it to your paired BiNavi. Check both labels during navigation before relying on the alerts. TCX labels are limited to 10 characters.</p>
        <p><strong>CNX for direct USB transfer.</strong> If app sync drops your points, connect the BiNavi with a USB data cable,
          copy the CNX into <code>iGPSPORT/Courses/</code> with its original filename, and safely eject the device. Open the course under <strong>Navigation → Routes</strong>.</p>
        <p><strong>GPX for the track only.</strong> iGPSPORT can import GPX routes, but Pakiki's Day GPX does not include alert points.
          Independent BiNavi Air testing also found that the app dropped embedded GPX waypoints.
          {' '}<a href="https://github.com/tommasopasini/igpsport-binavi-poi#why-not-gpx-or-fit" target="_blank" rel="noreferrer">Why GPX waypoints may not transfer</a>.</p>
      </div>
    </details>
    <label>Preset CSV for extra stops (optional)<input type="file" accept=".csv,text/csv" onChange={e => void load(e.target.files?.[0])} /></label>
    <small>Required: name, lat, lon. Optional: category, notes, radius_km. Quote fields containing commas.</small>
    <label>Extra stop search radius (km)<input type="number" min="0" step="any" value={radius} onChange={e => setRadius(e.target.value)} /></label>
    <label><input type="checkbox" checked={genericWaypoints} onChange={e => setGenericWaypoints(e.target.checked)} />
      Use generic waypoints for all stops</label>
    <small>Matches the waypoint type found in the standard BiNavi reference courses. Leave off to use supply points for water, food and resupply.</small>
    {day.overnight && day.destination.coord && <label><input type="checkbox" checked={overnight}
      onChange={e => setOvernight(e.target.checked)} /> I confirm {day.overnight} is at the day-end coordinates
      ({day.destination.coord.join(', ')}). Include this overnight stop.</label>}
    {reading && <p role="status">Reading CSV...</p>}
    {(fileError || track.error || preview.error || writeError) && <p className="warning" role="alert">{fileError || track.error || preview.error || writeError}</p>}
    {fileError && <button onClick={() => void load()}>Continue without CSV</button>}
    {track.value && !track.value.hasElevation && <p className="warning">Elevation unavailable. CNX track heights will be zero.</p>}
    {track.value?.course.retraced && <p className="warning">Retraced track: coordinate-only points cannot distinguish visits to the same place.</p>}
    {!fileError && !reading && preview.value && <section aria-label="Course point preview">
      <h3>{preview.value.length} course points</h3>
      <p>Includes {day.waypoints.length} from your itinerary. {presets.length} CSV stops loaded; only unique extra stops within the radius are included. Off-track distance is straight-line, not a riding detour.</p>
      {!preview.value.length && <p>You can download the track without stops.</p>}
      <ol>{preview.value.map((m,i) => <li key={i}><strong>{m.stop.name}</strong>{m.planned && ' (itinerary)'} · {(m.along/1000).toFixed(2)} km from start · {Math.round(m.off)} m off-track
        {m.stop.notes && <p>{m.stop.notes}</p>}{m.warnings.map(w => <p key={w} className="warning">{w}</p>)}</li>)}</ol>
    </section>}
    <button className="primary" disabled={!track.value || !preview.value?.length || !!fileError || reading || writing} onClick={() => {
      if (!track.value || !preview.value?.length) return;
      try {
        download(writeTcx(track.value, preview.value, route.seconds),
          filename.replace(/\.cnx$/, '-sync-test.tcx'), 'application/xml;charset=utf-8');
      } catch (e) { setWriteError(e instanceof Error ? e.message : 'Could not generate the TCX test file.'); }
    }}>Download TCX for app sync</button>
    <button disabled={!track.value || !preview.value || !!fileError || reading || writing}
      onClick={() => void save()}>{writing ? 'Preparing CNX...' : 'Download CNX for USB'}</button>
    <small>App import has worked with TCX points; check that they also appear on your BiNavi after syncing. Use CNX if they don't.</small>
  </div></Dialog>;
}
