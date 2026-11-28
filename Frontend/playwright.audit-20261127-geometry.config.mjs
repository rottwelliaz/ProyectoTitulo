import { defineConfig } from '@playwright/test';
import config from './playwright.audit-20261127.config.mjs';
import path from 'node:path';
const out=path.resolve('../output/auditoria-2026-11-27');
export default defineConfig({...config,workers:1,projects:[{name:'webkit',use:{browserName:'webkit'}}],grep:[/geometry (1366|390)/,/axe original \/resena/],grepInvert:[],outputDir:path.join(out,'geometry-results'),reporter:[['line'],['json',{outputFile:path.join(out,'geometry-results.json')}]]});
