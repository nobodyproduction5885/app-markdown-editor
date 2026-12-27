import {newId} from '../app/id';
import {DEFAULT_SETTINGS} from '../app/settings';
import {formatError,isCancelled,MAX_DOCUMENT_BYTES} from './format';
import {externalUrl} from '../preview/policy';
import {AppError,type Bridge,type Decide,type DocumentState,type Opened,type Settings,type Snapshot,type State} from './types';
/** The document state machine is shared by desktop and browser, independent of React. */
export class DocumentController {
 private state:State={document:null,view:'preview',settings:{...DEFAULT_SETTINGS},busy:false,status:'Ready',error:null,external:'unchanged',recoveryStatus:null,pendingRecovery:[]};
 private subscribers=new Set<()=>void>();
 private generation=0;
 private idleTimer:ReturnType<typeof setTimeout>|null=null;
 private maximumTimer:ReturnType<typeof setTimeout>|null=null;
 private recoveryQueue:Promise<void>=Promise.resolve();
 private disposed=false;
 constructor(readonly bridge:Bridge,private decide:Decide){}
 getSnapshot=():State=>this.state;
 subscribe=(listener:()=>void):(()=>void)=>{this.subscribers.add(listener);return ()=>this.subscribers.delete(listener);};
 private update(patch:Partial<State>):void{this.state={...this.state,...patch};for(const f of this.subscribers)f();}
 get dirty():boolean{const d=this.state.document;return !!d&&(d.recovered||d.text!==d.baseline);}
 async initialize():Promise<void>{
 const result=await this.bridge.readSettings();this.update({settings:result.settings,view:result.settings.defaultView,error:result.warning||null});
 await this.refreshRecovery();
 }
 async refreshRecovery():Promise<void>{try{const snapshots=await this.bridge.listRecovery();this.update({pendingRecovery:snapshots.filter(s=>s.snapshotId!==this.state.document?.recoveryId)});}catch(e){this.update({recoveryStatus:formatError(e)});}}
 dismissError=()=>this.update({error:null});
 reportError=(error:string)=>{
  this.update({error});
  // A native exit may fail after the user has approved Discard, in which
  // case its old recovery copy was already retired. If the window remains
  // open with a dirty buffer, restore the automatic snapshot timer.
  if(this.dirty)this.scheduleRecovery();
 };
 reportLimit=()=>this.update({error:'FILE_TOO_LARGE: The document limit is 10 MiB. The last accepted buffer is retained.'});
 setView=(view:'preview'|'markdown')=>this.update({view});
 toggleView=()=>this.setView(this.state.view==='preview'?'markdown':'preview');
 edit=(text:string):void=>{
 const d=this.state.document;if(!d||this.state.busy||text===d.text)return;
 if(new TextEncoder().encode(text).length>MAX_DOCUMENT_BYTES){this.update({error:'FILE_TOO_LARGE: The document limit is 10 MiB. The last accepted buffer is retained.'});return;}
 this.update({document:{...d,text,revision:d.revision+1},status:'Editing',error:null});this.scheduleRecovery();
 if(!this.dirty){
 // Undo back to the saved baseline retires an obsolete snapshot, but never a newer edit.
 this.recoveryQueue=this.recoveryQueue.catch(()=>{}).then(async()=>{
 if(this.state.document?.key!==d.key||this.dirty)return;
 try{await this.bridge.discardRecovery(d.recoveryId);if(this.state.document?.key===d.key&&!this.dirty)this.update({recoveryStatus:null});}
 catch(e){this.update({recoveryStatus:'An obsolete recovery copy could not be removed. '+formatError(e)});}
 });
 }

 }
 private async task(action:()=>Promise<void>):Promise<void>{
 if(this.state.busy)return;this.update({busy:true,error:null});
 try{await action();}catch(e){if(!isCancelled(e))this.update({error:formatError(e),status:'Operation not completed'});}
 finally{this.update({busy:false});}
 }
 private async leaveDecision():Promise<'keep'|'discard'|'cancel'>{
 if(!this.dirty)return 'keep';
 const choice=await this.decide({title:'Save your changes?',message:`${this.state.document?.metadata.displayName||'This document'} has unsaved changes.`,choices:[{id:'cancel',label:'Cancel'},{id:'discard',label:'Discard changes',danger:true},{id:'save',label:'Save'}]});
 if(choice==='save')return await this.saveInternal(false)?'keep':'cancel';
 return choice==='discard'?'discard':'cancel';
 }
 private stopTimers(){if(this.idleTimer)clearTimeout(this.idleTimer);if(this.maximumTimer)clearTimeout(this.maximumTimer);this.idleTimer=this.maximumTimer=null;}
 private async discardSnapshot(id:string){await this.recoveryQueue;await this.bridge.discardRecovery(id);}
 private async install(opened:Opened,discard:boolean):Promise<void>{
 const old=this.state.document;
 // A failed recovery deletion is not permission to claim discard succeeded.
 if(discard&&old)await this.discardSnapshot(old.recoveryId);
 this.stopTimers();this.generation++;
 const key=this.generation;
 this.update({document:{metadata:opened.metadata,text:opened.text,baseline:opened.text,revision:0,savedRevision:0,key,recovered:false,recoveryId:opened.recoveryId||newId()},
 view:this.state.settings.defaultView,external:'unchanged',error:null,status:'Document opened',recoveryStatus:null});
 if(old){
 // The new document is already active. A failure to retire the previous native
 // handle must not make callers release the new handle in their failure path.
 try{await this.bridge.release(old.metadata.handle);}
 catch(e){this.update({error:'The previous document handle could not be released. Restart the app if this recurs. '+formatError(e)});}
 }
 }
 newDocument=():Promise<void>=>this.task(async()=>{
 const choice=await this.leaveDecision();if(choice==='cancel')return;
 const opened=await this.bridge.newDocument();try{await this.install(opened,choice==='discard');}catch(e){await this.bridge.release(opened.metadata.handle);throw e;}
 });
 open=():Promise<void>=>this.task(async()=>{
 // Read/validate a candidate without modifying the current document. Cancel never loses it.
 const opened=await this.bridge.open();let installed=false;
 try{const choice=await this.leaveDecision();if(choice==='cancel')return;await this.install(opened,choice==='discard');installed=true;}
 finally{if(!installed)await this.bridge.release(opened.metadata.handle);}
 });
 launch=(id:string):Promise<void>=>this.task(async()=>{
 if(!this.bridge.readLaunch)return;const opened=await this.bridge.readLaunch(id);let installed=false;
 try{const choice=await this.leaveDecision();if(choice==='cancel')return;await this.install(opened,choice==='discard');installed=true;}
 finally{if(!installed)await this.bridge.release(opened.metadata.handle);}
 });
 reload=():Promise<void>=>this.task(async()=>{
 const d=this.state.document;if(!d)return;
 const opened=await this.bridge.reload(d.metadata.handle);let installed=false;
 try{let discard=false;if(this.dirty){const choice=await this.decide({title:'Reload from disk?',message:'This replaces your unsaved buffer with the current file. Save As a different file first to keep both versions.',choices:[{id:'cancel',label:'Cancel'},{id:'discard',label:'Discard buffer and reload',danger:true}]});if(choice!=='discard')return;discard=true;}
 await this.install(opened,discard);installed=true;}
 finally{if(!installed)await this.bridge.release(opened.metadata.handle);}
 });
 save=(as=false):Promise<void>=>this.task(async()=>{await this.saveInternal(as);});
 private async saveInternal(as:boolean):Promise<boolean>{
 const d=this.state.document;if(!d)return true;
 if(!as&&!this.dirty&&d.metadata.path){
 // A clean editor buffer does not prove the file is unchanged on disk.
 // Never signal "no changes" after another application has replaced the file.
 const external=await this.bridge.checkExternal(d.metadata.handle);
 if(external!=='unchanged'){
  this.update({external,status:'No save performed',error:
   external==='changed'
    ?'EXTERNAL_CONFLICT: The file changed outside this app. Reload or Save As a different file.'
    :external==='missing'
    ?'FILE_MISSING: The original file was deleted. Use Save As to keep this document.'
    :'READ_FAILED: The original file cannot be verified. No save was performed.'});
  return false;
 }
 this.update({external:'unchanged',status:'No changes to save.'});return true;
 }
 let eol:'lf'|'crlf'|null=null;
 if(d.metadata.originalLineEnding==='mixed'){
 const choice=await this.decide({title:'Choose line endings',message:'This file mixes line endings. Saving edits requires an explicit normalization choice. The original stays untouched until Save succeeds.',choices:[{id:'cancel',label:'Cancel'},{id:'lf',label:'Use LF'},{id:'crlf',label:'Use CRLF'}]});
 if(choice!=='lf'&&choice!=='crlf')return false;eol=choice;
 }
 this.update({status:'Saving…'});
 const saved=await this.bridge.save(d.metadata.handle,d.text,d.revision,eol,as||d.recovered);
 if(!saved.committed){this.update({status:saved.message||'Save could not be verified.',error:'The document remains unsaved. Check your downloaded file before discarding this buffer.'});return false;}
 const current=this.state.document;
 if(!current||current.key!==d.key)throw new AppError('INTERNAL','Save completed for a document that is no longer active.');
 this.update({document:{...current,metadata:saved.metadata,baseline:d.text,savedRevision:d.revision,recovered:false},external:'unchanged',status:saved.message||'Saved to disk',error:null});
 this.stopTimers();
 try{await this.discardSnapshot(d.recoveryId);this.update({recoveryStatus:null});}catch(e){this.update({recoveryStatus:'The file was saved, but its old recovery copy could not be removed. '+formatError(e)});}
 if(this.dirty)this.scheduleRecovery();
 return !this.dirty;
 }
 close=async():Promise<boolean>=>{
 if(this.state.busy){
  this.update({error:'Finish or cancel the current operation before closing Markdown Editor.',status:'Close postponed'});
  return false;
 }
 let accepted=false;
 await this.task(async()=>{const choice=await this.leaveDecision();if(choice==='cancel')return;if(choice==='discard'&&this.state.document)await this.discardSnapshot(this.state.document.recoveryId);accepted=true;this.stopTimers();});
 return accepted;
 }
 checkExternal=async():Promise<void>=>{
 const d=this.state.document;if(!d||this.state.busy||!d.metadata.path)return;
 try{const result=await this.bridge.checkExternal(d.metadata.handle);if(this.state.document?.key===d.key)this.update({external:result});}
 catch{if(this.state.document?.key===d.key)this.update({external:'unreadable'});}
 }
 async applySettings(settings:Settings):Promise<boolean>{
 let committed=false;
 await this.task(async()=>{
 await this.bridge.writeSettings(settings);
 committed=true;
 this.update({settings,status:'Preferences saved'});
 if(!settings.recoveryEnabled){this.stopTimers();this.update({recoveryStatus:'Recovery is off. Existing drafts are retained until explicitly discarded.'});}
 else this.scheduleRecovery();
 });
 return committed;
 }
 openLink=async(value:string):Promise<void>=>{
 const url=externalUrl(value);if(!url){this.update({error:'This link is blocked. Only explicit HTTP, HTTPS and mail links are supported.'});return;}
 await this.task(async()=>{
 if(this.state.settings.confirmExternalLinks){const choice=await this.decide({title:'Open external link?',message:url,choices:[{id:'cancel',label:'Cancel'},{id:'open',label:'Open link'}]});if(choice!=='open')return;}
 await this.bridge.openUrl(url);
 });
 }
 private scheduleRecovery(){
 if(!this.dirty||!this.state.settings.recoveryEnabled){this.stopTimers();return;}
 if(this.idleTimer)clearTimeout(this.idleTimer);
 this.idleTimer=setTimeout(()=>{this.stopTimers();void this.flushRecovery();},2500);
 if(!this.maximumTimer)this.maximumTimer=setTimeout(()=>{this.stopTimers();void this.flushRecovery();},15000);
 }
 flushRecovery=async():Promise<void>=>{
 const d=this.state.document;if(!d||!this.dirty||!this.state.settings.recoveryEnabled)return;
 const snapshot:Snapshot={schemaVersion:1,snapshotId:d.recoveryId,displayName:d.metadata.displayName,originalPath:d.metadata.path,
 baselineSha256:d.metadata.lastSavedSha256,sourceText:d.text,revision:d.revision,updatedAt:new Date().toISOString(),hadUtf8Bom:d.metadata.hadUtf8Bom,originalLineEnding:d.metadata.originalLineEnding};
 this.recoveryQueue=this.recoveryQueue.catch(()=>{}).then(async()=>{
 if(this.disposed||this.state.document?.key!==d.key||!this.dirty||!this.state.settings.recoveryEnabled)return;
 try{await this.bridge.writeRecovery(snapshot);if(this.state.document?.key===d.key)this.update({recoveryStatus:'Recovery copy saved locally'});}
 catch(e){if(this.state.document?.key===d.key)this.update({recoveryStatus:formatError(e)});}
 });
 await this.recoveryQueue;
 }
 restore=(s:Snapshot):Promise<void>=>this.task(async()=>{
 const choice=await this.leaveDecision();if(choice==='cancel')return;
 const opened=await this.bridge.restoreDocument(s.snapshotId);let installed=false;
 try{
 await this.install(opened,choice==='discard');installed=true;
 const d=this.state.document!;
 this.update({document:{...d,baseline:'',recovered:true},pendingRecovery:this.state.pendingRecovery.filter(x=>x.snapshotId!==s.snapshotId),status:'Recovered draft — use Save As to keep it. Original file not changed.'});
 this.scheduleRecovery();
 }finally{if(!installed)await this.bridge.release(opened.metadata.handle);}
 });
 discardStored=(id:string):Promise<void>=>this.task(async()=>{
 const choice=await this.decide({title:'Delete recovery copy?',message:'This permanently deletes the selected recovery copy, not the original file.',choices:[{id:'cancel',label:'Cancel'},{id:'delete',label:'Delete recovery copy',danger:true}]});
 if(choice!=='delete')return;await this.discardSnapshot(id);await this.refreshRecovery();
 });
 dispose(){this.disposed=true;this.stopTimers();this.subscribers.clear();}
}
