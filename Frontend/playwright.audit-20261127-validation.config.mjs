import { defineConfig } from '@playwright/test';
import config from './playwright.audit-20261127.config.mjs';
import path from 'node:path';
const out=path.resolve('../output/auditoria-2026-11-27');
export default defineConfig({...config,testMatch:/audit-20261127-validation\.spec\.ts/,projects:config.projects.filter(p=>p.name!=='firefox'),grepInvert:[],outputDir:path.join(out,'validation-results'),reporter:[['line'],['json',{outputFile:path.join(out,'validation-results.json')}],['html',{outputFolder:path.join(out,'validation-report'),open:'never'}]]});
