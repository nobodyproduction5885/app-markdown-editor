import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath,URL} from 'node:url';
import shouldIgnoreViteWatchPath from './scripts/vite-watch-policy.cjs';
export default defineConfig({
 plugins:[react()],
 resolve:{alias:{'@app/markdown-engine':fileURLToPath(new URL('./src/preview/production-renderer.tsx',import.meta.url))}},
 server:{
  host:'127.0.0.1',port:1420,strictPort:true,
  // Keep source HMR; exclude locked Cargo and local WebView2 test outputs.
  watch:{ignored:shouldIgnoreViteWatchPath},
 },
 preview:{host:'127.0.0.1',port:4174,strictPort:true},
 build:{target:'es2022',sourcemap:false},
});
