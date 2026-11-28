import { defineConfig } from '@playwright/test';
import config from './playwright.audit-20261127.config.mjs';
import path from 'node:path';
const out=path.resolve('../output/auditoria-2026-11-27');
export default defineConfig({...config,testMatch:/audit-20261127-legacy-navigation\.spec\.ts/,grep:/Los tres temas se pueden seleccionar/,grepInvert:[],workers:1,outputDir:path.join(out,'theme-results'),reporter:[['line'],['json',{outputFile:path.join(out,'theme-results.json')}]]});
