import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'tests/browser',fullyParallel:false,workers:1,retries:0,timeout:20000,
 reporter:[['list'],['json',{outputFile:'.artifacts/browser/results.json'}]],
 outputDir:'.artifacts/browser/output',use:{baseURL:'http://127.0.0.1:4174',browserName:'chromium',channel:'msedge',trace:'retain-on-failure'},
 webServer:{command:'pnpm exec vite preview --host 127.0.0.1 --port 4174 --strictPort',url:'http://127.0.0.1:4174',reuseExistingServer:false,timeout:20000},
});
