use crate::types::{AppError,Eol,Result};
use sha2::{Digest,Sha256};
pub const MAX_DOCUMENT_BYTES:usize=10*1024*1024;
pub const MAX_IMAGE_BYTES:usize=5*1024*1024;
pub const MAX_IMAGE_TOTAL:usize=20*1024*1024;
pub const MAX_IMAGES:usize=32;
pub fn digest(bytes:&[u8])->String{format!("{:x}",Sha256::digest(bytes))}
pub fn extension(path:&std::path::Path)->bool{matches!(path.extension().and_then(|x|x.to_str()).map(str::to_ascii_lowercase).as_deref(),Some("md"|"markdown"))}
pub fn detect_eol(raw:&str)->Eol{
 let mut lf=0;let mut crlf=0;let mut cr=0;let b=raw.as_bytes();let mut i=0;
 while i<b.len(){if b[i]==b'\r'{if b.get(i+1)==Some(&b'\n'){crlf+=1;i+=1;}else{cr+=1;}}else if b[i]==b'\n'{lf+=1;}i+=1;}
 if cr>0 || (lf>0&&crlf>0){Eol::Mixed}else if crlf>0{Eol::Crlf}else if lf>0{Eol::Lf}else{Eol::None}
}
pub fn decode(bytes:&[u8])->Result<(String,bool,Eol,bool)>{
 if bytes.len()>MAX_DOCUMENT_BYTES{return Err(AppError::new("FILE_TOO_LARGE","The document exceeds 10 MiB."));}
 if bytes.starts_with(&[255,254])||bytes.starts_with(&[254,255]){return Err(AppError::new("INVALID_ENCODING","UTF-16 is unsupported. Open a UTF-8 copy instead."));}
 let bom=bytes.starts_with(&[239,187,191]);
 let raw=std::str::from_utf8(if bom{&bytes[3..]}else{bytes}).map_err(|_|AppError::new("INVALID_ENCODING","The document is not valid UTF-8."))?;
 if raw.contains('\0'){return Err(AppError::new("INVALID_ENCODING","Binary NUL characters are not supported."));}
 Ok((raw.replace("\r\n","\n").replace('\r',"\n"),bom,detect_eol(raw),raw.ends_with('\n')||raw.ends_with('\r')))
}
pub fn encode(text:&str,bom:bool,original:Eol,selected:Option<Eol>)->Result<Vec<u8>>{
 if text.contains('\r')||text.contains('\0'){return Err(AppError::new("INVALID_ENCODING","The source must be LF-normalized UTF-8 text."));}
 if selected.is_some_and(|v|!matches!(v,Eol::Lf|Eol::Crlf)){return Err(AppError::new("SAVE_FAILED","Invalid line-ending selection."));}
 if original==Eol::Mixed&&selected.is_none(){return Err(AppError::new("SAVE_FAILED","Choose LF or CRLF before saving a mixed-newline document."));}
 let style=selected.unwrap_or(if original==Eol::Crlf{Eol::Crlf}else{Eol::Lf});
 let raw=if style==Eol::Crlf{text.replace('\n',"\r\n")}else{text.to_owned()};
 let mut bytes=Vec::with_capacity(raw.len()+3);if bom{bytes.extend_from_slice(&[239,187,191]);}bytes.extend(raw.as_bytes());
 if bytes.len()>MAX_DOCUMENT_BYTES{return Err(AppError::new("FILE_TOO_LARGE","The encoded file exceeds 10 MiB. Save was not started."));}Ok(bytes)
}
