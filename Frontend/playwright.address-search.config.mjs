import {defineConfig} from '@playwright/test';import existing from './playwright.config.mjs';import path from 'node:path';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve('../output/auditoria-2026-11-27/browsers');
const suffix=process.env.ADDRESS_RUN_SUFFIX||'';
export default defineConfig({...existing,testMatch:/[/\\](address-search|geolocation)\.spec\.ts$/,timeout:45000,
 use:{baseURL:existing.use.baseURL,browserName:'chromium',headless:true,serviceWorkers:'block',screenshot:'only-on-failure'},
 outputDir:`../output/address-search/artifacts${suffix}`,reporter:[['line'],['json',{outputFile:`../output/address-search/results${suffix}.json`}]],
});
