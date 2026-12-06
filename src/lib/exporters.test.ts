import { exampleTrip, parsePointInput } from './geocoding';
import { itineraryToCsv, itineraryToGpx } from './exporters';
import { importPreview, readTable } from './importer';
import { privateDefaults, readSnapshot, shareUrl, snapshot } from './snapshots';
import { routeKey } from './routing';
import { result } from '../../tests/fixture';
import { totals } from './trips';

describe('exchange formats', () => {
  it('round-trips CSV with embedded line breaks, coordinates, formulas and waypoint names containing delimiters', () => {
    const trip = exampleTrip();
    trip.days[0].origin = parsePointInput('-44,171');
    trip.days[0].waypoints = [{ name: 'Hill, "East"; pass', coord: [-45,172] }];
    trip.days[0].notes = '=first\n"second"';
    const csv = itineraryToCsv(trip), table = readTable(csv);
    expect(csv).toContain("'=first");
    const preview = importPreview(table, table.mapping);
    expect(preview.days[0]).toMatchObject({ origin: trip.days[0].origin, notes: trip.days[0].notes,
      waypoints: trip.days[0].waypoints, overnight: 'Alexandra' });
    table.rows[0][table.mapping.start] = 'Different place';
    expect(importPreview(table, table.mapping).days[0].origin.coord).toBeNull();
  });
  it('maps Sheets aliases, previews missing places and flags ambiguous legacy comma lists', () => {
    const t = readTable('From\tVia\tTo\tTrail Notes\nClyde\tSummit, Hut\tAlexandra\tCheck water');
    const p = importPreview(t, t.mapping);
    expect(p.warnings).toHaveLength(2);
    expect(p.days[0].waypoints).toHaveLength(1);
    expect(p.days[0].notes).toBe('Check water');
    expect(() => readTable('"unterminated')).toThrow();
  });
  it('writes distinct GPX segments in trip order and excludes unresolved routes from totals', () => {
    const trip = exampleTrip();
    trip.days[0].route = result(trip.days[0], routeKey(trip.days[0])!);
    expect(totals(trip)).toMatchObject({ routed: 1, profiled: 1, metres: 12450 });
    expect(() => itineraryToGpx(trip.days, 'Incomplete')).toThrow();
    trip.days[1].origin = parsePointInput('Lake Coleridge');
    trip.days[1].route = result(trip.days[1], routeKey(trip.days[1])!, { elevation: null });
    const xml = new DOMParser().parseFromString(itineraryToGpx(trip.days, 'Hill & vale'), 'application/xml');
    expect(xml.querySelector('name')?.textContent).toBe('Hill & vale');
    expect(xml.querySelectorAll('trkseg')).toHaveLength(2);
    expect(xml.querySelectorAll('trkseg')[1].firstElementChild?.getAttribute('lat')).toBe('-43.4027');
    expect(totals(trip)).toMatchObject({ routed: 2, profiled: 1 });
  });
  it('shares stops in a fragment, omits private fields by default and creates fresh IDs', () => {
    const t = exampleTrip();
    t.days[0].notes = 'Gate code 1959';
    const str = snapshot(t, privateDefaults);
    const url = shareUrl(str, 'https://example.org/?embed=1')!;
    expect(url).not.toContain('1959');
    const restored = readSnapshot(decodeURIComponent(new URL(url).hash.slice(6)));
    expect(restored.days[0].id).not.toBe(t.days[0].id);
    expect(restored.days[0].overnight).toBe('');
    expect(restored.days[0].origin).toEqual(t.days[0].origin);
    expect(shareUrl('x'.repeat(9000), url)).toBeNull();
    expect(() => readSnapshot('{"version":2}')).toThrow();
  });
});
