import { defineConfig } from '@playwright/test';
import existing from './playwright.config.mjs';
import path from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve('../output/auditoria-2026-11-27/browsers');
const suffix=process.env.NAMES_RUN_SUFFIX||'';
export default defineConfig({...existing,testMatch:process.env.NAMES_REGRESSION ? /[/\\](sidebar-layout|password-change)\.spec\.ts$/ : /accessible-names\.spec\.ts$/,timeout:90000,
 ...(process.env.NAMES_REGRESSION ? {grep:/sidebar links and account menu|accede desde su panel/} : {}),
 use:{baseURL:existing.use.baseURL,headless:true,serviceWorkers:'block',screenshot:'only-on-failure'},
 projects:['chromium','webkit'].map(browserName=>({name:browserName,use:{browserName}})),
 outputDir:`../output/accessible-names/artifacts${suffix}`,reporter:[['line'],['json',{outputFile:`../output/accessible-names/results${suffix}.json`}]],
});
