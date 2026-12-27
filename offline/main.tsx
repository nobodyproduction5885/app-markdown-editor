import {mountApp} from '../src/bootstrap';
import {BrowserBridge} from '../src/native/browser';

// This is a separate browser-only entrypoint for the independently built
// companion. Never load or emulate private Tauri globals in offline delivery.
try{mountApp(new BrowserBridge());}
catch{document.getElementById('root')!.textContent='Startup failed. No document was opened or changed.';}
