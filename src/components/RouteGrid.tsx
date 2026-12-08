import { useEffect, useRef, useState } from 'react';
import type { Day, Stop, Trip } from '../types/itinerary';
import { googleMapsInput, parsePointInput, parseWaypoints, searchPlaces } from '../lib/geocoding';
import { distance, duration, mapsLink, stopsOf } from '../lib/trips';
import { itineraryToGpx, download, fileStem } from '../lib/exporters';
import { useItineraryStore as store } from '../store/useItineraryStore';
import type { PinTarget } from './MapDashboard';
import { BiNaviDialog } from './BiNaviDialog';

function Cell({ label, value, placeholder, commit }: {
  label: string; value: string; placeholder?: string; commit: (v: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  return <input aria-label={label} value={draft ?? value} placeholder={placeholder}
    onFocus={() => { cancelled.current = false; setDraft(value); }}
    onChange={e => setDraft(e.target.value)}
    onBlur={e => { if (!cancelled.current && e.target.value !== value) commit(e.target.value); setDraft(null); }}
    onKeyDown={e => {
      if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
      if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur(); }
    }} />;
}

function ResolveStop({ stop, label, confirm, pin }: {
  stop: Stop; label: string; confirm: (s: Stop) => void; pin: () => void;
}) {
  const [results, setResults] = useState<Stop[]>([]), [status, setStatus] = useState('');
  const needsFullLink = googleMapsInput(stop.name) === 'unresolved';
  const controller = useRef<AbortController>();
  useEffect(() => () => controller.current?.abort(), []);
  async function search() {
    controller.current?.abort();
    const task = new AbortController();
    controller.current = task;
    setStatus('Searching…');
    setResults([]);
    const timeout = setTimeout(() => task.abort(), 12000);
    try {
      const found = await searchPlaces(stop.name, task.signal);
      if (task.signal.aborted) return;
      setResults(found.results);
      setStatus(found.results.length ? (found.approximate
        ? 'No exact street address. Check these suggestions before choosing.'
        : 'Choose a match')
        : 'Not found in OpenStreetMap. Try the street and town, paste a full Google Maps pin link, or pin it on the map.');
    } catch { setStatus('Search unavailable. Use coordinates or a map pin.'); }
    finally { clearTimeout(timeout); }
  }
  return <div className="resolve-stop">
    <strong>{label} · {stop.name}</strong><div className="actions">
      <button disabled={status === 'Searching…' || needsFullLink} onClick={() => void search()}>Find place</button>
      <button onClick={pin}>Pin on map</button>
    </div>
    {status && <span role="status">{status}</span>}
    {needsFullLink && <p className="note">This link does not identify a single pin. Open it in Google Maps, select the place, then copy the full address-bar URL. You can also enter the street and town or use the map pin.</p>}
    {results.map((s, i) => <button key={i} className="place-result" onClick={() => confirm(s)}>
      {s.name} <small>{s.coord?.map(v => v.toFixed(4)).join(', ')}</small>
    </button>)}
    {results.length > 0 && <small>Search data © OpenStreetMap contributors</small>}
  </div>;
}

export function dayStatus(d: Day, job?: { status: 'routing' | 'error'; revision: number }) {
  if (d.route) return d.route.mode === 'pedestrian' ? 'Hike-a-bike' : 'Bike route';
  const stops = stopsOf(d);
  if (stops.some(s => s.name && !s.coord)) return 'Confirm places';
  if (stops.some(s => !s.coord)) return 'Add stops';
  if (job?.revision === d.revision) return job.status === 'error' ? 'Route failed' : 'Routing…';
  return 'Queued';
}

function RetryProfile({ day }: { day: Day }) {
  const [status, setStatus] = useState('');
  return <><button disabled={status === 'Loading profile…'} onClick={async () => {
    setStatus('Loading profile…');
    try { await store.getState().retryProfile(day.id); setStatus(''); }
    catch { setStatus('Elevation still unavailable. The saved track is ready to use.'); }
  }}>Retry profile</button>{status && <span role="status">{status}</span>}</>;
}

export function RouteGrid({ trip, onPasteRows, pin }: { trip: Trip; onPasteRows: (s: string) => void; pin: (p: PinTarget) => void }) {
  const state = store();
  const [exportDay, setExportDay] = useState<string | null>(null);
  const selected = trip.days.find(d => d.id === trip.selectedId)!;
  const index = trip.days.indexOf(selected), number = index + 1;
  const job = state.jobs[selected.id], link = mapsLink(selected);
  function setStop(i: number, value: Stop) {
    if (i === 0) state.updateDay(selected.id, { origin: value });
    else if (i === selected.waypoints.length + 1) state.updateDay(selected.id, { destination: value });
    else state.updateDay(selected.id, { waypoints: selected.waypoints.map((s, j) => i - 1 === j ? value : s) });
  }
  return <section className="panel grid-panel">
    <div className="panel-head"><h2>Daily itinerary</h2><button className="primary small" onClick={state.addDay}>Add day</button></div>
    <div className="grid-scroll" onPaste={e => {
      const text = e.clipboardData.getData('text');
      if (text.includes('\t') || /[\r\n]/.test(text.trimEnd())) { e.preventDefault(); onPasteRows(text); }
    }}>
      <table className="itinerary"><thead><tr>{['Day', 'Start', 'Waypoints', 'End', 'Distance / time'].map(s => <th key={s}>{s}</th>)}</tr></thead>
        <tbody>{trip.days.map((d, i) => {
          const n = i + 1;
          const status = dayStatus(d, state.jobs[d.id]);
          return <tr key={d.id} className={selected.id === d.id ? 'selected' : ''} onFocus={() => state.selectDay(d.id)}>
            <th scope="row"><button className="day-picker" aria-label={'Select day ' + n} aria-pressed={selected.id === d.id}
              onClick={() => state.selectDay(d.id)}>{String(n).padStart(2, '0')}<span className="mobile-summary">
                {d.origin.name || 'New day'}{d.destination.name && ' to ' + d.destination.name}
              </span></button></th>
            <td data-label="Start"><Cell label={'Start day ' + n} value={d.origin.name} placeholder="Start or lat, lng"
              commit={v => state.updateDay(d.id, { origin: parsePointInput(v, d.origin) })} /></td>
            <td data-label="Waypoints"><Cell label={'Waypoints day ' + n} value={d.waypoints.map(s => s.name).join('; ')} placeholder="Via (optional)"
              commit={v => state.updateDay(d.id, { waypoints: parseWaypoints(v, d.waypoints) })} /></td>
            <td data-label="End"><Cell label={'End day ' + n} value={d.destination.name} placeholder="End or lat, lng"
              commit={v => state.updateDay(d.id, { destination: parsePointInput(v, d.destination) })} /></td>
            <td className="metrics-cell"><strong>{d.route ? distance(d.route.distanceM, trip.unit) : '—'}</strong>
              {d.route && <small>{duration(d.route.seconds)}</small>}
              <span className={'status ' + (d.route?.mode === 'pedestrian' ? 'walking' : '')}>{status}</span></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p className="input-hint">Enter an address, place, coordinates or full Google Maps pin link. Select Find place for text searches. Separate waypoints with semicolons. Enter or Tab saves a cell.</p>
    <div className="day-details" key={selected.id}>
      <div className="panel-head"><h3>Day {number} details</h3><div className="actions">
        <button disabled={index === 0} onClick={() => state.moveDay(selected.id, -1)}>Earlier</button>
        <button disabled={index === trip.days.length - 1} onClick={() => state.moveDay(selected.id, 1)}>Later</button>
        <button onClick={() => { if (window.confirm('Remove day ' + number + ' from this itinerary?')) state.removeDay(selected.id); }}>Remove</button>
      </div></div>
      {stopsOf(selected).map((s, i, stops) => s.name && !s.coord && <ResolveStop key={i + ':' + s.name} stop={s}
        label={i === 0 ? 'Start' : i === stops.length - 1 ? 'End' : 'Waypoint ' + i}
        confirm={v => setStop(i, v)} pin={() => pin(i === 0 ? 'origin' : i === stops.length - 1 ? 'destination' : i - 1)} />)}
      {job?.status === 'error' && job.revision === selected.revision && <p className="warning" role="alert">
        {job.message} <button onClick={() => state.retryDay(selected.id)}>Retry route</button></p>}
      {selected.route?.mode === 'pedestrian' && <p className="warning">Hike-a-bike · The cycling network could not connect these stops. This whole day uses the walking route and walking time.</p>}
      <label>Overnight stop<Cell label={'Overnight stop day ' + number} value={selected.overnight}
        placeholder="Hut, campsite or town" commit={v => state.updateDay(selected.id, { overnight: v })} /></label>
      <label>Trail notes<textarea aria-label={'Trail notes day ' + number} value={selected.notes} rows={2} placeholder="Water, resupply, access or meeting points"
        onChange={e => state.updateDay(selected.id, { notes: e.target.value })} /></label>
      {selected.route && <div className="day-output">
        <span>{selected.route.elevation ? Math.round(selected.route.elevation.gainM) + ' m ascent · ' + Math.round(selected.route.elevation.lossM) + ' m descent' : 'Elevation unavailable'}</span>
        {!selected.route.elevation && <RetryProfile day={selected} />}
        <button onClick={() => download(itineraryToGpx([selected], trip.title + ' · Day ' + number), fileStem(trip.title) + '-day-' + number + '.gpx', 'application/gpx+xml')}>Day GPX</button>
        <button onClick={() => setExportDay(selected.id)}>Export to BiNavi</button>
        <a href={link} target="_blank" rel="noreferrer" title="Google Maps recalculates directions">Open in Google Maps</a>
      </div>}
    </div>
    {selected.route && exportDay === selected.id && <BiNaviDialog day={selected} route={selected.route} number={number}
      filename={fileStem(trip.title) + '-day-' + number + '.cnx'} close={() => setExportDay(null)} />}
  </section>;
}
