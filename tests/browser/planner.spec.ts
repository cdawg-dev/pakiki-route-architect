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

test('route weather opens the active trip with ordered, confirmed endpoints', async ({ page, context }) => {
  await providers(context);
  await context.route('https://shop.pakiki.net/travel-tools/route-weather/', route =>
    route.fulfill({ contentType: 'text/html', body: '<title>Weather dashboard</title>' }));
  await page.goto('/');
  const weather = page.getByRole('button', { name: 'Check route weather' });
  await weather.click();
  await expect(page.getByRole('alert')).toHaveText('Confirm the start for day 1 before checking route weather.');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Load example trip' }).click();
  const opened = context.waitForEvent('page');
  await weather.click();
  const dashboard = await opened;
  await dashboard.waitForURL(/\/route-weather\/#journey=/);
  const url = new URL(dashboard.url());
  expect(url.origin).toBe('https://shop.pakiki.net');
  expect(url.search).toBe('');
  const payload = JSON.parse(decodeURIComponent(url.hash.slice('#journey='.length)));
  expect(payload).toEqual({ version: 1, days: [
    { from: { name: 'Clyde', lat: expect.any(Number), lon: expect.any(Number) },
      to: { name: 'Alexandra', lat: expect.any(Number), lon: expect.any(Number) } },
    { from: { name: 'Alexandra', lat: expect.any(Number), lon: expect.any(Number) },
      to: { name: 'Chatto Creek', lat: expect.any(Number), lon: expect.any(Number) } },
  ] });
});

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
  const bike = page.locator('.map-frame .route-line');
  await expect(bike).toHaveAttribute('stroke', '#b80060');
  await expect(page.locator('.map-frame .route-outline')).toHaveAttribute('stroke', '#fff');
  await page.getByRole('button', { name: 'Select day 2' }).click();
  await expect(bike).toHaveAttribute('stroke-dasharray', '9 8');
  await page.getByRole('button', { name: 'Select day 1' }).click();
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

test('copied street address retries cleanly and a full Google Maps waypoint link uses the pin, not the camera', async ({ page, context }) => {
  await providers(context);
  const searches: string[] = [];
  await context.route('**/api/?q=*', r => {
    const q = new URL(r.request().url()).searchParams.get('q')!;
    searches.push(q);
    return r.fulfill({ json: { features: q === '9 Ardmore Street, Wānaka' ? [{
      properties: { housenumber:'9', street:'Ardmore Street', city:'Wānaka', postcode:'9305', country:'New Zealand' },
      geometry: { coordinates:[169.13,-44.7] },
    }] : [] } });
  });
  await page.goto('/');
  const start = page.getByLabel('Start day 1', { exact:true });
  await start.fill('Sample cafe, 2/9 Ardmore Street, Wānaka 9305, New Zealand');
  await start.press('Enter');
  await page.getByRole('button', { name:'Find place' }).click();
  await page.getByRole('button', { name:/9 Ardmore Street, Wānaka, 9305/ }).click();
  expect(searches).toEqual(['Sample cafe, 2/9 Ardmore Street, Wānaka 9305, New Zealand', '9 Ardmore Street, Wānaka']);
  const via = page.getByLabel('Waypoints day 1', {exact:true});
  await via.fill('https://www.google.com/maps/place/Sample+tap/@-44.7,169.13,14z/data=!3d-44.6!4d169.14!16sxyz');
  await via.press('Enter');
  await expect(via).toHaveValue('Sample tap');
  const end = page.getByLabel('End day 1', {exact:true});
  await end.fill('Alexandra');
  const route = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/route'));
  await end.press('Enter');
  expect((await route).postDataJSON().locations[1]).toMatchObject({ lat:-44.6, lon:169.14 });
  await expect(page.getByRole('button', {name:'Export to BiNavi'})).toBeVisible();
  expect(searches).toHaveLength(2);
  await via.fill('Sample tap; -44.8, 169.25');
  await via.press('Enter');
  await page.getByRole('button', {name:'Export to BiNavi'}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('2 course points');
  await expect(dialog).toContainText('Sample tap (itinerary)');
  await expect(dialog).toContainText('Waypoint 2 (itinerary)');
  const tcxDownload = page.waitForEvent('download');
  const instructions = dialog.getByText('Transfer instructions: TCX, CNX or GPX?');
  await instructions.focus();
  await instructions.press('Enter');
  await expect(dialog.getByRole('link', {name:'Why GPX waypoints may not transfer'})).toBeVisible();
  await expect(dialog.getByText('Navigation → Routes', {exact:true})).toBeVisible();
  await dialog.getByRole('button', {name:'Download TCX for app sync'}).click();
  const tcx = await tcxDownload;
  expect(tcx.suggestedFilename()).toMatch(/-sync-test\.tcx$/);
  const tcxXml = await readFile((await tcx.path())!, 'utf8');
  expect(tcxXml.match(/<CoursePoint>/g)).toHaveLength(2);
  expect(tcxXml).toContain('<CoursePoint><Name>Sample tap</Name>');
  expect(tcxXml).toContain('<CoursePoint><Name>Waypoint 2</Name>');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', {name:'Download CNX'}).click();
  const xml = await readFile((await (await download).path())!, 'utf8');
  expect(xml).toContain('<PointCount>2</PointCount>');
  expect(xml).toContain('<Descr>Sample tap</Descr>');
  expect(xml).toContain('<Descr>Waypoint 2</Descr>');
});

test('a long day routes and exports as one track after adding a real intermediate stop', async ({ page, context }) => {
  await providers(context);
  const requests: Coordinates[][] = [];
  await context.route('**/route', r => {
    const coords: Coordinates[] = r.request().postDataJSON().locations
      .map(({ lat, lon }: {lat: number; lon: number}) => [lat, lon]);
    requests.push(coords);
    if (coords[coords.length - 1][1] - coords[0][1] > 1.3)
      return r.fulfill({ status:400, json:{ error_code:154, error:'Path distance exceeds the max distance limit: 150000 meters' } });
    return r.fulfill({ json:{ trip:{ summary:{ length:112, time:18000 }, legs:[{shape:encode(coords)}] } } });
  });
  await page.goto('/');
  for (const [label,value] of [['Start day 1','0,0'],['End day 1','0,2']]) {
    await page.getByLabel(label, {exact:true}).fill(value);
    await page.getByLabel(label, {exact:true}).press('Enter');
  }
  await expect(page.getByRole('alert')).toContainText('150 km limit');
  await expect(page.getByRole('alert')).toContainText('Add a waypoint');
  await page.getByLabel('Waypoints day 1', {exact:true}).fill('0,1');
  await page.getByLabel('Waypoints day 1', {exact:true}).press('Enter');
  await expect(page.locator('.hero')).toContainText('1 day · 1 routed');
  expect(requests).toEqual([[[0,0],[0,2]],[[0,0],[0,1],[0,2]],[[0,0],[0,1]],[[0,1],[0,2]]]);
  const dl = page.waitForEvent('download');
  await page.getByRole('button', {name:'Day GPX',exact:true}).click();
  const text = await readFile((await (await dl).path())!, 'utf8');
  expect(text.match(/<trkseg>/g)).toHaveLength(1);
  expect(text.match(/<trkpt /g)).toHaveLength(3);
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
