import { defineConfig } from '@playwright/test';
import config from './playwright.audit-20261127.config.mjs';
import path from 'node:path';
const out=path.resolve('../output/auditoria-2026-11-27');
export default defineConfig({...config,testMatch:/audit-20261127-approval\.spec\.ts/,grep:/aprobación (fallida|exitosa)/,grepInvert:[],workers:1,outputDir:path.join(out,'approval-results'),reporter:[['line'],['json',{outputFile:path.join(out,'approval-results.json')}],['html',{outputFolder:path.join(out,'approval-report'),open:'never'}]]});
