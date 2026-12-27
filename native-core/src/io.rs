use crate::{format::digest,types::{AppError,Result}};
use std::{fs::{self,File,OpenOptions},io::{Read,Write},path::{Path,PathBuf}};
use uuid::Uuid;
/// No UNC shares, device paths, alternate data streams or reparse traversal in this candidate.
pub fn reject_unsafe_path(path:&Path)->Result<()> {
 let text=path.to_string_lossy();
 if text.starts_with(r"\\?\UNC\")||text.starts_with(r"\\.\")||text.starts_with("//") || (text.starts_with(r"\\")&&!text.starts_with(r"\\?\")) {
 return Err(AppError::new("PERMISSION_DENIED","Network and device paths are not supported by this editor."));}
 #[cfg(windows)] {
 let plain=text.strip_prefix(r"\\?\").unwrap_or(&text);
 if plain.get(2..).is_some_and(|tail|tail.contains(':')){return Err(AppError::new("PERMISSION_DENIED","Alternate data streams are not supported."));}
 }
 for ancestor in path.ancestors(){
 if ancestor.as_os_str().is_empty(){continue;}
 if let Ok(m)=fs::symlink_metadata(ancestor){
 if m.file_type().is_symlink(){return Err(AppError::new("PERMISSION_DENIED","Symbolic-link paths are not supported."));}
 #[cfg(windows)] {use std::os::windows::fs::MetadataExt;if m.file_attributes()&0x400!=0{return Err(AppError::new("PERMISSION_DENIED","Reparse-point paths are not supported."));}}
 }
 }
 Ok(())
}
pub fn bounded_read(path:&Path,limit:usize)->Result<Vec<u8>>{
 reject_unsafe_path(path)?;
 let file=File::open(path)?;let metadata=file.metadata()?;
 if !metadata.is_file(){return Err(AppError::new("NOT_REGULAR_FILE","Select a regular file."));}
 if metadata.len()>limit as u64{return Err(AppError::new("FILE_TOO_LARGE","The file exceeds the allowed size."));}
 let mut bytes=Vec::new();file.take((limit+1)as u64).read_to_end(&mut bytes)?;
 if bytes.len()>limit{return Err(AppError::new("FILE_TOO_LARGE","The file grew beyond its size limit while reading."));}Ok(bytes)
}
pub fn canonical_target(path:&Path)->Result<PathBuf>{
 reject_unsafe_path(path)?;
 if path.exists(){let actual=fs::canonicalize(path)?;reject_unsafe_path(&actual)?;return Ok(actual);}
 let parent=path.parent().ok_or_else(||AppError::new("SAVE_FAILED","The destination has no parent directory."))?;
 let parent=fs::canonicalize(parent)?;reject_unsafe_path(&parent)?;
 let name=path.file_name().ok_or_else(||AppError::new("SAVE_FAILED","The destination has no file name."))?;
 Ok(parent.join(name))
}
#[cfg(windows)] mod windows {
 use super::*;
 use std::{ffi::c_void,os::windows::{ffi::OsStrExt,io::AsRawHandle}};
 #[repr(C)] struct Time {low:u32,high:u32}
 #[repr(C)] struct Info {attributes:u32,creation:Time,access:Time,write:Time,volume:u32,size_high:u32,size_low:u32,links:u32,index_high:u32,index_low:u32}
 #[link(name="kernel32")] unsafe extern "system" {
 fn ReplaceFileW(replaced:*const u16,replacement:*const u16,backup:*const u16,flags:u32,exclude:*mut c_void,reserved:*mut c_void)->i32;
 fn MoveFileExW(existing:*const u16,new:*const u16,flags:u32)->i32;
 fn GetVolumePathNameW(file:*const u16,volume:*mut u16,len:u32)->i32;
 fn GetVolumeInformationW(root:*const u16,label:*mut u16,label_len:u32,serial:*mut u32,max_component:*mut u32,flags:*mut u32,filesystem:*mut u16,filesystem_len:u32)->i32;
 fn GetDriveTypeW(root:*const u16)->u32;
 fn GetFileInformationByHandle(handle:*mut c_void,info:*mut Info)->i32;
 }
 fn wide(path:&Path)->Vec<u16>{path.as_os_str().encode_wide().chain(Some(0)).collect()}
 pub fn supported(path:&Path)->Result<()> {
 let input=wide(path.parent().unwrap_or(path));let mut volume=[0u16;32768];let mut name=[0u16;32];
 let ok=unsafe{GetVolumePathNameW(input.as_ptr(),volume.as_mut_ptr(),volume.len()as u32)};
 if ok==0{return Err(std::io::Error::last_os_error().into());}
 // Fixed local volumes only. Network/removable filesystems need independent qualification.
 if unsafe{GetDriveTypeW(volume.as_ptr())}!=3{return Err(AppError::new("SAVE_FAILED","Only local fixed NTFS volumes are supported for desktop saves."));}
 let ok=unsafe{GetVolumeInformationW(volume.as_ptr(),std::ptr::null_mut(),0,std::ptr::null_mut(),std::ptr::null_mut(),std::ptr::null_mut(),name.as_mut_ptr(),name.len()as u32)};
 if ok==0{return Err(std::io::Error::last_os_error().into());}
 let end=name.iter().position(|&x|x==0).unwrap_or(name.len());
 if String::from_utf16_lossy(&name[..end])!="NTFS"{return Err(AppError::new("SAVE_FAILED","This save implementation requires a local NTFS volume."));}
 if path.exists(){let file=File::open(path)?;let mut info:Info=unsafe{std::mem::zeroed()};
 if unsafe{GetFileInformationByHandle(file.as_raw_handle(),&mut info)}==0{return Err(std::io::Error::last_os_error().into());}
 if info.links>1{return Err(AppError::new("SAVE_FAILED","Hard-linked documents require Save As to an independent file."));}}
 Ok(())
 }
 pub fn identity(path:&Path)->Result<(u32,u32,u32)> {
 let file=File::open(path)?;let mut info:Info=unsafe{std::mem::zeroed()};
 if unsafe{GetFileInformationByHandle(file.as_raw_handle(),&mut info)}==0{return Err(std::io::Error::last_os_error().into());}
 Ok((info.volume,info.index_high,info.index_low))
 }
 pub fn replace(temp:&Path,target:&Path,backup:&Path,exists:bool)->Result<()> {
 let temp=wide(temp);let target=wide(target);let backup=wide(backup);
 let ok=unsafe{if exists{ReplaceFileW(target.as_ptr(),temp.as_ptr(),backup.as_ptr(),0,std::ptr::null_mut(),std::ptr::null_mut())}else{MoveFileExW(temp.as_ptr(),target.as_ptr(),8)}};
 if ok==0{return Err(AppError::new("SAVE_FAILED","Windows could not complete the replacement. The buffer and any .nw-md- staging or backup files are retained."));}Ok(())
 }
}
/// Stage, flush, verify, re-check the expected target, then replace. No unconditional truncate.
/// The final comparison is not a cross-process compare-and-swap. NTFS races require host qualification.
pub fn safe_write(target:&Path,bytes:&[u8],expected:Option<&str>,limit:usize)->Result<Option<String>>{
 if bytes.len()>limit{return Err(AppError::new("FILE_TOO_LARGE","The output exceeds its size limit."));}
 reject_unsafe_path(target)?;
 #[cfg(windows)] windows::supported(target)?;
 if target.exists()&&fs::metadata(target)?.permissions().readonly(){return Err(AppError::new("READ_ONLY","The file is read-only. Use Save As without changing its permissions."));}
 let check=||->Result<()> {match expected{
 Some(hash)=>{if digest(&bounded_read(target,limit)?)!=hash{return Err(AppError::new("EXTERNAL_CONFLICT","The file changed outside this app. Save As a different file or reload."));}},
 None=>{if target.exists(){return Err(AppError::new("WRITE_RACE","The destination now exists. Choose it again and confirm replacement."));}}
 }Ok(())};check()?;
 let parent=target.parent().ok_or_else(||AppError::new("SAVE_FAILED","The destination has no parent directory."))?;
 let temp=parent.join(format!(".nw-md-stage-{}.tmp",Uuid::new_v4()));
 let backup=parent.join(format!(".nw-md-backup-{}.tmp",Uuid::new_v4()));
 let prepare=||->Result<()> {
 let mut file=OpenOptions::new().write(true).create_new(true).open(&temp)?;
 file.write_all(bytes)?;file.sync_all()?;drop(file);
 if digest(&bounded_read(&temp,limit)?)!=digest(bytes){return Err(AppError::new("SAVE_FAILED","Staged bytes did not match the document. The original was not replaced."));}
 check()?;Ok(())};
 if let Err(e)=prepare(){let _=fs::remove_file(&temp);return Err(e);}
 #[cfg(windows)] windows::replace(&temp,target,&backup,expected.is_some())?;
 #[cfg(not(windows))] {
 if expected.is_some(){fs::copy(target,&backup)?;fs::rename(&temp,target)?;}else{
 // hard_link fails if a target appeared; no overwrite race for a new POSIX file.
 fs::hard_link(&temp,target)?;fs::remove_file(&temp)?;
 }
 File::open(parent)?.sync_all()?;
 }
 if digest(&bounded_read(target,limit)?)!=digest(bytes){return Err(AppError::new("WRITE_RACE","The target changed during final verification. Your buffer and any .nw-md-backup file are retained."));}
 if backup.exists()&&fs::remove_file(&backup).is_err(){return Ok(Some("Saved. An old .nw-md-backup file remains in the document directory.".into()));}Ok(None)
}

/// File identity, not spelling alone, detects case/alias reuse in Save As.
pub fn same_target(a:&Path,b:&Path)->Result<bool>{
 if a==b{return Ok(true);}if !a.exists()||!b.exists(){return Ok(false);}
 #[cfg(windows)] {return Ok(windows::identity(a)?==windows::identity(b)?);}
 #[cfg(unix)] {use std::os::unix::fs::MetadataExt;let x=fs::metadata(a)?;let y=fs::metadata(b)?;return Ok(x.dev()==y.dev()&&x.ino()==y.ino());}
 #[cfg(not(any(windows,unix)))] {Ok(fs::canonicalize(a)?==fs::canonicalize(b)?)}
}
