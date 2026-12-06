import { useState } from 'react';
import type { Trip } from '../types/itinerary';
import { distance, duration, id, totals } from '../lib/trips';
import { useItineraryStore } from '../store/useItineraryStore';
import { ElevationProfile, TrackDiagram } from './DayCharts';

export function Dossier({ trip }: { trip: Trip }) {
  const [item, setItem] = useState(''), [includePacking, setIncludePacking] = useState(true);
  const edit = useItineraryStore(s => s.editTrip);
  const sum = totals(trip);
  return <section className="dossier">
    <header className="panel-head"><div><p className="eyebrow">Trip dossier</p><h2>{trip.title || 'Untitled trip'}</h2></div>
      <button className="primary no-print" onClick={() => window.print()}>Print / save PDF</button></header>
    <p>{sum.routed} of {trip.days.length} days routed · {distance(sum.metres, trip.unit)} · {duration(sum.seconds)} moving</p>
    <p>{sum.profiled ? Math.round(sum.gain) + ' m ascent · ' + Math.round(sum.loss) + ' m descent' : 'Elevation unavailable'} · {sum.profiled} of {trip.days.length} days with elevation</p>
    {trip.days.map((d, i) => <article className="day-sheet" key={d.id}>
      <p className="eyebrow">Day {i + 1}</p><h3>{d.origin.name || 'Start pending'} to {d.destination.name || 'end pending'}</h3>
      {d.waypoints.length > 0 && <p>Via {d.waypoints.map(s => s.name).join(' · ')}</p>}
      {d.route ? <><p><strong>{distance(d.route.distanceM, trip.unit)} · {duration(d.route.seconds)}</strong>
        {d.route.mode === 'pedestrian' ? ' · Hike-a-bike (whole day, walking time)' : ' · Bicycle'}
        {d.route.elevation && ' · ' + Math.round(d.route.elevation.gainM) + ' m ascent · ' + Math.round(d.route.elevation.lossM) + ' m descent'}</p>
        <div className="sheet-figures"><TrackDiagram route={d.route} /><ElevationProfile route={d.route} unit={trip.unit} /></div>
      </> : <p className="note">Unrouted day · excluded from trip totals and GPX.</p>}
      {d.overnight && <p><strong>Overnight</strong> {d.overnight}</p>}
      {d.notes && <p className="notes"><strong>Trail notes</strong>{'\n'}{d.notes}</p>}
    </article>)}
    <section className={'packing panel' + (includePacking ? '' : ' no-print')}>
      <div className="panel-head"><h3>Packing checklist</h3><label className="check no-print"><input type="checkbox"
        checked={includePacking} onChange={e => setIncludePacking(e.target.checked)} /> Include in print</label></div>
      {trip.packing.map(p => <div className="packing-item" key={p.id}><label className="check"><input type="checkbox" checked={p.checked}
        onChange={e => edit({ packing: trip.packing.map(v => v.id === p.id ? { ...v, checked: e.target.checked } : v) })} /> {p.name}</label>
        <button className="no-print" aria-label={'Remove ' + p.name} onClick={() => edit({ packing: trip.packing.filter(v => v.id !== p.id) })}>Remove</button></div>)}
      <form className="actions no-print" onSubmit={e => { e.preventDefault(); if (item.trim()) {
        edit({ packing: [...trip.packing, { id: id(), name: item.trim(), checked: false }] }); setItem('');
      } }}><input aria-label="Packing item" placeholder="Add a packing item" value={item} onChange={e => setItem(e.target.value)} />
        <button disabled={!item.trim()}>Add item</button></form>
    </section>
  </section>;
}
