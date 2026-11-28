import { defineConfig } from '@playwright/test';
import existing from './playwright.config.mjs';
import path from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve('../output/auditoria-2026-11-27/browsers');
const mode=process.env.TEST_PREVIEW?'preview':'dev';
export default defineConfig({...existing,testMatch:/(?:^|[/\\])(recovery-a01|password-recovery)\.spec\.ts$/,workers:2,
 use:{baseURL:existing.use.baseURL,headless:true,serviceWorkers:'block',screenshot:'only-on-failure'},
 projects:['chromium','webkit'].map(browserName=>({name:browserName,use:{browserName}})),
 outputDir:`../output/recovery-a01/${mode}/artifacts`,
 reporter:[['line'],['json',{outputFile:`../output/recovery-a01/${mode}/results.json`}]],
});
