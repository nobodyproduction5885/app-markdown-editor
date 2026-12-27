use serde::{Deserialize, Serialize};
use std::{fmt, io};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppError { pub code: String, pub message: String }
impl AppError { pub fn new(code: &str, message: &str) -> Self { Self { code: code.into(), message: message.into() } } }
impl fmt::Display for AppError { fn fmt(&self,f:&mut fmt::Formatter<'_>)->fmt::Result {write!(f,"{}: {}",self.code,self.message)} }
impl std::error::Error for AppError {}
impl From<io::Error> for AppError {
 fn from(e:io::Error)->Self { let (code,message)=match e.kind(){
 io::ErrorKind::NotFound=>("FILE_MISSING","The file or directory is no longer available."),
 io::ErrorKind::PermissionDenied=>("PERMISSION_DENIED","Access was denied. No permissions were changed."),
 io::ErrorKind::AlreadyExists=>("WRITE_RACE","The destination appeared or changed during the operation."),
 _ if matches!(e.raw_os_error(),Some(28|112))=>("DISK_FULL","Storage is full. Your unsaved buffer is retained."),
 _=>("READ_FAILED","The local file operation failed. Your buffer is retained."),
 }; Self::new(code,message) }
}
pub type Result<T> = std::result::Result<T,AppError>;
#[derive(Debug,Clone,Copy,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="lowercase")]
pub enum Eol { Lf, Crlf, None, Mixed }
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Metadata {
 pub handle:String, pub display_name:String, pub path:Option<String>,pub read_only:bool,
 pub had_utf8_bom:bool,pub original_line_ending:Eol,pub had_final_newline:bool,
 pub original_byte_length:usize,pub last_saved_sha256:Option<String>,pub last_saved_mtime_ms:Option<u64>,
}
#[derive(Debug,Clone,Serialize)]
#[serde(rename_all="camelCase")]
pub struct Opened {pub metadata:Metadata,pub text:String,#[serde(skip_serializing_if="Option::is_none")]pub recovery_id:Option<String>}
#[derive(Debug,Clone,Serialize)]
#[serde(rename_all="camelCase")]
pub struct Saved {pub metadata:Metadata,pub committed:bool,pub message:Option<String>}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct Snapshot {
 pub schema_version:u32,pub snapshot_id:String,pub display_name:String,pub original_path:Option<String>,
 pub baseline_sha256:Option<String>,pub source_text:String,pub revision:u64,pub updated_at:String,
 pub had_utf8_bom:bool,pub original_line_ending:Eol,
}
#[derive(Debug,Clone,Serialize)]
pub struct Asset {pub bytes:Vec<u8>,pub mime:String}
#[derive(Debug,Clone,Copy,Serialize,PartialEq,Eq)]
#[serde(rename_all="lowercase")]
pub enum External {Unchanged,Changed,Missing,Unreadable}
