import * as React from 'react';
import {DocumentController} from './document/controller';
import type {Bridge,Decision,Snapshot} from './document/types';
import {MarkdownEditor} from './editor/MarkdownEditor';
import {MarkdownPreview} from './preview/MarkdownPreview';
import {Icon} from './components/Icon';
import {Dialog,DecisionDialog} from './components/Dialog';
import {Preferences} from './components/Preferences';
export function App({bridge}:{bridge:Bridge}){
 const [decision,setDecision]=React.useState<{data:Decision;resolve:(s:string)=>void}|null>(null);
 const [controller]=React.useState(()=>new DocumentController(bridge,data=>new Promise(resolve=>setDecision({data,resolve}))));
 const s=React.useSyncExternalStore(controller.subscribe,controller.getSnapshot);
 const [panel,setPanel]=React.useState<'settings'|'recovery'|'about'|null>(null);const [menu,setMenu]=React.useState(false);
 const d=s.document,dirty=controller.dirty;
 React.useEffect(()=>{
 let alive=true;const cleanup:(()=>void)[]=[];const launchQueue:string[]=[];let running=false;
 const drain=async()=>{if(running)return;running=true;try{while(alive&&launchQueue.length){if(controller.getSnapshot().busy){await new Promise(r=>setTimeout(r,100));continue;}await controller.launch(launchQueue.shift()!);}}finally{running=false;}};
 void controller.initialize().then(async()=>{
 if(!alive)return;
 if(bridge.subscribeLaunch){const off=await bridge.subscribeLaunch(id=>{if(launchQueue.length<4){launchQueue.push(id);void drain();}});if(alive)cleanup.push(off);else off();}
 if(bridge.subscribeClose){const off=await bridge.subscribeClose(controller.close);if(alive)cleanup.push(off);else off();}
 }).catch(()=>{
  if(alive)controller.reportError('Native startup controls could not be initialized. Save your work and restart the application.');
 });
 const warning=(e:Event)=>controller.reportError(String((e as CustomEvent).detail));window.addEventListener('markdown-native-warning',warning);
 const focus=()=>void controller.checkExternal();const hide=()=>{if(document.visibilityState==='hidden')void controller.flushRecovery();};
 const before=(e:BeforeUnloadEvent)=>{if(bridge.kind==='browser'&&controller.dirty){void controller.flushRecovery();e.preventDefault();e.returnValue='';}};
 window.addEventListener('focus',focus);window.addEventListener('beforeunload',before);document.addEventListener('visibilitychange',hide);
 return()=>{alive=false;cleanup.forEach(f=>f());window.removeEventListener('markdown-native-warning',warning);window.removeEventListener('focus',focus);window.removeEventListener('beforeunload',before);document.removeEventListener('visibilitychange',hide);controller.dispose();};
 },[controller,bridge]);
 React.useEffect(()=>{
 document.documentElement.dataset.theme=s.settings.theme;
 const name=d?.metadata.displayName||'Markdown Editor';document.title=(dirty?'● ':'')+name+' — Markdown Editor';void bridge.setTitle?.(document.title).catch(()=>{});
 },[s.settings.theme,d?.metadata.displayName,dirty]);
 // CSS colors and native titlebar use separate public interfaces. Follow System
 // must reset the native override; no native file or shell access is involved.
 React.useEffect(()=>{
  if(!bridge.setWindowTheme)return;
  void bridge.setWindowTheme(s.settings.theme).catch(()=>{
   controller.reportError('Windows titlebar appearance could not be updated. Document content and preferences remain unchanged.');
  });
 },[bridge,controller,s.settings.theme]);
 React.useEffect(()=>{
 const handler=(e:KeyboardEvent)=>{
 if(!(e.ctrlKey||e.metaKey)||e.altKey||decision||panel)return;
 const target=e.target as HTMLElement;if(target.closest('input,select,textarea')&&!target.closest('.cm-editor'))return;
 const key=e.key.toLowerCase();
 if(key==='s'){e.preventDefault();void controller.save(e.shiftKey);}
 else if(key==='o'){e.preventDefault();void controller.open();}
 else if(key==='n'){e.preventDefault();void controller.newDocument();}
 else if(key==='v'&&e.shiftKey){e.preventDefault();controller.toggleView();}
 };
 window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);
 },[controller,decision,panel]);
 const recover=async(snapshot:Snapshot)=>{setPanel(null);await controller.restore(snapshot);};
 return <main className="app-shell">
 <header className="toolbar"><div className="file-actions">
 <button aria-label="New" title="New · Ctrl+N" onClick={()=>void controller.newDocument()} disabled={s.busy}><Icon name="plus"/><span>New</span></button>
 <button aria-label="Open" title="Open · Ctrl+O" onClick={()=>void controller.open()} disabled={s.busy}><Icon name="open"/><span>Open</span></button>
 <button aria-label="Save" title="Save · Ctrl+S" className="save-button" onClick={()=>void controller.save()} disabled={!d||s.busy}><Icon name="save"/><span>Save</span></button>
 </div><div className="document-name" title={d?.metadata.path||d?.metadata.displayName||''}><Icon name="file"/><span>{d?.metadata.displayName||'Markdown Editor'}</span>{dirty&&<span className="dirty-dot" aria-label="Unsaved changes"/>}</div>
 <div className="view-switch" role="group" aria-label="Document view"><button aria-pressed={s.view==='preview'} onClick={()=>controller.setView('preview')} title="Preview · Ctrl+Shift+V"><Icon name="eye"/><span>Preview</span></button><button aria-pressed={s.view==='markdown'} onClick={()=>controller.setView('markdown')} title="Markdown · Ctrl+Shift+V"><Icon name="code"/><span>Markdown</span></button></div>
 <div className="more-wrap"><button className="icon-button" aria-label="More options" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Icon name="more"/></button>{menu&&<><button className="menu-scrim" aria-label="Close menu" onClick={()=>setMenu(false)}/><div className="menu"><button disabled={!d||s.busy} onClick={()=>{setMenu(false);void controller.save(true);}}>Save As… <kbd>Ctrl+Shift+S</kbd></button><button onClick={()=>{setMenu(false);setPanel('settings');}}>Preferences</button><button onClick={()=>{setMenu(false);void controller.refreshRecovery();setPanel('recovery');}}>Recovery copies</button><button onClick={()=>{setMenu(false);setPanel('about');}}>About & shortcuts</button></div></>}</div></header>
 {bridge.kind==='browser'&&<div className="edition-note">Browser companion <span>·</span> Local-only. Windows integration is in the desktop source candidate.</div>}
 {s.error&&<div className="message error" role="alert"><span>{s.error}</span><button aria-label="Dismiss error" onClick={controller.dismissError}>Dismiss</button></div>}
 {s.external!=='unchanged'&&<div className="message warning" role="alert"><span>{s.external==='missing'?'This file was removed outside the app.':'The file changed or cannot be checked. It will not be silently overwritten.'}</span><button disabled={s.busy} onClick={()=>void controller.reload()}>Reload</button><button disabled={s.busy} onClick={()=>void controller.save(true)}>Save As</button></div>}
 {!panel&&s.pendingRecovery.length>0&&<div className="message recovery-notice"><span>{s.pendingRecovery.length} local recovery {s.pendingRecovery.length===1?'copy is':'copies are'} available.</span><button onClick={()=>setPanel('recovery')}>Review</button></div>}
 <section className="document-workspace" aria-label="Document workspace">
 {d?<React.Fragment key={d.key}><MarkdownEditor value={d.text} onChange={controller.edit} settings={s.settings} visible={s.view==='markdown'} busy={s.busy} onLimit={controller.reportLimit}/><MarkdownPreview resourceKey={`${d.metadata.path}:${d.metadata.lastSavedSha256}`} text={d.text} handle={d.metadata.handle} bridge={bridge} onLink={url=>void controller.openLink(url)} fontSize={s.settings.previewFontSizePx} visible={s.view==='preview'}/></React.Fragment>:<div className="welcome"><div className="welcome-icon"><Icon name="file" size={42}/></div><h1>Just your words.</h1><p>Open a Markdown file. Read it in Preview.<br/>Switch to Markdown when it’s time to edit.</p><div className="welcome-actions"><button className="primary" onClick={()=>void controller.open()} disabled={s.busy}><Icon name="open"/>Open a file</button><button onClick={()=>void controller.newDocument()} disabled={s.busy}>New document</button></div><span className="welcome-foot">.md & .markdown <span>·</span> Private by default</span></div>}
 </section>
 <footer className="status-line"><span className="status-primary" role="status">{dirty?'Modified':d?'Unmodified':'No document'}{d?.metadata.readOnly?' · Read-only file':''} <span className="status-extra">· {s.status}</span></span><span title={s.recoveryStatus||''}>{s.recoveryStatus|| (d?'UTF-8'+(d.metadata.hadUtf8Bom?' BOM':'')+' · '+d.metadata.originalLineEnding.toUpperCase():'Offline · No account')}</span></footer>
 {decision&&<DecisionDialog decision={decision.data} resolve={id=>{const pending=decision;setDecision(null);pending.resolve(id);}}/>}
 {panel==='settings'&&<Preferences settings={s.settings} onSave={v=>controller.applySettings(v)} onClose={()=>setPanel(null)}/>}
 {panel==='recovery'&&<Dialog title="Local recovery copies" onCancel={()=>setPanel(null)} footer={<button autoFocus onClick={()=>setPanel(null)}>Done</button>}><p className="fineprint">Recover opens an unsaved draft. It never overwrites the original file.</p>{s.pendingRecovery.length===0?<p>No other recovery copies are stored.</p>:s.pendingRecovery.map(snapshot=><div className="recovery-row" key={snapshot.snapshotId}><div><strong>{snapshot.displayName}</strong><small>{new Date(snapshot.updatedAt).toLocaleString()}</small></div><button onClick={()=>void recover(snapshot)}>Recover</button><button onClick={()=>{setPanel(null);void controller.discardStored(snapshot.snapshotId);}}>Delete</button></div>)}</Dialog>}
 {panel==='about'&&<Dialog title="Markdown Editor" onCancel={()=>setPanel(null)} footer={<button autoFocus onClick={()=>setPanel(null)}>Done</button>}><p>A local Markdown reader and editor by Nobodyworld.</p><p className="fineprint">Version 0.1.0 · {bridge.kind==='desktop'?'Desktop source candidate — see qualification report.':'Offline browser companion. Uses React 18, CodeMirror 6 and Marked from verified local distributions. Not the Windows installer.'}</p><dl className="shortcuts"><dt>New / Open / Save</dt><dd>Ctrl+N / Ctrl+O / Ctrl+S</dd><dt>Save As</dt><dd>Ctrl+Shift+S</dd><dt>Swap views</dt><dd>Ctrl+Shift+V</dd><dt>Find in Markdown</dt><dd>Ctrl+F</dd><dt>Undo / Redo</dt><dd>Ctrl+Z / Ctrl+Y</dd></dl>{bridge.kind==='browser'&&<p className="fineprint">Some shortcuts are reserved by your browser. Use the toolbar when a shortcut opens browser UI. Same-file saving needs the browser’s file-handle API; otherwise a download is requested and the buffer stays unsaved. Local relative images require the desktop edition.</p>}</Dialog>}
 </main>;
}
