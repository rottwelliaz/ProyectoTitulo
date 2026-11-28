import { defineConfig } from '@playwright/test';
import existing from './playwright.config.mjs';
import path from 'node:path';

const out = path.resolve('../output/auditoria-2026-11-27');
process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(out, 'browsers');
export default defineConfig({
  ...existing,
  testMatch: /audit-20261127-core\.spec\.ts/,
  grepInvert: [/Diseño .*páginas sin desbordamiento/, /panel .*px sin desbordamiento/],
  retries: 0,
  timeout: 60000,
  workers: 2,
  outputDir: path.join(out, 'test-results'),
  reporter: [['line'], ['json', { outputFile: path.join(out, 'playwright-results.json') }], ['html', { outputFolder: path.join(out, 'playwright-report'), open: 'never' }]],
  use: { baseURL: existing.use.baseURL, headless: true, screenshot: 'only-on-failure', trace: 'retain-on-failure', serviceWorkers: 'block' },
  projects: ['chromium', 'firefox', 'webkit'].map(browserName => ({ name: browserName, use: { browserName } })),
});
