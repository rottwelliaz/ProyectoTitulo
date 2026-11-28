import { defineConfig } from '@playwright/test';
import config from './playwright.audit-20261127.config.mjs';
import path from 'node:path';
const out=path.resolve('../output/auditoria-2026-11-27');
export default defineConfig({...config,testMatch:/audit-20261127-states\.spec\.ts/,projects:[{name:'chromium',use:{browserName:'chromium'}}],grepInvert:[],outputDir:path.join(out,'states-results'),reporter:[['line'],['json',{outputFile:path.join(out,'states-results.json')}]]});
