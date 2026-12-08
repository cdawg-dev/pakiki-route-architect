import { Fragment, useEffect, useRef, useState } from 'react';
import { latLngBounds } from 'leaflet';
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import type { Coordinates, Day, Trip } from '../types/itinerary';
import { stopsOf } from '../lib/trips';
import { ElevationProfile } from './DayCharts';

export type PinTarget = 'origin' | 'destination' | 'waypoint' | number;
const topo = import.meta.env.VITE_TOPO_TILE_URL || 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png';
const osmCredit = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
const topoCredit = import.meta.env.VITE_TOPO_ATTRIBUTION ||
  osmCredit + ', SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)';

function Viewport({ days, scopeKey, onPin }: { days: Day[]; scopeKey: string; onPin?: (coord: Coordinates) => void }) {
  const map = useMapEvents({ click: e => onPin?.([+e.latlng.lat.toFixed(6), +e.latlng.wrap().lng.toFixed(6)]) });
  const latest = useRef(days);
  latest.current = days;
  useEffect(() => {
    const coords = latest.current.flatMap(day => day.route?.geometry ?? stopsOf(day).flatMap(s => s.coord ? [s.coord] : []));
    if (coords.length) map.fitBounds(latLngBounds(coords), { padding: [25, 25], maxZoom: 14, animate: false });
  }, [map, scopeKey]);
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}
function SelectedAttribution() {
  const map = useMap();
  useEffect(() => {
    const credit = 'Routing: <a href="https://valhalla.github.io/valhalla/">Valhalla</a> · <a href="https://www.openstreetmap.org/fixthemap">Fix the map</a>';
    map.attributionControl?.addAttribution(credit);
    return () => { map.attributionControl?.removeAttribution(credit); };
  }, [map]);
  return null;
}

export default function MapDashboard({ trip, day, pinTarget, setPin, applyPin }: {
  trip: Trip; day: Day; pinTarget: PinTarget | null; setPin: (target: PinTarget | null) => void;
  applyPin: (coord: Coordinates) => void;
}) {
  const [scope, setScope] = useState('day'), [layer, setLayer] = useState('topo'), [failed, setFailed] = useState(false);
  const number = trip.days.indexOf(day) + 1;
  const days = scope === 'day' ? [day] : trip.days;
  const routeLayers = days.map(d => {
    if (!d.route) return null;
    const walking = d.route.mode === 'pedestrian', weight = d.id === day.id ? 6 : 4;
    const options = { opacity: 1, dashArray: walking ? '9 8' : undefined };
    return <Fragment key={d.id}>
      <Polyline positions={d.route.geometry} interactive={false} className="route-outline"
        pathOptions={{ ...options, color: '#fff', weight: weight + 4 }} />
      <Polyline positions={d.route.geometry} interactive={false} className="route-line"
        pathOptions={{ ...options, color: walking ? '#985006' : '#b80060', weight }} />
    </Fragment>;
  });
  const viewKey = JSON.stringify(days.map(d => [d.id, d.revision, d.route?.computedAt, stopsOf(d).map(s => s.coord)]));
  return <section className="panel map-panel">
    <div className="panel-head"><h2>Route map</h2><select aria-label="Map extent" value={scope} onChange={e => setScope(e.target.value)}>
      <option value="day">Day {number}</option><option value="all">Whole trip</option>
    </select></div>
    <div className={'map-frame' + (pinTarget !== null ? ' pin-active' : '')}>
      <MapContainer center={[-43.6, 170.4]} zoom={6} scrollWheelZoom={false} className="map-canvas">
        <TileLayer key={layer} url={layer === 'topo' ? topo : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'}
          attribution={layer === 'topo' ? topoCredit : osmCredit} maxNativeZoom={layer === 'topo' ? 17 : 19}
          eventHandlers={{ tileerror: () => setFailed(true) }} />
        <SelectedAttribution /><Viewport days={days} scopeKey={viewKey} onPin={pinTarget !== null ? applyPin : undefined} />
        {routeLayers}
        {days.map(d => <Fragment key={d.id}>
          {stopsOf(d).map((s, i) => s.coord && <CircleMarker key={i} center={s.coord} radius={i === 0 ? 7 : 5}
            pathOptions={{ color: '#144333', weight: 2, fillColor: i === 0 ? '#fff' : '#eebe69', fillOpacity: 1 }}>
            <Tooltip>{s.name}</Tooltip>
          </CircleMarker>)}
        </Fragment>)}
      </MapContainer>
    </div>
    <div className="map-tools">
      <label>Basemap <select value={layer} onChange={e => { setLayer(e.target.value); setFailed(false); }}>
        <option value="topo">Topographic</option><option value="street">Street</option></select></label>
      <label>Place pin <select value={pinTarget === null ? '' : String(pinTarget)} onChange={e => {
        const v = e.target.value;
        setPin(v === '' ? null : /^\d+$/.test(v) ? Number(v) : v as PinTarget);
      }}>
        <option value="">Choose stop</option><option value="origin">Start</option>
        {day.waypoints.map((_, i) => <option key={i} value={i}>Waypoint {i + 1}</option>)}
        <option value="waypoint">New waypoint</option><option value="destination">End</option>
      </select></label>
    </div>
    {pinTarget !== null && <p role="status" className="note">Tap the map to set this stop for day {number}. <button onClick={() => setPin(null)}>Cancel pin</button></p>}
    {failed && <p className="note" role="status">Some map tiles are unavailable. Try the other basemap. Saved tracks remain visible.</p>}
    <div className="profile-wrap"><ElevationProfile route={day.route} unit={trip.unit} /></div>
  </section>;
}
