import { defineConfig } from '@playwright/test';
import existing from './playwright.config.mjs';
import path from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve('../output/auditoria-2026-11-27/browsers');
const suffix=process.env.VISUAL_RUN_SUFFIX||'';
export default defineConfig({...existing,testMatch:process.env.VISUAL_REGRESSION ? /[/\\](reviews|geolocation)\.spec\.ts$/ : /visual-fixes\.spec\.ts$/,timeout:120000,
 use:{baseURL:existing.use.baseURL,browserName:'chromium',headless:true,serviceWorkers:'block',screenshot:'only-on-failure'},
 outputDir:`../output/visual-fixes/artifacts${suffix}`,reporter:[['line'],['json',{outputFile:`../output/visual-fixes/results${suffix}.json`}]],
});
