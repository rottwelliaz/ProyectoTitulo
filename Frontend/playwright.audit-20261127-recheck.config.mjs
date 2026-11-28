import { defineConfig } from '@playwright/test';
import config from './playwright.audit-20261127.config.mjs';
import path from 'node:path';
const out=path.resolve('../output/auditoria-2026-11-27');
export default defineConfig({...config,testMatch:/audit-20261127-recheck\.spec\.ts/,grepInvert:[],outputDir:path.join(out,'recheck-results'),reporter:[['line'],['json',{outputFile:path.join(out,'recheck-results.json')}],['html',{outputFolder:path.join(out,'recheck-report'),open:'never'}]]});
