import type { RouteResult, Unit } from '../types/itinerary';
import { distance } from '../lib/trips';

export function ElevationProfile({ route, unit }: { route: RouteResult | null; unit: Unit }) {
  const samples = route?.elevation?.samples;
  if (!route || !samples) return <p className="empty-profile">{route ? 'Elevation unavailable for this track.' : 'The elevation profile appears once this day is routed.'}</p>;
  const heights = samples.map(p => p[1]);
  const low = Math.min(...heights), high = Math.max(...heights);
  const path = samples.map(([m, h], i) => (i ? 'L' : 'M') + (m / (route.distanceM || 1) * 590 + 5).toFixed(1) +
    ' ' + (74 - (h - low) / Math.max(high - low, 1) * 65).toFixed(1)).join(' ');
  return <figure className="profile">
    <figcaption><strong>Elevation profile</strong><span>{Math.round(low)} to {Math.round(high)} m</span></figcaption>
    <svg viewBox="0 0 600 85" role="img" aria-label={'Elevation profile over ' + distance(route.distanceM, unit)}>
      <path d="M5 20H595 M5 47H595 M5 75H595" fill="none" stroke="#d5ddd6" strokeDasharray="3 5" />
      <path d={path + ' L595 80 L5 80Z'} fill="#bbd3c4" />
      <path d={path} fill="none" stroke="#28634e" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
    <div className="chart-axis"><span>0 {unit}</span><span>{distance(route.distanceM / 2, unit)}</span><span>{distance(route.distanceM, unit)}</span></div>
  </figure>;
}

export function TrackDiagram({ route }: { route: RouteResult }) {
  const track = route.geometry;
  const cos = Math.max(.01, Math.cos(track[0][0] * Math.PI / 180));
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  const points = track.map(([lat, lon]) => {
    const x = ((lon - track[0][1] + 540) % 360 - 180) * cos;
    west = Math.min(west, x); east = Math.max(east, x);
    south = Math.min(south, lat); north = Math.max(north, lat);
    return [x, lat];
  });
  const scale = Math.min(370 / Math.max(.000001, east - west), 105 / Math.max(.000001, north - south));
  const path = points.map(([x, y]) => [(200 + (x - (east + west) / 2) * scale).toFixed(2),
    (65 - (y - (north + south) / 2) * scale).toFixed(2)]);
  return <figure className="track-diagram"><svg viewBox="0 0 400 130" role="img" aria-label="North-up outline of saved route">
    <polyline points={path.map(p => p.join(',')).join(' ')} stroke={route.mode === 'bicycle' ? '#28634e' : '#a85e0b'} fill="none" strokeWidth="2.4" />
    <circle cx={path[0][0]} cy={path[0][1]} r="4" fill="#fff" stroke="#244438" strokeWidth="2" />
    <circle cx={path[path.length - 1][0]} cy={path[path.length - 1][1]} r="4" fill="#244438" />
  </svg><figcaption>Saved route outline · North up · Routing data © OpenStreetMap contributors</figcaption></figure>;
}
