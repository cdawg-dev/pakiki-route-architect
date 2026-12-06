import { expect, test } from '@playwright/test';

// Opt-in only. Send one real day of public test coordinates to the configured services.
test('live Central Otago bicycle route, elevation and map', async ({ page }, info) => {
  test.setTimeout(85000);
  await page.setViewportSize({ width: 390, height: 844 });
  page.on('requestfailed', r => {
    if (/\/(route|height)$/.test(r.url())) console.log(r.url(), r.failure()?.errorText);
  });
  await page.goto('/');
  await page.getByLabel('Start day 1', { exact: true }).fill('Clyde');
  await page.getByLabel('Start day 1', { exact: true }).press('Tab');
  await page.getByLabel('End day 1', { exact: true }).fill('Alexandra');
  await page.getByLabel('End day 1', { exact: true }).press('Enter');
  await expect(page.locator('.hero')).toContainText('1 day · 1 routed', { timeout: 45000 });
  console.log('Live day:', await page.locator('.metrics-cell').innerText(), await page.locator('.day-output').innerText());
  await expect(page.locator('.day-output')).toContainText('m ascent');
  await page.setViewportSize({ width: 1440, height: 950 });
  await expect(page.locator('.map-frame .leaflet-overlay-pane path.leaflet-interactive').first()).toBeAttached();
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible({ timeout: 18000 });
  await page.screenshot({ path: info.outputPath('live-planner.png'), fullPage: true });
});
