// Real Windows Tauri/WebView2 acceptance, not browser-adapter simulations.
// Uses Playwright over a loopback-only WebView2 CDP endpoint, and native
// WM_SYSCOMMAND/SC_CLOSE via a separately identity-checked PowerShell helper.
// All files and recovery state live in a unique ignored reports/local fixture.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createWriteStream,writeFileSync} from 'node:fs';
import {mkdir,readFile,writeFile,readdir,stat} from 'node:fs/promises';
import {createServer as createNetServer} from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,expect} from '@playwright/test';
import {createServer as createViteServer} from 'vite';
import nativeCdpEndpoint from './native-cdp-endpoint.cjs';
import nativeWindowTarget from './native-webview-target.cjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const [outArg,pwsh]=process.argv.slice(2);
if(!outArg||!pwsh)throw Error('Usage: node accept-native-close.mjs <evidence-dir> <full-path-pwsh.exe>');
const output=path.resolve(outArg);
const safeRoot=path.join(root,'reports','local');
if(!output.toLowerCase().startsWith((safeRoot+path.sep).toLowerCase()))
 throw Error('Evidence output must be inside repository reports/local.');
if(process.env.NW_MARKDOWN_SOURCE_HEAD?.length!==40)
 throw Error('Source HEAD identity was not supplied by the verified launcher.');
const exe=path.join(root,'src-tauri','target','debug','app-markdown-editor.exe');
const {browserCdpSocket}=nativeCdpEndpoint;
const {nativeMarkdownTarget,safeTargetDescription}=nativeWindowTarget;
const helper=path.join(root,'scripts','Send-NativeClose.ps1');
const cdpHelper=path.join(root,'scripts','Collect-NativeCdpDiagnostics.ps1');
const reportPath=path.join(output,'report.json');
const cases=[];
const children=new Set();
// Preserve a usable FAIL receipt when a Node event (for example, a watcher
// error) is fatal. This only observes the exception; Node still terminates.
process.on('uncaughtExceptionMonitor',error=>{
 try{
  writeFileSync(reportPath,JSON.stringify({
   schemaVersion:1,status:'FAIL',phase:'UNCAUGHT_EXCEPTION',
   sourceHead:process.env.NW_MARKDOWN_SOURCE_HEAD||null,
   error:String(error?.stack||error).slice(0,8000),
   completedAt:new Date().toISOString(),scenarios:cases
  },null,2)+'\n');
 }catch{}
 // Never terminate an unrelated app: only children spawned by this runner.
 for(const child of children){
  if(child.exitCode===null&&child.signalCode===null){
   try{child.kill();}catch{}
  }
 }
});
let interrupted=false;
// Ctrl+C must never orphan the native test app. Signal cleanup targets only
// the processes spawned and tracked by this acceptance runner.
for(const signal of ['SIGINT','SIGTERM']){
 process.on(signal,()=>{
  interrupted=true;
  console.error('NATIVE_ACCEPTANCE_INTERRUPTED '+signal);
  for(const child of children)if(child.exitCode===null&&child.signalCode===null)child.kill();
 });
}
let vite;
let active=null;
// A fresh isolated WebView2 profile may initialize slowly on Windows.
// Timeout is bounded; readiness is established from /json/version, not guesses.
const START_MS=150000;
const WAIT_MS=25000;
const sleep=ms=>delay(ms);
function brief(error){return String(error?.stack||error).slice(0,6000);}
async function freePort(){
 const server=createNetServer();
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const port=server.address().port;
 await new Promise(resolve=>server.close(resolve));
 return port;
}
async function exitResult(child,ms=WAIT_MS){
 const until=Date.now()+ms;
 while(Date.now()<until){
  if(child.exitCode!==null||child.signalCode!==null)
   return {code:child.exitCode,signal:child.signalCode};
  await sleep(100);
 }
 throw Error('Native app did not exit within '+ms+'ms');
}
function stillRunning(child){
 return child.exitCode===null&&child.signalCode===null&&!child.killed;
}
async function sendClose(child){
 if(!stillRunning(child))throw Error('Cannot send native X close to exited app.');
 const result=await new Promise((resolve,reject)=>{
  const proc=spawn(pwsh,['-NoLogo','-NoProfile','-NonInteractive','-File',helper,
   '-ProcessId',String(child.pid),'-ExpectedExecutable',exe],
   {cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let out='',err='';
  proc.stdout.on('data',d=>out+=String(d));
  proc.stderr.on('data',d=>err+=String(d));
  proc.once('error',reject);
  proc.once('exit',code=>code===0?resolve(out):reject(Error('Native close helper failed: '+err+' '+out)));
 });
 assert.match(result,/NATIVE_CLOSE_REQUEST_SENT/);
}

// Verify the actual WebView2 DevTools HTTP endpoint, not merely a successful
// application spawn. No policy mutations, arbitrary hosts or port scans.
async function endpointState(port){
 const url='http://127.0.0.1:'+port+'/json/version';
 try{
  const response=await fetch(url,{signal:AbortSignal.timeout(2200)});
  let info;
  try{info=await response.json();}
  catch{return {kind:'INVALID_VERSION_JSON',statusCode:response.status};}
  const socket=response.ok?browserCdpSocket(info,port):null;
  const hasWebSocket=typeof info?.webSocketDebuggerUrl==='string';
  return {
   kind:!response.ok?'HTTP_ERROR':socket?'READY':hasWebSocket?'UNSAFE_BROWSER_WEBSOCKET':'BROWSER_WEBSOCKET_MISSING',
   statusCode:response.status,
   browserVersion:typeof info?.Browser==='string'?info.Browser.slice(0,100):null,
   hasWebSocket,
   // Only the locally validated browser-scoped WS may be used to attach.
   connectUrl:socket
  };
 }catch(error){
  const code=error?.cause?.code||null;
  return {kind:code==='ECONNREFUSED'?'CONNECTION_REFUSED':code==='ETIMEDOUT'?'TIMEOUT':'NO_HTTP_RESPONSE',
   errorCode:code,description:String(error?.message||error).slice(0,250)};
 }
}
async function captureCdpDiagnostics(session,reason){
 const diagnosticPath=path.join(session.folder,'cdp-diagnostics.json');
 const current=await endpointState(session.port);
 const {connectUrl:_ignored,...safeEndpoint}=current;
 const snapshot={reason,port:session.port,endpoint:safeEndpoint,
  appRunning:stillRunning(session.child),appExitCode:session.child.exitCode,
  sourceHead:process.env.NW_MARKDOWN_SOURCE_HEAD||null,
  elapsedMs:Date.now()-session.startedAt,
  attempts:{httpProbes:session.httpProbes,cdpConnections:session.connectAttempts},
  lastProbe:session.lastProbe,browserConnected:session.browser?.isConnected()||false,
  pageTargets:session.lastTargets||[],lastAppState:session.lastAppState||null};
 if(stillRunning(session.child)){
  try{
   const collected=await new Promise((resolve,reject)=>{
    const proc=spawn(pwsh,['-NoLogo','-NoProfile','-NonInteractive','-File',
     cdpHelper,'-ProcessId',String(session.child.pid),'-ExpectedExecutable',exe,
     '-Port',String(session.port),'-OutputPath',diagnosticPath],
     {cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],
      signal:AbortSignal.timeout(15000)});
    let stdout='',stderr='';
    proc.stdout.on('data',chunk=>stdout+=String(chunk).slice(0,500));
    proc.stderr.on('data',chunk=>stderr+=String(chunk).slice(0,1500));
    proc.once('error',reject);
    proc.once('exit',code=>code===0?resolve(stdout):reject(Error('Diagnostic helper exited '+code+': '+stderr)));
   });
   snapshot.nativeProcessDiagnostic=diagnosticPath;
   snapshot.nativeProcessCollector=String(collected).trim().slice(0,250);
  }catch(error){snapshot.nativeDiagnosticError=String(error?.message||error).slice(0,750);}
 }
 // A separate receipt survives regardless of whether the PowerShell
 // process/permission inspection was available.
 await writeFile(path.join(session.folder,'cdp-connection.json'),
  JSON.stringify(snapshot,null,2)+'\n');
 return snapshot;
}

async function start(name,file){
 const folder=path.join(output,name);
 const storage=path.join(folder,'isolated-storage');
 await mkdir(storage,{recursive:true});
 const port=await freePort();
 // The debug-only Rust override keeps all app settings and recovery away
 // from the owner's normal roaming AppData. Release builds ignore it.
 const env={...process.env,
  NW_MARKDOWN_NATIVE_E2E_STORAGE:storage,
  // WebView2 has its own Chromium user-data directory, distinct from Rust's
  // app recovery/settings root. Isolate both, as Playwright recommends.
  WEBVIEW2_USER_DATA_FOLDER:path.join(folder,'webview2-profile'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
   '--remote-debugging-address=127.0.0.1 --remote-debugging-port='+port};
 const child=spawn(exe,file?[file]:[],{cwd:root,env,windowsHide:false,stdio:['ignore','pipe','pipe']});
 children.add(child);
 const log=createWriteStream(path.join(folder,'native-process.log'),{flags:'wx'});
 child.stdout.pipe(log,{end:false});child.stderr.pipe(log,{end:false});
 child.once('exit',()=>{children.delete(child);});
 // The close event occurs after stdout/stderr are drained; ending the shared
 // log on the earlier exit event can truncate evidence or write after end.
 child.once('close',()=>{log.end();});
 const session={name,folder,storage,child,port,browser:null,page:null,
  startedAt:Date.now(),httpProbes:0,connectAttempts:0,lastProbe:null,
  lastTargets:[],lastAppState:null};
 active=session;
 const deadline=session.startedAt+START_MS;
 let lastError='';
 while(Date.now()<deadline){
  if(interrupted)throw Error('Native acceptance interrupted by owner signal.');
  if(!stillRunning(child))throw Error('Native process exited before CDP; code='+child.exitCode+'; '+lastError);
  try{
   if(!session.browser||!session.browser.isConnected()){
    const probe=await endpointState(port);
    const {connectUrl,...publicProbe}=probe;
    session.httpProbes++;
    session.lastProbe=publicProbe;
    if(connectUrl){
     session.connectAttempts++;
     session.browser=await chromium.connectOverCDP(connectUrl,{timeout:8000});
    }
   }
   if(session.browser?.isConnected()){
    const pages=session.browser.contexts().flatMap(ctx=>ctx.pages());
    session.lastTargets=pages.map(page=>safeTargetDescription(page.url()));
    // Tauri may use bundled http://tauri.localhost/ when run by Cargo
    // directly instead of the Tauri CLI. Rust authorize() permits both.
    // Do not accept arbitrary CDP pages or remote/debugging origins.
    const page=pages.find(candidate=>nativeMarkdownTarget(candidate.url()));
    if(page){
     const target=nativeMarkdownTarget(page.url());
     session.page=page;
     // Verify the actual React product, not just a trusted origin or an
     // empty/error WebView2 target. Browser companion mode is not native.
     const state=await page.evaluate(()=>{
      const shell=document.querySelector('main.app-shell');
      const documentName=shell?.querySelector('.document-name > span:first-of-type')?.textContent?.trim()||'';
      const dirty=!!shell?.querySelector('.document-name .dirty-dot');
      // App.tsx sets a document-aware title, including the untitled
      // welcome case "Markdown Editor — Markdown Editor". Checking
      // exactly "Markdown Editor" rejected a legitimate native window.
      const expectedTitle=(dirty?'● ':'')+documentName+' — Markdown Editor';
      return {documentReady:document.readyState,
       titleMatches:!!documentName&&document.title===expectedTitle,
       hasAppShell:!!shell,
       hasDocumentName:!!documentName,
       hasToolbar:!!shell?.querySelector('header.toolbar'),
       hasWorkspace:!!shell?.querySelector('section.document-workspace[aria-label="Document workspace"]'),
       hasViewSwitch:!!shell?.querySelector('.view-switch[aria-label="Document view"]'),
       hasStatus:!!shell?.querySelector('footer.status-line .status-primary'),
       hasNewCommand:!!shell?.querySelector('button[aria-label="New"]'),
       browserCompanion:!!document.querySelector('.edition-note')};
     });
     session.lastAppState={...state,origin:target.origin};
     const visible=state.hasAppShell&&await page.locator('.app-shell').isVisible();
     if(state.titleMatches&&visible&&state.hasToolbar&&state.hasWorkspace&&
        state.hasViewSwitch&&state.hasStatus&&state.hasNewCommand&&!state.browserCompanion){
      // Preserve one receipt per isolated process; no personal URL recorded.
      await writeFile(path.join(folder,'cdp-connection.json'),
       JSON.stringify({status:'CONNECTED',port,elapsedMs:Date.now()-session.startedAt,
        attempts:{httpProbes:session.httpProbes,cdpConnections:session.connectAttempts},
        endpoint:session.lastProbe,appOrigin:target.origin,
        appState:session.lastAppState,pageTargets:session.lastTargets,
        sourceHead:process.env.NW_MARKDOWN_SOURCE_HEAD||null},
       null,2)+'\n');
      return session;
     }
     lastError='CDP connected to trusted '+target.origin+
      ' but Markdown Editor native UI is not ready';
    }else{
     lastError='CDP connected; no authorized Markdown Editor origin ('+
      pages.length+' targets; see sanitized pageTargets)';
    }
   }else if(session.lastProbe){
    lastError='CDP endpoint status: '+session.lastProbe.kind;
   }
  }catch(e){lastError=String(e?.message||e).slice(0,450);}
  await sleep(400);
 }
 const diagnostics=await captureCdpDiagnostics(session,lastError);
 throw Error('Native WebView2 CDP not ready within '+START_MS+'ms: '+diagnostics.endpoint.kind+
  '; localhost:'+port+'; see '+path.join(folder,'cdp-connection.json')+
  ' and native-process.log; last attempt: '+lastError);
}
async function finish(session){
 if(!session)return;
 try{if(session.browser?.isConnected())await session.browser.close();}catch{}
 if(stillRunning(session.child)){
  // Failure cleanup terminates only the exact process this runner started.
  // Successful close tests instead require a real native X exit, above.
  session.child.kill();
  try{await exitResult(session.child,5000);}catch{}
 }
 active=null;
}
async function scenario(name,fn){
 if(interrupted)throw Error('Native acceptance interrupted before scenario.');
 let session;
 const began=new Date().toISOString();
 try{
  session=await start(name);
  await fn(session);
  cases.push({name,status:'PASS',began,nativeExitCode:session.child.exitCode});
  console.log('PASS '+name);
 }catch(e){
  const message=brief(e);
  cases.push({name,status:'FAIL',began,error:message});
  console.error('FAIL '+name+' '+message);
  if(session?.page){
   try{await session.page.screenshot({path:path.join(session.folder,'failure.png'),timeout:4000});}catch{}
  }
  throw e;
 }finally{await finish(session||active);}
}
async function welcome(page){
 await expect(page.getByRole('button',{name:'New document',exact:true})).toBeVisible({timeout:15000});
}
async function newDirty(page,content){
 await welcome(page);
 await page.getByRole('button',{name:'New document',exact:true}).click();
 await page.getByRole('button',{name:'Markdown',exact:true}).click();
 await page.locator('.cm-content').fill(content);
 await expect(page.locator('.status-primary')).toContainText('Modified');
}
async function expectDialog(page){
 const dialog=page.getByRole('dialog',{name:'Save your changes?'});
 await expect(dialog).toBeVisible({timeout:15000});
 await expect(page.getByRole('dialog')).toHaveCount(1);
 for(const choice of ['Save','Discard changes','Cancel'])
  await expect(dialog.getByRole('button',{name:choice,exact:true})).toBeVisible();
 return dialog;
}
async function closed(session){
 const exit=await exitResult(session.child);
 if(exit.code!==0)
  throw Error('Native executable exited abnormally: '+JSON.stringify(exit));
}
async function storedDrafts(session){
 const recovery=path.join(session.storage,'recovery');
 try{return (await readdir(recovery)).filter(n=>n.endsWith('.json'));}
 catch(e){if(e.code==='ENOENT')return [];throw e;}
}
async function startupFile(session,filename){
 await expect(session.page.locator('.document-name')).toContainText(filename,{timeout:20000});
 await session.page.getByRole('button',{name:'Markdown',exact:true}).click();
 await expect(session.page.locator('.cm-content')).toBeVisible();
}

let passed=false;
let failure=null;
try{
 await mkdir(output,{recursive:true});
 // A hard exit must leave INCOMPLETE rather than a missing or false PASS report.
 await writeFile(reportPath,JSON.stringify({
  schemaVersion:1,status:'INCOMPLETE',phase:'STARTUP',
  sourceHead:process.env.NW_MARKDOWN_SOURCE_HEAD||null,
  startedAt:new Date().toISOString(),scenarios:[]
 },null,2)+'\n',{flag:'wx'});
 vite=await createViteServer({configFile:path.join(root,'vite.config.ts'),
  server:{host:'127.0.0.1',port:1420,strictPort:true}});
 await vite.listen();

 await scenario('01-clean-native-x',async s=>{
  await welcome(s.page);
  await sendClose(s.child);
  await closed(s);
 });

 await scenario('02-dirty-cancel-discard',async s=>{
  const draft='## Native close safety\n\nUnsaved fixture Δ';
  await newDirty(s.page,draft);
  // Require actual persisted recovery before testing its retention on Cancel.
  await expect.poll(async()=>{
   const names=await storedDrafts(s);
   if(names.length!==1)return null;
   const snapshot=JSON.parse(await readFile(path.join(s.storage,'recovery',names[0]),'utf8'));
   return snapshot.sourceText;
  },{timeout:20000}).toBe(draft);
  await sendClose(s.child);
  const first=await expectDialog(s.page);
  await sendClose(s.child);
  await expect(s.page.getByRole('dialog')).toHaveCount(1);
  await first.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(first).toBeHidden();
  assert.ok(stillRunning(s.child),'Cancel closed the native process.');
  await expect(s.page.locator('.cm-content')).toContainText('Unsaved fixture Δ');
  await expect(s.page.locator('.status-primary')).toContainText('Modified');
  assert.equal((await storedDrafts(s)).length,1,'Cancel lost the recovery snapshot.');
  await sendClose(s.child);
  const second=await expectDialog(s.page);
  await second.getByRole('button',{name:'Discard changes',exact:true}).click();
  await closed(s);
  assert.deepEqual(await storedDrafts(s),[],'Discard left a recovery record.');
 });

 // These two fixtures are created only inside the ignored report directory.
 // For file-open tests, a startup argv passes the isolated absolute path
 // through the real Tauri queued-launch authorization flow.
 async function withStartupFile(name,initial,fn){
  const folder=path.join(output,name);
  await mkdir(folder,{recursive:true});
  const filename=path.join(folder,'native-fixture.md');
  await writeFile(filename,initial);
  let session;
  const began=new Date().toISOString();
  try{
   session=await start(name,filename);
   await startupFile(session,'native-fixture.md');
   await fn(session,filename);
   cases.push({name,status:'PASS',began,nativeExitCode:session.child.exitCode});
   console.log('PASS '+name);
  }catch(e){
   cases.push({name,status:'FAIL',began,error:brief(e)});
   console.error('FAIL '+name+' '+brief(e));
   if(session?.page){
    try{await session.page.screenshot({path:path.join(folder,'failure.png'),timeout:4000});}catch{}
   }
   throw e;
  }finally{await finish(session||active);}
 }

 const bom=Buffer.from([0xef,0xbb,0xbf]);
 await withStartupFile('03-dirty-save-existing',
  Buffer.concat([bom,Buffer.from('Original\r\n')]),async(s,file)=>{
   const updated='Saved by native close\nSecond line';
   await s.page.locator('.cm-content').fill(updated);
   await expect(s.page.locator('.status-primary')).toContainText('Modified');
   await sendClose(s.child);
   const dialog=await expectDialog(s.page);
   await dialog.getByRole('button',{name:'Save',exact:true}).click();
   await closed(s);
   const bytes=await readFile(file);
   assert.deepEqual(bytes,Buffer.concat([bom,Buffer.from('Saved by native close\r\nSecond line')]),
    'Native Save on X did not preserve BOM, CRLF and expected bytes.');
   assert.deepEqual(await storedDrafts(s),[]);
  });

 await withStartupFile('04-conflict-save-blocked',Buffer.from('Original\n'),async(s,file)=>{
  await s.page.locator('.cm-content').fill('Unsaved local contents');
  await expect(s.page.locator('.status-primary')).toContainText('Modified');
  await writeFile(file,Buffer.from('EXTERNAL change\n'));
  await sendClose(s.child);
  const dialog=await expectDialog(s.page);
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect(dialog).toBeHidden();
  assert.ok(stillRunning(s.child),'External conflict caused unwanted process exit.');
  await expect(s.page.locator('.status-primary')).toContainText('Modified');
  await expect(s.page.locator('.cm-content')).toContainText('Unsaved local contents');
  assert.deepEqual(await readFile(file),Buffer.from('EXTERNAL change\n'),
   'Native close Save overwrote externally modified fixture.');
  await sendClose(s.child);
  const discard=await expectDialog(s.page);
  await discard.getByRole('button',{name:'Discard changes',exact:true}).click();
  await closed(s);
 });

 // Clean native close must not rewrite even an already-open Markdown file.
 await withStartupFile('05-clean-existing-no-write',
  Buffer.concat([bom,Buffer.from('Clean file\r\n')]),async(s,file)=>{
   const original=await readFile(file);
   const before=await stat(file);
   await sendClose(s.child);
   await closed(s);
   assert.deepEqual(await readFile(file),original,'Clean X rewrote the file.');
   const after=await stat(file);
   assert.equal(after.mtimeMs,before.mtimeMs,'Clean X changed file mtime.');
   assert.deepEqual(await storedDrafts(s),[]);
  });

 passed=true;
} catch(e){
 failure=brief(e);
 console.error('NATIVE_ACCEPTANCE_FAILED '+failure);
} finally{
 await finish(active);
 for(const child of children){if(stillRunning(child))child.kill();}
 if(vite){try{await vite.close();}catch{}}
 await writeFile(reportPath,JSON.stringify({
  schemaVersion:1,scope:'Windows WebView2 native X, isolated data, real on-disk files',
  status:passed?'PASS':'FAIL',sourceHead:process.env.NW_MARKDOWN_SOURCE_HEAD||null,
  startedFrom:root,completedAt:new Date().toISOString(),scenarios:cases,
  failure,
  note:'Native OS SC_CLOSE requests; no owner documents, live AppData or shell execution through Markdown'
 },null,2)+'\n');
 console.log('EVIDENCE='+reportPath);
}
if(!passed)process.exitCode=1;
