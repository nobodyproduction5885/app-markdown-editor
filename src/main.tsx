import {isTauri} from '@tauri-apps/api/core';
import {mountApp} from './bootstrap';
import {BrowserBridge} from './native/browser';
import './styles.css';

async function start(){
 const bridge=isTauri()?(await import('./native/tauri')).createTauriBridge():new BrowserBridge();
 mountApp(bridge);
}
start().catch(()=>{document.getElementById('root')!.textContent='Startup failed. No document was opened or changed.';});
