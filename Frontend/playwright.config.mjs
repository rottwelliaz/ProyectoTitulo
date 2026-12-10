import { defineConfig } from '@playwright/test';
import { availableParallelism } from 'node:os';

const browserNames = ['chromium', 'firefox', 'webkit'];
const baseURL = 'http://127.0.0.1:4322';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: Math.min(4, availableParallelism()),
  forbidOnly: true,
  timeout: 60000,
  expect: { timeout: 15000 },
  use: { baseURL, headless: true, serviceWorkers: 'block', proxy: { server: 'http://127.0.0.1:1', bypass: '127.0.0.1,localhost' } },
  projects: browserNames.map(browserName => ({ name: browserName, use: { browserName } })),
  webServer: process.env.TEST_EXTERNAL_SERVER ? undefined : {
    command: 'node tests/serve-preview.mjs',
    url: baseURL,
    timeout: 300000,
    reuseExistingServer: false,
  },
});
