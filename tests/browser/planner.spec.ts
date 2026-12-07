import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type BrowserContext } from '@playwright/test';
import { encode } from '../fixture';
import type { Coordinates } from '../../src/types/itinerary';

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
async function providers(context: BrowserContext) {
  const calls: string[] = [];
  await context.route(/\/\d+\/\d+\/\d+\.png(?:\?|$)/, r => r.fulfill({ contentType: 'image/png', body: pixel }));
  await context.route('**/route', async r => {
    const body = r.request().postDataJSON();
    const coords: Coordinates[] = body.locations.map((p: {lat: number; lon: number}) => [p.lat, p.lon]);
    calls.push(body.costing);
    if (coords[0][0] === -41.8041 && body.costing === 'bicycle') {
      await r.fulfill({ status: 400, json: { error_code: 442, error: 'No path could be found for input' } }); return;
    }
    await r.fulfill({ json: { trip: { summary: { length: 12.45, time: 3700 },
      legs: coords.slice(1).map((p, i) => ({ shape: encode([coords[i], p]) })) } } });
  });
  await context.route('**/height', r => r.fulfill({ json: { height: r.request().postDataJSON().shape.map((_: unknown, i: number) => 100 + i) } }));
  await context.route('**/api/?q=*', r => r.fulfill({ json: { features: [{ properties: { name: 'Test Hut', country: 'NZ' },
    geometry: { coordinates: [169.32,-45.19] } }] } }));
  return calls;
}

test('three-day Sheets import, fallback, offline reload, daily GPX segments, CSV, print and share', async ({ page, context }) => {
  const calls = await providers(context);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await page.getByLabel('Trip title').fill('Ridge & River');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByLabel('Paste itinerary rows').fill('Day\tStart\tWaypoints\tEnd\tAccommodation\tNotes\n1\tClyde\t-45.21,169.32\tAlexandra\tPrivate hut\tGate 221\n2\tSt Arnaud\t\tMolesworth Station\tCamp\tWalk\n3\tLake Coleridge\t\tCastle Hill Village\tTown\tWater');
  await page.getByRole('button', { name: 'Preview import' }).click();
  await page.getByLabel('Import mode').selectOption('replace');
  await page.getByRole('button', { name: 'Apply import' }).click();
  await expect(page.locator('.hero')).toContainText('3 days · 3 routed', { timeout: 20000 });
  await expect(page.locator('.grid-panel .walking')).toHaveText('Hike-a-bike');
  await expect(page.locator('.map-frame .leaflet-overlay-pane path.leaflet-interactive').first()).toBeAttached();
  await page.getByLabel('Distance unit').selectOption('mi');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export GPX', exact: true }).click();
  const gpx = await downloaded;
  const xml = await readFile((await gpx.path())!, 'utf8');
  expect(xml.match(/<trkseg>/g)).toHaveLength(3);
  expect(xml).toContain('<trkpt lat="-45.21" lon="169.32"/>');
  expect(xml).toContain('<trkseg>\n<trkpt lat="-41.8041" lon="172.8483"/>');
  expect(xml).toContain('Ridge &amp; River');
  const csvDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  expect(await readFile((await (await csvDownload).path())!, 'utf8')).toContain('"Private hut","Gate 221"');
  const requestCount = calls.length;
  await context.route('**/route', r => r.abort());
  await page.reload();
  await expect(page.locator('.hero')).toContainText('3 days · 3 routed');
  expect(calls.length).toBe(requestCount);
  await page.getByRole('button', { name: 'Dossier & packing' }).click();
  await page.getByLabel('Packing item').fill('Repair kit');
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByLabel('Repair kit', { exact: true }).check();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.day-sheet')).toHaveCount(3);
  await expect(page.locator('.mast')).toBeHidden();
  expect((await page.pdf({ format: 'A4' })).length).toBeGreaterThan(1000);
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'Share trip' }).click();
  const url = await page.getByLabel('Preview link').inputValue();
  expect(decodeURIComponent(url)).not.toMatch(/Gate 221|Private hut|Repair kit/);
  await page.goto(url);
  await expect(page.getByRole('dialog')).toContainText('Ridge & River');
  await page.getByRole('button', { name: 'Save a copy' }).click();
  await expect(page.getByRole('button', { name: 'Trip library' })).toContainText('2');
  expect(errors).toEqual([]);
});

test('mobile place confirmation, map pin, keyboard commit/cancel, library resume and import undo', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await providers(context);
  await page.goto('/');
  await page.getByLabel('Start day 1', { exact: true }).fill('Test Hut');
  await page.getByLabel('Start day 1', { exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Find place' }).click();
  await page.getByRole('button', { name: /Test Hut, NZ/ }).click();
  await page.getByLabel('End day 1', { exact: true }).fill('discard this');
  await page.getByLabel('End day 1', { exact: true }).press('Escape');
  await expect(page.getByLabel('End day 1', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Map & profile' }).click();
  await page.getByLabel('Place pin').selectOption('destination');
  await page.locator('.map-canvas').click({ position: { x: 175, y: 95 } });
  await expect(page.locator('.hero')).toContainText('1 day · 1 routed');
  await page.getByRole('button', { name: 'Itinerary', exact: true }).click();
  await page.getByRole('button', { name: 'Add day' }).click();
  await expect(page.getByLabel('Start day 2', { exact: true })).not.toHaveValue('');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Day 2 details' })).toBeVisible();
  await page.getByLabel('End day 2', { exact: true }).evaluate(input => {
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', 'Start\tEnd\nClyde\tAlexandra');
    input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }));
  });
  await page.getByRole('button', { name: 'Preview import' }).click();
  await page.getByRole('button', { name: 'Apply import' }).click();
  await page.getByRole('button', { name: 'Undo import' }).click();
  await expect(page.locator('.hero')).toContainText('2 days');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('saved day downloads a native CNX with export-only stops and no provider requests', async ({ page, context }) => {
  await providers(context);
  await page.goto('/');
  await expect(page.getByRole('button', {name:'Export to BiNavi'})).toHaveCount(0);
  await page.getByRole('button', {name:'Load example trip'}).click();
  await expect(page.locator('.hero')).toContainText('2 days · 2 routed');
  await page.reload();
  await expect(page.locator('.hero')).toContainText('2 days · 2 routed');
  const requests: string[] = [];
  page.on('request', r => { if (['fetch','xhr'].includes(r.resourceType())) requests.push(r.url()); });
  await page.getByRole('button', {name:'Export to BiNavi'}).click();
  const dialog = page.getByRole('dialog'), csv = dialog.getByLabel('Preset CSV');
  await expect(dialog).toContainText('0 course points');
  await csv.setInputFiles({name:'stops.csv', mimeType:'text/csv', buffer:Buffer.from('name,lat,lon\nHut,,169')});
  await expect(dialog.getByRole('alert')).toContainText('row 2: lat');
  await expect(dialog.getByRole('button', {name:'Download CNX'})).toBeDisabled();
  await csv.setInputFiles({name:'stops.csv', mimeType:'text/csv',
    buffer:Buffer.from('name,lat,lon,category\n"Wai & Māra",-45.21885,169.3489,water')});
  await expect(dialog).toContainText('1 course points');
  await expect(dialog).toContainText('km from start');
  await dialog.getByLabel('Use generic waypoints for all stops').check();
  const pending = page.waitForEvent('download');
  await dialog.getByRole('button', {name:'Download CNX'}).click();
  const file = await pending;
  const xml = await readFile((await file.path())!, 'utf8');
  const id = xml.match(/<Id>(\d{7})<\/Id>/)?.[1];
  expect(id).toBeDefined();
  expect(file.suggestedFilename()).toBe(id + '_Central-Otago-overnighter-day-1.cnx');
  expect(xml).toContain('<Type>0</Type><Descr>Wai &amp; Māra</Descr>');
  expect(xml).toContain('<TracksCount>2</TracksCount>');
  expect(xml).toContain('<PointCount>1</PointCount>\n<Points>');
  expect(xml).not.toContain('Alexandra');
  expect(requests).toEqual([]);
});

test('WordPress embed opens and supports a browser download', async ({ page, context }) => {
  await providers(context);
  const embed = (await readFile('wordpress/embed.html', 'utf8')).replaceAll('https://planner.pakiki.net/', 'http://127.0.0.1:4175/');
  const host = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(embed); });
  await new Promise<void>(resolve => host.listen(0, '127.0.0.1', resolve));
  try {
    await page.goto('http://127.0.0.1:' + (host.address() as AddressInfo).port);
    const planner = page.frameLocator('iframe');
    await planner.getByRole('button', { name: 'Load example trip' }).click();
    await expect(planner.locator('.hero')).toContainText('2 days · 2 routed');
    const dl = page.waitForEvent('download');
    await planner.getByRole('button', { name: 'Export GPX', exact: true }).click();
    expect((await dl).suggestedFilename()).toBe('Central-Otago-overnighter.gpx');
    await expect(page.getByRole('link', { name: 'Open full-screen planner' })).toHaveAttribute('target', '_blank');
  } finally { host.closeAllConnections(); host.close(); }
});
