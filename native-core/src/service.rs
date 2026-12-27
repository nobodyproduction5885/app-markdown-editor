use crate::{format::*,io::{bounded_read,canonical_target,reject_unsafe_path,safe_write},types::*};
use std::{collections::HashMap,fs,path::{Path,PathBuf},time::UNIX_EPOCH};
use uuid::Uuid;
struct Document {metadata:Metadata,path:Option<PathBuf>,baseline:String,revision:u64,asset_bytes:usize,asset_cache:HashMap<String,Asset>}
pub struct DocumentService {documents:HashMap<String,Document>}
impl Default for DocumentService {fn default()->Self{Self{documents:HashMap::new()}}}
fn mtime(path:&Path)->Option<u64>{fs::metadata(path).ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok().and_then(|v|u64::try_from(v.as_millis()).ok())}
impl DocumentService {
 fn capacity(&self)->Result<()> {if self.documents.len()>=8 {Err(AppError::new("BUSY","Too many document transitions are pending."))}else{Ok(())}}
 pub fn new_document(&mut self)->Result<Opened>{
 self.capacity()?;let id=Uuid::new_v4().to_string();let metadata=Metadata{handle:id.clone(),display_name:"Untitled".into(),path:None,read_only:false,had_utf8_bom:false,original_line_ending:Eol::None,had_final_newline:false,original_byte_length:0,last_saved_sha256:None,last_saved_mtime_ms:None};
 self.documents.insert(id,Document{metadata:metadata.clone(),path:None,baseline:String::new(),revision:0,asset_bytes:0,asset_cache:HashMap::new()});
 Ok(Opened{metadata,text:String::new(),recovery_id:None})
 }
 pub fn open(&mut self,path:&Path)->Result<Opened>{
 self.capacity()?;
 if !extension(path){return Err(AppError::new("INVALID_EXTENSION","Choose a .md or .markdown file."));}
 reject_unsafe_path(path)?;let actual=fs::canonicalize(path)?;let bytes=bounded_read(&actual,MAX_DOCUMENT_BYTES)?;
 let (text,bom,eol,final_newline)=decode(&bytes)?;let id=Uuid::new_v4().to_string();
 let metadata=Metadata{handle:id.clone(),display_name:actual.file_name().unwrap_or_default().to_string_lossy().into_owned(),path:Some(actual.to_string_lossy().into_owned()),read_only:fs::metadata(&actual)?.permissions().readonly(),had_utf8_bom:bom,original_line_ending:eol,had_final_newline:final_newline,original_byte_length:bytes.len(),last_saved_sha256:Some(digest(&bytes)),last_saved_mtime_ms:mtime(&actual)};
 self.documents.insert(id,Document{metadata:metadata.clone(),path:Some(actual),baseline:text.clone(),revision:0,asset_bytes:0,asset_cache:HashMap::new()});Ok(Opened{metadata,text,recovery_id:None})
 }
 fn get(&self,id:&str)->Result<&Document>{self.documents.get(id).ok_or_else(||AppError::new("FILE_MISSING","This document handle is no longer active."))}
 pub fn metadata(&self,id:&str)->Result<Metadata>{Ok(self.get(id)?.metadata.clone())}
 pub fn reload(&mut self,id:&str)->Result<Opened>{let path=self.get(id)?.path.clone().ok_or_else(||AppError::new("FILE_MISSING","An untitled draft has no source file."))?;self.open(&path)}
 pub fn release(&mut self,id:&str){self.documents.remove(id);}
 pub fn check(&self,id:&str)->Result<External>{let d=self.get(id)?;let Some(path)=&d.path else{return Ok(External::Unchanged)};
 match bounded_read(path,MAX_DOCUMENT_BYTES){Ok(b)=>Ok(if Some(digest(&b))==d.metadata.last_saved_sha256{External::Unchanged}else{External::Changed}),Err(e)if e.code=="FILE_MISSING"=>Ok(External::Missing),Err(_)=>Ok(External::Unreadable)}
 }
 /// Save As authority must originate in a native dialog, never a frontend-supplied path.
 pub fn save(&mut self,id:&str,text:&str,revision:u64,eol:Option<Eol>,new_target:Option<&Path>)->Result<Saved>{
 let d=self.get(id)?;
 if revision<d.revision{return Err(AppError::new("WRITE_RACE","A stale save revision was rejected."));}
 if new_target.is_none()&&d.path.is_some()&&text==d.baseline{
 // A no-op must not rewrite the file, but must still detect external changes.
 let path=d.path.as_ref().expect("checked path");
 let current=digest(&bounded_read(path,MAX_DOCUMENT_BYTES)?);
 if Some(current)!=d.metadata.last_saved_sha256 {
  return Err(AppError::new("EXTERNAL_CONFLICT","The file changed outside this app. No save was performed. Reload or Save As another file."));
 }
 return Ok(Saved{metadata:d.metadata.clone(),committed:true,message:Some("No changes to save.".into())});
 }
 let chosen=new_target.map(Path::to_path_buf).or_else(||d.path.clone()).ok_or_else(||AppError::new("SAVE_FAILED","An untitled draft requires Save As."))?;
 if !extension(&chosen){return Err(AppError::new("INVALID_EXTENSION","Save with a .md or .markdown extension."));}
 let target=canonical_target(&chosen)?;
 let same=if let Some(current)=&d.path{crate::io::same_target(current,&target)?}else{false};
 let expected=if same{d.metadata.last_saved_sha256.clone()}else if target.exists(){Some(digest(&bounded_read(&target,MAX_DOCUMENT_BYTES)?))}else{None};
 let bytes=encode(text,d.metadata.had_utf8_bom,d.metadata.original_line_ending,eol)?;
 let warning=safe_write(&target,&bytes,expected.as_deref(),MAX_DOCUMENT_BYTES)?;
 let (normalized,bom,line,final_newline)=decode(&bytes)?;
 let d=self.documents.get_mut(id).ok_or_else(||AppError::new("INTERNAL","Document state disappeared."))?;
 d.path=Some(target.clone());d.baseline=normalized;d.revision=revision;d.asset_cache.clear();d.asset_bytes=0;
 d.metadata.path=Some(target.to_string_lossy().into_owned());d.metadata.display_name=target.file_name().unwrap_or_default().to_string_lossy().into_owned();d.metadata.read_only=false;
 d.metadata.had_utf8_bom=bom;d.metadata.original_line_ending=line;d.metadata.had_final_newline=final_newline;d.metadata.original_byte_length=bytes.len();d.metadata.last_saved_sha256=Some(digest(&bytes));d.metadata.last_saved_mtime_ms=mtime(&target);
 Ok(Saved{metadata:d.metadata.clone(),committed:true,message:warning})
 }
 pub fn restore(&mut self,snapshot:&Snapshot)->Result<Opened>{
 crate::storage::validate_snapshot(snapshot)?;
 let mut opened=self.new_document()?;let d=self.documents.get_mut(&opened.metadata.handle).unwrap();
 d.metadata.display_name=snapshot.display_name.clone();d.metadata.had_utf8_bom=snapshot.had_utf8_bom;d.metadata.original_line_ending=snapshot.original_line_ending;
 // Original paths are informational. Recovery never re-authorizes a filesystem target.
 opened.metadata=d.metadata.clone();opened.text=snapshot.source_text.clone();opened.recovery_id=Some(snapshot.snapshot_id.clone());Ok(opened)
 }
 pub fn asset(&mut self,id:&str,reference:&str)->Result<Asset>{
 let d=self.documents.get_mut(id).ok_or_else(||AppError::new("FILE_MISSING","Inactive document."))?;
 let deny=||AppError::new("ASSET_DENIED","The image must be a raster file inside the document directory.");
 if reference.is_empty()||reference.len()>512||reference.chars().any(|c|c.is_control()||matches!(c,':'|'\\'|'?'|'#'))||reference.starts_with('/')||reference.split('/').any(|s|s==".."||s.is_empty()){return Err(deny());}
 let file=d.path.as_ref().ok_or_else(deny)?;let root=file.parent().ok_or_else(deny)?;
 let candidate=root.join(reference);reject_unsafe_path(&candidate).map_err(|_|deny())?;let target=fs::canonicalize(&candidate).map_err(|_|deny())?;
 if !target.starts_with(root){return Err(deny());}
 let bytes=bounded_read(&target,MAX_IMAGE_BYTES).map_err(|_|AppError::new("ASSET_TOO_LARGE","The image could not be read within the 5 MiB limit."))?;
 let ext=target.extension().and_then(|x|x.to_str()).unwrap_or("").to_ascii_lowercase();
 let mime=match ext.as_str(){
 "png" if bytes.starts_with(b"\x89PNG\r\n\x1a\n")=>"image/png",
 "jpg"|"jpeg" if bytes.starts_with(&[255,216,255])=>"image/jpeg",
 "gif" if bytes.starts_with(b"GIF87a")||bytes.starts_with(b"GIF89a")=>"image/gif",
 "webp" if bytes.starts_with(b"RIFF")&&bytes.get(8..12)==Some(&b"WEBP"[..])=>"image/webp",_=>return Err(deny())};
 let size=image::ImageReader::new(std::io::Cursor::new(&bytes)).with_guessed_format().map_err(|_|deny())?.into_dimensions().map_err(|_|deny())?;
 if size.0==0||size.1==0||u64::from(size.0)*u64::from(size.1)>40_000_000{return Err(AppError::new("ASSET_TOO_LARGE","The image exceeds the 40-megapixel decode guard."));}
 let key=format!("{}:{}",target.display(),digest(&bytes));
 if let Some(asset)=d.asset_cache.get(&key){return Ok(asset.clone());}
 if d.asset_cache.len()>=MAX_IMAGES||d.asset_bytes+bytes.len()>MAX_IMAGE_TOTAL{return Err(AppError::new("ASSET_TOO_LARGE","The preview image budget is exhausted."));}
 d.asset_bytes+=bytes.len();let asset=Asset{bytes,mime:mime.into()};d.asset_cache.insert(key,asset.clone());Ok(asset)
 }
}
