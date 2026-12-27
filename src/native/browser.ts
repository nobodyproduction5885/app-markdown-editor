import {newId} from '../app/id';
import {AppError, type Asset, type Bridge, type Metadata, type Opened, type Saved, type Settings, type Snapshot, type ExternalState} from '../document/types';
import {decode, encode, MAX_DOCUMENT_BYTES, sha256, validExtension} from '../document/format';
import {validateSettings} from '../app/settings';
import {externalUrl} from '../preview/policy';
interface Writable { write(data: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> }
interface FileHandle { name: string; getFile(): Promise<File>; createWritable(options?: {keepExistingData?: boolean;mode?:string}): Promise<Writable>; isSameEntry(other: FileHandle): Promise<boolean> }
type PickerWindow=Window & {
 showOpenFilePicker?: (o: unknown)=>Promise<FileHandle[]>;
 showSaveFilePicker?: (o: unknown)=>Promise<FileHandle>;
};
interface Entry { metadata: Metadata; handle: FileHandle | null; file: File | null; baseline: string }
const types=[{description:'Markdown documents',accept:{'text/markdown':['.md','.markdown']}}];
const SETTINGS_KEY='nobodyworld.markdown-editor.settings.v1';
const DB_NAME='nobodyworld.markdown-editor.recovery.v1';
async function boundedFile(file: File): Promise<Uint8Array> {
 if(file.size>MAX_DOCUMENT_BYTES)throw new AppError('FILE_TOO_LARGE','The file exceeds 10 MiB.');
 const reader=file.stream().getReader();const chunks:Uint8Array[]=[];let size=0;
 try {for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;
 if(size>MAX_DOCUMENT_BYTES){await reader.cancel();throw new AppError('FILE_TOO_LARGE','The file grew beyond 10 MiB while being read.');}chunks.push(r.value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}return bytes;
}
function fallbackPick():Promise<File>{
 return new Promise((resolve,reject)=>{
 const input=document.createElement('input');input.type='file';input.accept='.md,.markdown';input.hidden=true;
 let done=false;const finish=(file?:File)=>{if(done)return;done=true;input.remove();if(file)resolve(file);else reject(new AppError('CANCELLED','Open cancelled.'));};
 input.addEventListener('change',()=>finish(input.files?.[0]),{once:true});
 input.addEventListener('cancel',()=>finish(),{once:true});document.body.append(input);input.click();
 });
}
function openDb():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{const r=indexedDB.open(DB_NAME,1);
 r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('drafts'))r.result.createObjectStore('drafts',{keyPath:'snapshotId'});};
 r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(new AppError('RECOVERY_FAILED','Browser recovery storage is unavailable. Save your document to a file.'));
 r.onblocked=()=>reject(new AppError('RECOVERY_FAILED','Another window is blocking recovery storage.'));
 });
}
function validSnapshot(s:unknown):s is Snapshot{
 if(!s||typeof s!=='object')return false;const v=s as Snapshot;
 return v.schemaVersion===1&&typeof v.snapshotId==='string'&&/^[a-zA-Z0-9-]{1,64}$/.test(v.snapshotId)
 &&typeof v.sourceText==='string'&&new TextEncoder().encode(v.sourceText).length<=MAX_DOCUMENT_BYTES
 &&typeof v.displayName==='string'&&v.displayName.length<=512&&typeof v.updatedAt==='string'
 &&['none','lf','crlf','mixed'].includes(v.originalLineEnding)&&typeof v.hadUtf8Bom==='boolean'
 &&Number.isSafeInteger(v.revision)&&v.revision>=0;
}
async function transaction<T>(mode:IDBTransactionMode, action:(store:IDBObjectStore, resolve:(value:T)=>void,reject:(e:unknown)=>void)=>void):Promise<T>{
 const db=await openDb();
 return new Promise<T>((resolve,reject)=>{const tx=db.transaction('drafts',mode);let result:T;
 const fail=(e:unknown)=>{try{tx.abort();}catch{}db.close();reject(e);};
 tx.oncomplete=()=>{db.close();resolve(result);};tx.onerror=()=>{db.close();reject(new AppError('RECOVERY_FAILED','Recovery storage could not be updated.'));};
 tx.onabort=()=>{db.close();reject(new AppError('RECOVERY_FAILED','Recovery transaction was not committed.'));};
 action(tx.objectStore('drafts'),value=>{result=value;},fail);
 });
}
export class BrowserBridge implements Bridge {
 readonly kind='browser' as const;
 private entries=new Map<string,Entry>();
 private get(id:string):Entry {const e=this.entries.get(id);if(!e)throw new AppError('FILE_MISSING','This document handle is no longer active.');return e;}
 async newDocument():Promise<Opened>{
 const metadata:Metadata={handle:newId(),displayName:'Untitled',path:null,readOnly:false,hadUtf8Bom:false,
 originalLineEnding:'none',hadFinalNewline:false,originalByteLength:0,lastSavedSha256:null,lastSavedMtimeMs:null};
 this.entries.set(metadata.handle,{metadata,handle:null,file:null,baseline:''});return {metadata,text:''};
 }
 private async fromFile(file:File,handle:FileHandle|null):Promise<Opened>{
 if(!validExtension(file.name))throw new AppError('INVALID_EXTENSION','Choose a .md or .markdown file.');
 const bytes=await boundedFile(file);const d=decode(bytes);
 const metadata:Metadata={handle:newId(),displayName:file.name,path:handle?file.name:null,readOnly:false,
 hadUtf8Bom:d.bom,originalLineEnding:d.eol,hadFinalNewline:d.finalNewline,originalByteLength:bytes.length,
 lastSavedSha256:await sha256(bytes),lastSavedMtimeMs:file.lastModified};
 this.entries.set(metadata.handle,{metadata,handle,file,baseline:d.text});return {metadata,text:d.text};
 }
 async open():Promise<Opened>{const picker=(window as PickerWindow).showOpenFilePicker;
 if(picker){const [handle]=await picker.call(window,{multiple:false,types,excludeAcceptAllOption:true});if(!handle)throw new AppError('CANCELLED','Open cancelled.');return this.fromFile(await handle.getFile(),handle);}
 return this.fromFile(await fallbackPick(),null);}
 async reload(id:string):Promise<Opened>{const e=this.get(id);if(!e.handle)throw new AppError('READ_FAILED','Reopen the file with Open to read its current contents.');return this.fromFile(await e.handle.getFile(),e.handle);}
 async release(id:string):Promise<void>{this.entries.delete(id);}
 async checkExternal(id:string):Promise<ExternalState>{const e=this.get(id);if(!e.handle)return 'unchanged';try{
 const bytes=await boundedFile(await e.handle.getFile());return await sha256(bytes)===e.metadata.lastSavedSha256?'unchanged':'changed';
 }catch(err){return err&&typeof err==='object'&&'name' in err&&err.name==='NotFoundError'?'missing':'unreadable';}}
 async save(id:string,text:string,_revision:number,eol:'lf'|'crlf'|null,as:boolean):Promise<Saved>{
 const e=this.get(id);
 if(!as && e.handle && text===e.baseline){
 // Avoid touching an unchanged file, but never misreport a stale disk copy as saved.
 const current=await boundedFile(await e.handle.getFile());
 if(await sha256(current)!==e.metadata.lastSavedSha256)
  throw new AppError('EXTERNAL_CONFLICT','The file changed outside this app. Reload or Save As another file.');
 return {metadata:e.metadata,committed:true,message:'No changes to save.'};
 }
 const bytes=encode(text,e.metadata.hadUtf8Bom,e.metadata.originalLineEnding,eol);
 let target=e.handle;
 const select=as||!target;
 if(select){const picker=(window as PickerWindow).showSaveFilePicker;
 if(!picker){
 const blob=new Blob([new Uint8Array(bytes).buffer],{type:'text/markdown;charset=utf-8'});const href=URL.createObjectURL(blob);
 const link=document.createElement('a');link.href=href;link.download=validExtension(e.metadata.displayName)?e.metadata.displayName:'Untitled.md';
 document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(href),30000);
 return {metadata:e.metadata,committed:false,message:'Download requested — disk save cannot be verified. The draft remains unsaved.'};
 }
 target=await picker.call(window,{suggestedName:validExtension(e.metadata.displayName)?e.metadata.displayName:'Untitled.md',types,excludeAcceptAllOption:true});
 if(!validExtension(target.name))throw new AppError('INVALID_EXTENSION','Save the file with a .md or .markdown extension.');
 }
 if(!target)throw new AppError('CANCELLED','Save cancelled.');
 // Choosing the same entry in Save As cannot bypass an external conflict.
 const same=!!e.handle&&await target.isSameEntry(e.handle);
 const before=await boundedFile(await target.getFile());const expected=await sha256(before);
 if(same&&expected!==e.metadata.lastSavedSha256)throw new AppError('EXTERNAL_CONFLICT','The file changed outside this app. Save As a different file or reload it.');
 const writable=await target.createWritable({keepExistingData:false,mode:'exclusive'});
 let closed=false;
 try {
 await writable.write(bytes);
 if(await sha256(await boundedFile(await target.getFile()))!==expected)throw new AppError('WRITE_RACE','Another application changed the file during Save.');
 await writable.close();closed=true;
 const actualFile=await target.getFile();const actual=await boundedFile(actualFile);
 const digest=await sha256(bytes);
 if(await sha256(actual)!==digest)throw new AppError('WRITE_RACE','The saved file changed before verification. Your buffer is retained.');
 const d=decode(actual);const metadata:Metadata={...e.metadata,displayName:target.name,path:target.name,
 hadUtf8Bom:d.bom,originalLineEnding:d.eol,hadFinalNewline:d.finalNewline,originalByteLength:actual.length,lastSavedSha256:digest,lastSavedMtimeMs:actualFile.lastModified};
 this.entries.set(id,{metadata,handle:target,file:actualFile,baseline:text});return {metadata,committed:true};
 }catch(err){if(!closed)try{await writable.abort();}catch{}throw err;}
 }
 async asset(_handle:string,_ref:string):Promise<Asset>{throw new AppError('ASSET_DENIED','Local image folders are available in the desktop edition. Browser files do not grant directory access.');}
 async writeRecovery(s:Snapshot):Promise<void>{
 if(!validSnapshot(s))throw new AppError('RECOVERY_FAILED','The recovery snapshot is invalid or too large.');
 await transaction<void>('readwrite',(store,done,fail)=>{const count=store.count();count.onsuccess=()=>{
 const existing=store.get(s.snapshotId);existing.onsuccess=()=>{
 if(count.result>=20&&!existing.result){fail(new AppError('RECOVERY_FAILED','Twenty unreviewed drafts are stored. Review them before creating more.'));return;}
 store.put(s).onsuccess=()=>done();};};});
 }
 async listRecovery():Promise<Snapshot[]>{return transaction<Snapshot[]>('readonly',(store,done,fail)=>{
 const request=store.getAll(undefined,21);request.onsuccess=()=>{
 if(request.result.some(s=>!validSnapshot(s))){fail(new AppError('RECOVERY_FAILED','Recovery storage contains an invalid draft. It was retained, not overwritten.'));return;}
 done((request.result as Snapshot[]).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)));};});}
 async discardRecovery(id:string):Promise<void>{await transaction<void>('readwrite',(store,done)=>{store.delete(id).onsuccess=()=>done();});}
 async restoreDocument(id:string):Promise<Opened>{
 const snapshot=(await this.listRecovery()).find(s=>s.snapshotId===id);
 if(!snapshot)throw new AppError('RECOVERY_FAILED','The recovery copy is no longer available.');
 const opened=await this.newDocument();const entry=this.get(opened.metadata.handle);
 entry.metadata={...entry.metadata,displayName:snapshot.displayName,hadUtf8Bom:snapshot.hadUtf8Bom,originalLineEnding:snapshot.originalLineEnding};
 return {metadata:entry.metadata,text:snapshot.sourceText,recoveryId:snapshot.snapshotId};
 }
 async readSettings(){try{return validateSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY)||'null'));}catch{return {...validateSettings(null),warning:'Preferences storage could not be read. Safe defaults are in use.'};}}
 async writeSettings(s:Settings):Promise<void>{const checked=validateSettings(s);if(checked.warning)throw new AppError('INVALID_SETTINGS',checked.warning);localStorage.setItem(SETTINGS_KEY,JSON.stringify(checked.settings));}
 async openUrl(value:string):Promise<void>{const url=externalUrl(value);if(!url)throw new AppError('INVALID_LINK','This link scheme is not allowed.');
 const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener noreferrer';document.body.append(link);link.click();link.remove();}
}
