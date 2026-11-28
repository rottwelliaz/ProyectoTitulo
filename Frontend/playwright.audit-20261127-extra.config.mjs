import { defineConfig } from '@playwright/test';
import config from './playwright.audit-20261127.config.mjs';
import path from 'node:path';
const out = path.resolve('../output/auditoria-2026-11-27');
export default defineConfig({
  ...config,
  testMatch: /audit-20261127-extra-.*\.spec\.ts/,
  grep: [/mensajes integrados (390x844|320x568)/, /tema .*cambio entre escritorio/, /avisos .*320px/, /tema abierto cambia/, /registro.*8 caracteres/, /registro conserva/, /theme coverage/, /exposed panels/, /mobile modal/, /reduced motion/],
  grepInvert: [],
  outputDir: path.join(out, 'extra-results'),
  reporter: [['line'], ['json', { outputFile: path.join(out, 'extra-results.json') }], ['html', { outputFolder: path.join(out, 'extra-report'), open: 'never' }]],
});
