use crate::{format::{MAX_DOCUMENT_BYTES,digest},io::{bounded_read,reject_unsafe_path,safe_write},types::*};
use std::{fs,path::{Path,PathBuf}};
use serde_json::Value;
const SNAPSHOT_FILE_LIMIT:usize=MAX_DOCUMENT_BYTES*6+8192;
pub struct Storage {root:PathBuf}
fn checked_id(id:&str)->Result<()>{if uuid::Uuid::parse_str(id).is_err(){Err(AppError::new("RECOVERY_FAILED","Invalid recovery identifier."))}else{Ok(())}}
pub fn validate_snapshot(s:&Snapshot)->Result<()>{
 checked_id(&s.snapshot_id)?;
 if s.schema_version!=1||s.source_text.len()>MAX_DOCUMENT_BYTES||s.source_text.contains('\r')||s.source_text.contains('\0')||s.display_name.len()>512||s.updated_at.len()>64||s.original_path.as_ref().is_some_and(|p|p.len()>32768)||s.baseline_sha256.as_ref().is_some_and(|h|h.len()!=64||!h.chars().all(|c|c.is_ascii_hexdigit())){
 return Err(AppError::new("RECOVERY_FAILED","Invalid or oversized recovery record. The existing copy was retained."));}Ok(())
}
impl Storage {
 pub fn new(root:&Path)->Result<Self>{reject_unsafe_path(root)?;fs::create_dir_all(root.join("recovery"))?;let root=fs::canonicalize(root)?;reject_unsafe_path(&root)?;Ok(Self{root})}
 fn draft_path(&self,id:&str)->Result<PathBuf>{checked_id(id)?;Ok(self.root.join("recovery").join(format!("{}.json",id)))}
 pub fn write_snapshot(&self,s:&Snapshot)->Result<()> {
 validate_snapshot(s)?;let target=self.draft_path(&s.snapshot_id)?;
 if !target.exists()&&self.list_snapshots()?.len()>=20{return Err(AppError::new("RECOVERY_FAILED","Twenty recovery copies are pending. Review them before adding more."));}
 let bytes=serde_json::to_vec(s).map_err(|_|AppError::new("RECOVERY_FAILED","Recovery could not be encoded."))?;
 let expected=if target.exists(){Some(digest(&bounded_read(&target,SNAPSHOT_FILE_LIMIT)?))}else{None};
 safe_write(&target,&bytes,expected.as_deref(),SNAPSHOT_FILE_LIMIT).map_err(|_|AppError::new("RECOVERY_FAILED","Recovery could not be committed. Save the document to a file."))?;Ok(())
 }
 pub fn read_snapshot(&self,id:&str)->Result<Snapshot>{
 let bytes=bounded_read(&self.draft_path(id)?,SNAPSHOT_FILE_LIMIT)?;
 let s:Snapshot=serde_json::from_slice(&bytes).map_err(|_|AppError::new("RECOVERY_FAILED","A corrupt recovery copy was retained for manual review."))?;validate_snapshot(&s)?;
 if s.snapshot_id!=id{return Err(AppError::new("RECOVERY_FAILED","Recovery identity mismatch."));}Ok(s)
 }
 pub fn list_snapshots(&self)->Result<Vec<Snapshot>> {
 let mut snapshots=Vec::new();for entry in fs::read_dir(self.root.join("recovery"))?{let entry=entry?;let path=entry.path();if path.extension().and_then(|x|x.to_str())!=Some("json"){continue;}
 if snapshots.len()>=20{return Err(AppError::new("RECOVERY_FAILED","Recovery storage exceeds the retention limit. No copy was deleted."));}
 let id=path.file_stem().and_then(|s|s.to_str()).ok_or_else(||AppError::new("RECOVERY_FAILED","Invalid recovery filename."))?;snapshots.push(self.read_snapshot(id)?);
 }snapshots.sort_by(|a,b|b.updated_at.cmp(&a.updated_at));Ok(snapshots)
 }
 pub fn discard_snapshot(&self,id:&str)->Result<()> {let path=self.draft_path(id)?;reject_unsafe_path(&path)?;match fs::remove_file(path){Ok(())=>Ok(()),Err(e)if e.kind()==std::io::ErrorKind::NotFound=>Ok(()),Err(e)=>Err(e.into())}}
 pub fn read_settings(&self)->Result<Value>{let path=self.root.join("settings.json");if !path.exists(){return Ok(Value::Null);}let bytes=bounded_read(&path,65536)?;serde_json::from_slice(&bytes).map_err(|_|AppError::new("INVALID_SETTINGS","Preferences are corrupt. Safe defaults will be used; the old file was retained."))}
 pub fn write_settings(&self,value:&Value)->Result<()> {
 validate_settings(value)?;let path=self.root.join("settings.json");let bytes=serde_json::to_vec_pretty(value).map_err(|_|AppError::new("INVALID_SETTINGS","Preferences could not be encoded."))?;
 let expected=if path.exists(){Some(digest(&bounded_read(&path,65536)?))}else{None};safe_write(&path,&bytes,expected.as_deref(),65536)?;Ok(())
 }
}
pub fn validate_settings(value:&Value)->Result<()>{
 let valid=value.as_object().is_some_and(|o|o.len()==10)&&value["schemaVersion"]==1
 &&matches!(value["theme"].as_str(),Some("system"|"light"|"dark"))&&matches!(value["defaultView"].as_str(),Some("preview"|"markdown"))
 &&value["editorFontSizePx"].as_u64().is_some_and(|n|(11..=24).contains(&n))&&value["previewFontSizePx"].as_u64().is_some_and(|n|(12..=28).contains(&n))
 &&matches!(value["tabSize"].as_u64(),Some(2|4))&&["wordWrap","lineNumbers","recoveryEnabled","confirmExternalLinks"].iter().all(|key|value[*key].is_boolean());
 if valid{Ok(())}else{Err(AppError::new("INVALID_SETTINGS","Preferences contain an invalid field or value."))}
}
