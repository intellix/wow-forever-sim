// The smoke tests (tests/), in a browser against the dev server: each spec's
// page loads and simulates, and the engine counts what the gear carries. Run
// before a deploy and on each wowsims sync (.github/workflows), so an update
// that changes wowsims' data under the site fails there, not on the site.
//
//   npm test

import { defineConfig } from '@playwright/test';

const PORT = 5199;

export default defineConfig({
  testDir: 'tests',
  // Each page runs the engine on several workers of its own: a few pages at a time.
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Locally, the installed Chrome; in CI, Playwright's Chromium.
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    viewport: { width: 1440, height: 1000 },
  },
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
