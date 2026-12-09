import { lazy, Suspense, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { RouteGrid } from './components/RouteGrid';
import { Dialog } from './components/Dialog';
import { Dossier } from './components/Dossier';
import { ImportDialog, ShareDialog, TripPreview } from './components/TransferDialogs';
import type { PinTarget } from './components/MapDashboard';
import { exampleTrip } from './lib/geocoding';
import { copyTrip, distance, duration, isCoord, newTrip, totals } from './lib/trips';
import { download, fileStem, itineraryToCsv, itineraryToGpx } from './lib/exporters';
import { readSnapshot } from './lib/snapshots';
import { activeTrip, useItineraryStore } from './store/useItineraryStore';
import type { Coordinates, Stop, Trip } from './types/itinerary';

const MapDashboard = lazy(() => import('./components/MapDashboard'));
const WEATHER_URL = 'https://shop.pakiki.net/travel-tools/route-weather/';
type Modal = 'library' | 'import' | 'share' | 'gpx' | 'weather' | null;

function weatherLink(trip: Trip): URL {
  if (!trip.days.length || trip.days.length > 16) {
    throw new Error('Choose a trip with 1 to 16 days to check route weather.');
  }
  const point = (stop: Stop, day: number, endpoint: 'start' | 'finish') => {
    if (!isCoord(stop.coord)) throw new Error(`Confirm the ${endpoint} for day ${day} before checking route weather.`);
    const [lat, lon] = stop.coord;
    const name = stop.name.replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[\uD800-\uDBFF]$/, '');
    return { name: name || `Day ${day} ${endpoint}`, lat, lon };
  };
  const days = trip.days.map((day, index) => ({
    from: point(day.origin, index + 1, 'start'),
    to: point(day.destination, index + 1, 'finish'),
  }));
  const url = new URL(WEATHER_URL);
  url.hash = 'journey=' + encodeURIComponent(JSON.stringify({ version: 1, days }));
  if (url.hash.length > 16000) throw new Error('Shorten the stop names before checking route weather.');
  return url;
}

function readIncoming(): Trip | string | null {
  if (!window.location.hash.startsWith('#trip=')) return null;
  try {
    if (window.location.hash.length > 8000) throw new Error();
    return readSnapshot(decodeURIComponent(window.location.hash.slice(6)));
  } catch { return 'This shared itinerary is incomplete or uses an unsupported format.'; }
}

function Workspace({ trip }: { trip: Trip }) {
  const s = useItineraryStore();
  const [tab, setTab] = useState<'plan' | 'dossier'>('plan'), [modal, setModal] = useState<Modal>(null);
  const [paste, setPaste] = useState(''), [phoneMap, setPhoneMap] = useState(false);
  const [weatherError, setWeatherError] = useState('');
  const [pin, setPin] = useState<{ id: string; target: PinTarget } | null>(null);
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1040px)').matches);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const prepare = () => flushSync(() => setPrinting(true));
    const finished = () => setPrinting(false);
    window.addEventListener('beforeprint', prepare);
    window.addEventListener('afterprint', finished);
    return () => {
      window.removeEventListener('beforeprint', prepare);
      window.removeEventListener('afterprint', finished);
    };
  }, []);
  useEffect(() => {
    const q = window.matchMedia('(min-width: 1040px)');
    const change = () => setWide(q.matches);
    q.addEventListener('change', change);
    return () => q.removeEventListener('change', change);
  }, []);
  const sum = totals(trip), day = trip.days.find(d => d.id === trip.selectedId)!;
  const pinTarget = day.id === pin?.id ? pin.target : null;
  function setTarget(target: PinTarget | null) {
    setPin(target === null ? null : { id: day.id, target });
    if (target !== null) setPhoneMap(true);
  }
  function applyPin(coord: Coordinates) {
    if (pinTarget === null) return;
    const stop = { name: coord.join(', '), coord };
    if (pinTarget === 'origin' || pinTarget === 'destination') s.updateDay(day.id, { [pinTarget]: stop });
    else s.updateDay(day.id, { waypoints: pinTarget === 'waypoint' ? [...day.waypoints, stop]
      : day.waypoints.map((p, i) => i === pinTarget ? stop : p) });
    setPin(null);
  }
  function importText(value: string) { setPaste(value); setModal('import'); }
  function checkRouteWeather() {
    try {
      window.open(weatherLink(trip), '_blank', 'noopener,noreferrer');
    } catch (error) {
      setWeatherError(error instanceof Error ? error.message : 'Could not open route weather.');
      setModal('weather');
    }
  }
  function downloadTrack() {
    download(itineraryToGpx(trip.days.filter(d => d.route), trip.title), fileStem(trip.title) + '.gpx', 'application/gpx+xml');
    setModal(null);
  }
  const isBlank = trip.days.length === 1 && !day.origin.name && !day.destination.name;
  return <>
    <header className="mast no-print"><div className="mast-inner">
      <div className="brand"><span className="brand-mark" aria-hidden="true">P</span><span>Pakiki <strong>Route Architect</strong></span></div>
      <button onClick={() => setModal('library')}>Trip library <span className="count">{s.library.trips.length}</span></button>
    </div></header>
    <main className="shell">
      <section className="hero no-print">
        <div className="hero-title"><label className="eyebrow" htmlFor="trip-title">Trip title</label>
          <h1><input id="trip-title" aria-label="Trip title" value={trip.title} placeholder="Untitled trip"
            onChange={e => s.editTrip({ title: e.target.value })} /></h1>
          <p>{trip.days.length} {trip.days.length === 1 ? 'day' : 'days'} · {sum.routed} routed
            {s.storageStatus ? ' · Temporary changes' : ' · Saved on this device'}</p>
        </div>
        <div className="actions"><button onClick={() => importText('')}>Import</button>
          <button onClick={() => setModal('share')}>Share trip</button>
          <button type="button" onClick={checkRouteWeather}>Check route weather</button>
          <button className="hero-print" onClick={() => setTab('dossier')}>Trip dossier</button></div>
      </section>
      {s.storageStatus && <p className="warning" role="alert">{s.storageStatus}</p>}
      <div className="summaries no-print">
        <div><span>Distance</span><strong>{sum.routed ? distance(sum.metres, trip.unit) : '—'}</strong></div>
        <div><span>Ascent</span><strong>{sum.profiled ? Math.round(sum.gain).toLocaleString('en-NZ') + ' m' : '—'}</strong>
          <small>{sum.profiled} of {trip.days.length} days</small></div>
        <div><span>Moving time</span><strong>{sum.routed ? duration(sum.seconds) : '—'}</strong></div>
        <label>Distance unit<select aria-label="Distance unit" value={trip.unit} onChange={e => s.editTrip({ unit: e.target.value === 'mi' ? 'mi' : 'km' })}>
          <option value="km">Kilometres</option><option value="mi">Miles</option></select></label>
      </div>
      <div className="workspace-nav no-print"><nav aria-label="Planner views"><button aria-pressed={tab === 'plan'} onClick={() => setTab('plan')}>Planner</button>
        <button aria-pressed={tab === 'dossier'} onClick={() => setTab('dossier')}>Dossier &amp; packing</button></nav>
        <div className="actions"><button onClick={() => download(itineraryToCsv(trip), fileStem(trip.title) + '.csv', 'text/csv;charset=utf-8')}>Export CSV</button>
          <button disabled={!sum.routed} onClick={() => sum.routed === trip.days.length ? downloadTrack() : setModal('gpx')}>Export GPX</button></div>
      </div>
      {s.undo && <p className="note no-print" role="status">Imported days. <button onClick={s.undoImport}>Undo import</button></p>}
      {tab === 'plan' && <div className="no-print">
        {isBlank && <div className="getting-started"><p>Enter your first two stops, paste an itinerary, or try a two-day ride in Central Otago.</p>
          <button onClick={() => s.addTrip(exampleTrip())}>Load example trip</button></div>}
        {!wide && <div className="mobile-tabs"><button aria-pressed={!phoneMap} onClick={() => setPhoneMap(false)}>Itinerary</button>
          <button aria-pressed={phoneMap} onClick={() => setPhoneMap(true)}>Map &amp; profile</button></div>}
        <div className="workbench">
          {(wide || !phoneMap) && <RouteGrid trip={trip} onPasteRows={importText} pin={setTarget} />}
          {(wide || phoneMap) && <div className="map-column">
            {!wide && <label className="map-day">Inspect day<select value={day.id} onChange={e => s.selectDay(e.target.value)}>
              {trip.days.map((d, i) => <option value={d.id} key={d.id}>Day {i + 1} · {d.destination.name || 'Unplanned'}</option>)}
            </select></label>}
            <Suspense fallback={<section className="panel map-placeholder">Opening map…</section>}>
              <MapDashboard trip={trip} day={day} pinTarget={pinTarget} setPin={setTarget} applyPin={applyPin} />
            </Suspense></div>}
        </div>
      </div>}
      {(tab === 'dossier' || printing) && <div className={tab === 'dossier' ? '' : 'print-only'}><Dossier trip={trip} /></div>}
      <footer className="app-footer no-print">Pakiki Route Architect <span>Routing data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a></span></footer>
    </main>
    {modal === 'import' && <ImportDialog initial={paste} close={() => setModal(null)} />}
    {modal === 'share' && <ShareDialog trip={trip} close={() => setModal(null)} />}
    {modal === 'weather' && <Dialog title="Check route weather" close={() => setModal(null)}>
      <p role="alert">{weatherError}</p>
    </Dialog>}
    {modal === 'library' && <Dialog title="Trip library" close={() => setModal(null)}><div className="stack">
      <p>Trips saved in this browser</p>
      <ul className="library-list">{[...s.library.trips].sort((a,b) => b.updatedAt - a.updatedAt).map(t =>
        <li key={t.id}><button onClick={() => { s.selectTrip(t.id); setModal(null); }}>
          <strong>{t.title || 'Untitled trip'}</strong><small>{t.days.length} days · Resume day {t.days.findIndex(d => d.id === t.selectedId) + 1} · {new Date(t.updatedAt).toLocaleDateString()}</small>
        </button></li>)}</ul>
      <div className="actions"><button className="primary" onClick={() => s.addTrip(newTrip())}>New trip</button>
        <button onClick={() => s.addTrip(copyTrip(trip))}>Duplicate current trip</button>
        <button onClick={() => s.addTrip(exampleTrip())}>Load example trip</button>
        <button onClick={() => { if (window.confirm('Delete "' + trip.title + '" from this device?')) s.removeTrip(trip.id); }}>Delete current trip</button></div>
    </div></Dialog>}
    {modal === 'gpx' && <Dialog title="Export routed days" close={() => setModal(null)}><div className="stack">
      <p>Days {trip.days.flatMap((d,i) => d.route ? [] : [i + 1]).join(', ')} have no completed track and will be skipped.</p>
      <button className="primary" onClick={downloadTrack}>Export {sum.routed} routed {sum.routed === 1 ? 'day' : 'days'}</button>
    </div></Dialog>}
  </>;
}

export default function App() {
  const ready = useItineraryStore(s => s.ready), trip = useItineraryStore(activeTrip);
  const [incoming, setIncoming] = useState(readIncoming);
  useEffect(() => {
    const check = () => setIncoming(readIncoming());
    window.addEventListener('hashchange', check);
    return () => window.removeEventListener('hashchange', check);
  }, []);
  const dismiss = () => {
    history.replaceState(null, '', location.pathname + location.search);
    setIncoming(null);
  };
  if (!ready) return <main className="shell" role="status">Opening trip library…</main>;
  return <><Workspace key={trip.id + (incoming ? '-preview' : '')} trip={trip} />
    {incoming && <Dialog title="Shared itinerary" close={dismiss}>{typeof incoming === 'string' ? <p role="alert">{incoming}</p>
      : <TripPreview trip={incoming} save={() => { useItineraryStore.getState().addTrip(incoming); dismiss(); }} />}</Dialog>}
  </>;
}
