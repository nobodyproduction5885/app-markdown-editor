use markdown_document_core::{AppError,Asset,DocumentService,Eol,External,Opened,Result,Saved,Snapshot,Storage};
use std::{collections::VecDeque,path::PathBuf,sync::{Mutex,MutexGuard}};
use tauri::{AppHandle,Emitter,Manager,State,WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use serde_json::Value;
struct Launch {id:String,path:PathBuf}
struct Runtime {documents:Mutex<DocumentService>,storage:Storage,launches:Mutex<VecDeque<Launch>>}
fn lock<T>(value:&Mutex<T>)->Result<MutexGuard<'_,T>>{value.lock().map_err(|_|AppError::new("INTERNAL","An internal state lock failed. Restart and review recovery copies."))}
/// In addition to the generated command ACL, reject every unrecognized webview origin.
fn authorize(window:&WebviewWindow)->Result<()> {
 let u=window.url().map_err(|_|AppError::new("PERMISSION_DENIED","Cannot identify the caller."))?;
 let bundled=(u.scheme()=="tauri"&&u.host_str()==Some("localhost"))||(u.scheme()=="http"&&u.host_str()==Some("tauri.localhost")&&u.port().is_none());
 let mut allowed=bundled;
 #[cfg(debug_assertions)] {allowed|=u.scheme()=="http"&&u.host_str()==Some("127.0.0.1")&&u.port()==Some(1420);}
 if window.label()!="main"||!allowed{return Err(AppError::new("PERMISSION_DENIED","This document command is restricted to the bundled main window."));}Ok(())
}
#[tauri::command]
async fn new_document(window:WebviewWindow,state:State<'_,Runtime>)->Result<Opened>{authorize(&window)?;lock(&state.documents)?.new_document()}
#[tauri::command]
async fn open_document_dialog(window:WebviewWindow,app:AppHandle,state:State<'_,Runtime>)->Result<Opened>{
 authorize(&window)?;
 let path=app.dialog().file().set_parent(&window).set_title("Open Markdown document").add_filter("Markdown",&["md","markdown"]).blocking_pick_file().ok_or_else(||AppError::new("CANCELLED","Open cancelled."))?.into_path().map_err(|_|AppError::new("PERMISSION_DENIED","Only local filesystem paths are supported."))?;
 lock(&state.documents)?.open(&path)
}
#[tauri::command]
async fn reload_document(window:WebviewWindow,state:State<'_,Runtime>,handle:String)->Result<Opened>{authorize(&window)?;lock(&state.documents)?.reload(&handle)}
#[tauri::command]
async fn release_document(window:WebviewWindow,state:State<'_,Runtime>,handle:String)->Result<()>{authorize(&window)?;lock(&state.documents)?.release(&handle);Ok(())}
#[tauri::command]
async fn save_document(window:WebviewWindow,app:AppHandle,state:State<'_,Runtime>,handle:String,text:String,revision:u64,eol:Option<Eol>,save_as:bool)->Result<Saved>{
 authorize(&window)?;
 let metadata=lock(&state.documents)?.metadata(&handle)?;
 let chosen=if save_as||metadata.path.is_none(){
 let name=if markdown_document_core::format::extension(std::path::Path::new(&metadata.display_name)){metadata.display_name}else{"Untitled.md".into()};
 let path=app.dialog().file().set_parent(&window).set_title("Save Markdown document").set_file_name(name).add_filter("Markdown",&["md","markdown"]).blocking_save_file().ok_or_else(||AppError::new("CANCELLED","Save cancelled."))?.into_path().map_err(|_|AppError::new("PERMISSION_DENIED","Only local filesystem destinations are supported."))?;Some(path)
 }else{None};
 lock(&state.documents)?.save(&handle,&text,revision,eol,chosen.as_deref())
}
#[tauri::command]
async fn check_external_change(window:WebviewWindow,state:State<'_,Runtime>,handle:String)->Result<External>{authorize(&window)?;lock(&state.documents)?.check(&handle)}
#[tauri::command]
async fn read_preview_asset(window:WebviewWindow,state:State<'_,Runtime>,handle:String,reference:String)->Result<Asset>{authorize(&window)?;lock(&state.documents)?.asset(&handle,&reference)}
#[tauri::command]
async fn write_recovery(window:WebviewWindow,state:State<'_,Runtime>,snapshot:Snapshot)->Result<()>{authorize(&window)?;state.storage.write_snapshot(&snapshot)}
#[tauri::command]
async fn list_recovery(window:WebviewWindow,state:State<'_,Runtime>)->Result<Vec<Snapshot>>{authorize(&window)?;state.storage.list_snapshots()}
#[tauri::command]
async fn discard_recovery(window:WebviewWindow,state:State<'_,Runtime>,id:String)->Result<()>{authorize(&window)?;state.storage.discard_snapshot(&id)}
#[tauri::command]
async fn restore_recovery(window:WebviewWindow,state:State<'_,Runtime>,id:String)->Result<Opened>{authorize(&window)?;let s=state.storage.read_snapshot(&id)?;lock(&state.documents)?.restore(&s)}
#[tauri::command]
async fn read_settings(window:WebviewWindow,state:State<'_,Runtime>)->Result<Value>{authorize(&window)?;state.storage.read_settings()}
#[tauri::command]
async fn write_settings(window:WebviewWindow,state:State<'_,Runtime>,settings:Value)->Result<()>{authorize(&window)?;state.storage.write_settings(&settings)}
#[tauri::command]
async fn open_external_url(window:WebviewWindow,app:AppHandle,url:String)->Result<()>{authorize(&window)?;let allowed=markdown_document_core::validate_url(&url)?;app.opener().open_url(allowed,None::<&str>).map_err(|_|AppError::new("INVALID_LINK","Windows could not open this link."))}
#[tauri::command]
async fn pending_launch_requests(window:WebviewWindow,state:State<'_,Runtime>)->Result<Vec<String>>{authorize(&window)?;Ok(lock(&state.launches)?.iter().map(|x|x.id.clone()).collect())}
#[tauri::command]
async fn open_launch_request(window:WebviewWindow,state:State<'_,Runtime>,id:String)->Result<Opened>{
 authorize(&window)?;let path={let mut queue=lock(&state.launches)?;let index=queue.iter().position(|x|x.id==id).ok_or_else(||AppError::new("FILE_MISSING","The file-open request is no longer pending."))?;queue.remove(index).unwrap().path};
 lock(&state.documents)?.open(&path)
}
fn enqueue(app:&AppHandle,args:impl Iterator<Item=String>,cwd:&std::path::Path){
 let Some(state)=app.try_state::<Runtime>()else{return};let Ok(mut queue)=state.launches.lock()else{return};
 for arg in args {
 if arg.starts_with('-'){continue;}let path=PathBuf::from(arg);if !markdown_document_core::format::extension(&path){continue;}
 if queue.len()>=4{let _=app.emit("markdown-open-overflow",());break;}
 let path=if path.is_absolute(){path}else{cwd.join(path)};let id=uuid::Uuid::new_v4().to_string();queue.push_back(Launch{id:id.clone(),path});let _=app.emit("markdown-open-request",id);
 }
}
#[cfg_attr(mobile,tauri::mobile_entry_point)]
pub fn run(){
 tauri::Builder::default()
 .plugin(tauri_plugin_single_instance::init(|app,args,cwd|{
 enqueue(app,args.into_iter().skip(1),std::path::Path::new(&cwd));
 if let Some(window)=app.get_webview_window("main"){let _=window.show();let _=window.unminimize();let _=window.set_focus();}
 }))
 .plugin(tauri_plugin_dialog::init())
 .plugin(tauri_plugin_opener::init())
 .setup(|app|{
 let storage_dir=app.path().app_data_dir()?;
 // Debug-only native test fixture isolation. In release, the shadow binding
 // is absent, and ordinary user AppData remains the only storage location.
 #[cfg(debug_assertions)]
 let storage_dir=if let Some(value)=std::env::var_os("NW_MARKDOWN_NATIVE_E2E_STORAGE") {
  let candidate=PathBuf::from(value);
  if !candidate.is_absolute(){return Err("Native E2E storage path must be absolute.".into());}
  candidate
 }else{storage_dir};
 let storage=Storage::new(&storage_dir)?;
 app.manage(Runtime{documents:Mutex::new(DocumentService::default()),storage,launches:Mutex::new(VecDeque::new())});
 let cwd=std::env::current_dir()?;enqueue(app.handle(),std::env::args().skip(1),&cwd);Ok(())
 })
 .invoke_handler(tauri::generate_handler![new_document,open_document_dialog,reload_document,release_document,save_document,check_external_change,read_preview_asset,write_recovery,list_recovery,discard_recovery,restore_recovery,read_settings,write_settings,open_external_url,pending_launch_requests,open_launch_request])
 .run(tauri::generate_context!()).expect("Markdown Editor could not initialize its local desktop runtime.");
}
