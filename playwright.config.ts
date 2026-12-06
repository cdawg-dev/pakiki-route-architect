import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser', workers: 2, timeout: 45000,
  testMatch: process.env.PAKIKI_LIVE === '1' ? 'live.spec.ts' : ['planner.spec.ts', 'failures.spec.ts'],
  expect: { timeout: 10000 },
  use: {
    baseURL: 'http://127.0.0.1:4175',
    channel: process.env.PW_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
    viewport: { width: 1440, height: 950 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4175 --strictPort',
    url: 'http://127.0.0.1:4175',
    reuseExistingServer: !process.env.CI,
  },
});
