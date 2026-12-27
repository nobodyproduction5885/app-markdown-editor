import {invoke} from '@tauri-apps/api/core';
import {listen} from '@tauri-apps/api/event';
import {getCurrentWindow} from '@tauri-apps/api/window';
import {AppError,type Bridge,type ErrorCode,type Opened,type Saved,type Asset,type Snapshot,type ExternalState} from '../document/types';
import {validateSettings} from '../app/settings';
import {guardedClose} from './closeGuard';
async function call<T>(command:string,args?:Record<string,unknown>):Promise<T>{
 try{return await invoke<T>(command,args);}catch(e){
 if(e&&typeof e==='object'&&'code' in e&&'message' in e)throw new AppError(String(e.code) as ErrorCode,String(e.message));
 throw new AppError('INTERNAL','The native operation failed. Your unsaved buffer is retained.');
 }
}
export function createTauriBridge():Bridge{
 return {
 kind:'desktop',
 newDocument:()=>call<Opened>('new_document'),open:()=>call<Opened>('open_document_dialog'),
 reload:handle=>call<Opened>('reload_document',{handle}),release:handle=>call<void>('release_document',{handle}),
 save:(handle,text,revision,eol,as)=>call<Saved>('save_document',{handle,text,revision,eol,saveAs:as}),
 checkExternal:handle=>call<ExternalState>('check_external_change',{handle}),
 asset:(handle,reference)=>call<Asset>('read_preview_asset',{handle,reference}),
 writeRecovery:snapshot=>call<void>('write_recovery',{snapshot}),listRecovery:()=>call<Snapshot[]>('list_recovery'),
 discardRecovery:id=>call<void>('discard_recovery',{id}),restoreDocument:id=>call<Opened>('restore_recovery',{id}),
 readSettings:async()=>{try{return validateSettings(await call('read_settings'));}catch{return {...validateSettings(null),warning:'Preferences could not be read. Safe defaults are in use; the old file was retained.'};}},
 writeSettings:settings=>call<void>('write_settings',{settings}),openUrl:url=>call<void>('open_external_url',{url}),
 readLaunch:id=>call<Opened>('open_launch_request',{id}),
 setTitle:title=>getCurrentWindow().setTitle(title),
 setWindowTheme:theme=>getCurrentWindow().setTheme(theme==='system'?null:theme),
 subscribeLaunch:async callback=>{
 const seen=new Set<string>();const receive=(id:string)=>{if(!seen.has(id)){seen.add(id);callback(id);}};
 const off=await listen<string>('markdown-open-request',e=>receive(e.payload));
 const overflow=await listen('markdown-open-overflow',()=>window.dispatchEvent(new CustomEvent('markdown-native-warning',{detail:'The four-request open queue is full. Reopen the additional file after this operation.'})));
 for(const id of await call<string[]>('pending_launch_requests'))receive(id);
 return()=>{off();overflow();};
 },
 subscribeClose:async callback=>{
  const current=getCurrentWindow();
  return current.onCloseRequested(guardedClose(
   callback,
   ()=>current.destroy(),
   message=>globalThis.window.dispatchEvent(new CustomEvent('markdown-native-warning',{detail:message}))
  ));
 },
 };
}
