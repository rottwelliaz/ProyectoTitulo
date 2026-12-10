import { defineConfig } from '@playwright/test';
import config from './playwright.audit-20261127.config.mjs';
import path from 'node:path';
const out = path.resolve('../output/auditoria-2026-11-27');
export default defineConfig({
  ...config,
  testMatch: /(?:booking-direct-flow|geolocation|navigation|password-recovery|professional-panel|reviews|users-availability)\.spec\.ts/,
  outputDir: path.join(out, 'legacy-results'),
  reporter: [['line'], ['json', { outputFile: path.join(out, 'legacy-results.json') }], ['html', { outputFolder: path.join(out, 'legacy-report'), open: 'never' }]],
});
