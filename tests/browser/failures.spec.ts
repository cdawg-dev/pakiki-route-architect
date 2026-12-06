import { expect, test } from '@playwright/test';
import { encode } from '../fixture';
import type { Coordinates } from '../../src/types/itinerary';

test('service failure, retry, missing elevation and partial GPX are explicit in the editor', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let requests = 0, heightAttempts = 0;
  await page.route('**/route', async r => {
    requests++;
    if (requests === 1) { await r.fulfill({ status: 503, body: 'Service unavailable' }); return; }
    const points: Coordinates[] = r.request().postDataJSON().locations.map((p: { lat: number; lon: number }) => [p.lat, p.lon]);
    await r.fulfill({ json: { trip: { summary: { length: 8, time: 1800 }, legs: [{ shape: encode(points) }] } } });
  });
  await page.route('**/height', r => { heightAttempts++; return r.fulfill({ status: 503, body: 'Unavailable' }); });
  await page.goto('/');
  for (const [field, value] of [['Start', 'Clyde'], ['End', 'Alexandra']]) {
    const input = page.getByLabel(field + ' day 1', { exact: true });
    await input.fill(value);
    await input.press('Enter');
  }
  await expect(page.getByRole('alert')).toContainText('busy');
  expect(requests).toBe(1);
  await page.getByRole('button', { name: 'Retry route' }).click();
  await expect(page.locator('.day-output')).toContainText('Elevation unavailable');
  await page.getByRole('button', { name: 'Retry profile' }).click();
  await expect(page.getByRole('status')).toContainText('saved track');
  expect(requests).toBe(2);
  expect(heightAttempts).toBe(2);
  await page.getByRole('button', { name: 'Add day' }).click();
  await page.getByRole('button', { name: 'Export GPX', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Days 2 have no completed track');
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export 1 routed day' }).click();
  expect((await file).suggestedFilename()).toMatch(/\.gpx$/);
});
