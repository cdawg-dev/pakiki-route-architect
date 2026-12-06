import { useState } from 'react';
import type { Trip } from '../types/itinerary';
import { columns, importPreview, readTable, type Column } from '../lib/importer';
import { download, fileStem } from '../lib/exporters';
import { privateDefaults, readSnapshot, shareUrl, snapshot } from '../lib/snapshots';
import { useItineraryStore } from '../store/useItineraryStore';
import { Dialog } from './Dialog';

export function TripPreview({ trip, save }: { trip: Trip; save: () => void }) {
  return <div className="stack"><h3>{trip.title || 'Untitled trip'}</h3>
    <ol className="day-list">{trip.days.map(d => <li key={d.id}>{d.origin.name || 'Start pending'} to {d.destination.name || 'end pending'}</li>)}</ol>
    <p>Save a new copy in your library to edit these days and calculate their routes.</p>
    <button className="primary" onClick={save}>Save a copy</button></div>;
}

export function ShareDialog({ trip, close }: { trip: Trip; close: () => void }) {
  const [include, setInclude] = useState(privateDefaults), [message, setMessage] = useState('');
  const data = snapshot(trip, include), url = shareUrl(data, window.location.href);
  return <Dialog title="Share itinerary" close={close}><div className="stack">
    <p>Anyone with the link can see the trip title, places, coordinates and day order, and save their own copy. Routes recalculate when they save.</p>
    <fieldset><legend>Also include</legend>{(['overnight', 'notes', 'packing'] as const).map((k, i) =>
      <label className="check" key={k}><input type="checkbox" checked={include[k]} onChange={e => {
        setInclude({ ...include, [k]: e.target.checked }); setMessage('');
      }} />{['Overnight details', 'Trail notes', 'Packing checklist'][i]}</label>)}</fieldset>
    {url ? <><label>Preview link<input readOnly value={url} onFocus={e => e.target.select()} /></label>
      <button className="primary" onClick={async () => {
        try { await navigator.clipboard.writeText(url); setMessage('Link copied.'); }
        catch { setMessage('Select the link above and copy it.'); }
      }}>Copy trip link</button></> : <p className="note">This itinerary is too large for a reliable link. Share a trip file instead.</p>}
    <button onClick={() => download(data, fileStem(trip.title) + '.pakiki.json', 'application/json')}>Download trip file</button>
    {message && <p role="status">{message}</p>}
  </div></Dialog>;
}

type Table = ReturnType<typeof readTable>;
export function ImportDialog({ initial, close }: { initial: string; close: () => void }) {
  const [text, setText] = useState(initial), [table, setTable] = useState<Table | null>(null);
  const [replace, setReplace] = useState(false), [err, setErr] = useState(''), [fileTrip, setFileTrip] = useState<Trip | null>(null);
  const [hasHeader, setHasHeader] = useState<boolean | undefined>();
  let preview: ReturnType<typeof importPreview> | null = null, mappingError = '';
  if (table) try { preview = importPreview(table, table.mapping); }
  catch (e) { mappingError = e instanceof Error ? e.message : 'Invalid table.'; }

  function update(s: string) { setText(s); setTable(null); setFileTrip(null); setErr(''); setHasHeader(undefined); }
  function parse(s: string, header?: boolean) {
    setErr(''); setTable(null); setFileTrip(null);
    try {
      if (s.trimStart().startsWith('{')) setFileTrip(readSnapshot(s));
      else setTable(readTable(s, header));
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not read file.'); }
  }
  function mapColumn(k: Column, value: string) {
    if (table) setTable({ ...table, mapping: { ...table.mapping, [k]: Number(value) } });
  }
  return <Dialog title="Import itinerary" close={close}><div className="stack">
    <label>Paste rows from Sheets or CSV<textarea aria-label="Paste itinerary rows" rows={4} value={text} placeholder={'Start\tWaypoints\tEnd\tAccommodation\tNotes'}
      onChange={e => update(e.target.value)} /></label>
    <label>Or choose CSV, TSV or a Pakiki trip file<input type="file" accept=".csv,.tsv,.json,text/csv" onChange={async e => {
      const f = e.target.files?.[0]; if (!f) return;
      if (f.size > 2_000_000) { update(''); setErr('Import up to 2 MB at a time.'); return; }
      try { const s = await f.text(); update(s); parse(s); } catch { setErr('Could not open this file.'); }
    }} /></label>
    <button onClick={() => parse(text, hasHeader)}>Preview import</button>
    {table && <><label className="check"><input type="checkbox" checked={table.hasHeader} onChange={e => {
      setHasHeader(e.target.checked); parse(text, e.target.checked);
    }} /> First row contains column names</label>
      <div className="mapping">{columns.map(k => <label key={k}>{k}<select value={table.mapping[k]}
        onChange={e => mapColumn(k, e.target.value)}><option value="-1">Unmapped</option>
        {table.headers.map((h, i) => <option key={i} value={i}>{h || 'Column ' + (i + 1)}</option>)}
      </select></label>)}</div></>}
    {(err || mappingError) && <p className="warning" role="alert">{err || mappingError}</p>}
    {preview && <><h3>{preview.days.length} {preview.days.length === 1 ? 'day' : 'days'} to import</h3>
      <ol className="day-list">{preview.days.map((d, i) => <li key={i}>{d.origin.name || '(missing start)'} to {d.destination.name || '(missing end)'}</li>)}</ol>
      {preview.warnings.length > 0 && <details open><summary>Places to check ({preview.warnings.length})</summary><ul>
        {preview.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></details>}
      <label>Import mode<select value={replace ? 'replace' : 'append'} onChange={e => setReplace(e.target.value === 'replace')}>
        <option value="append">Append days</option><option value="replace">Replace current days</option></select></label>
      <button className="primary" onClick={() => {
        useItineraryStore.getState().importDays(preview!.days, replace); close();
      }}>Apply import</button></>}
    {fileTrip && <TripPreview trip={fileTrip} save={() => { useItineraryStore.getState().addTrip(fileTrip); close(); }} />}
  </div></Dialog>;
}
