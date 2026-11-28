import { defineConfig } from '@playwright/test';
import config from './playwright.audit-20261127.config.mjs';
import path from 'node:path';
const out=path.resolve('../output/auditoria-2026-11-27');
const suffix=process.env.AUDIT_FINAL_SUFFIX||'';
export default defineConfig({...config,testMatch:/audit-20261127-final\.spec\.ts/,grepInvert:[],workers:1,outputDir:path.join(out,`final${suffix}-results`),reporter:[['line'],['json',{outputFile:path.join(out,`final${suffix}-results.json`)}]]});
