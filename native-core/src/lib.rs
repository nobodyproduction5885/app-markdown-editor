pub mod format;
pub mod io;
pub mod service;
pub mod storage;
pub mod types;
pub use service::DocumentService;
pub use storage::Storage;
pub use types::*;
/// Explicit user action is still required in the UI before calling the native opener.
pub fn validate_url(value:&str)->Result<String>{
 if value.is_empty()||value.len()>8192||value.chars().any(|c|c.is_control()||c.is_whitespace()||c=='\\')||value.starts_with("//"){
 return Err(AppError::new("INVALID_LINK","This URL is not allowed."));}
 let u=url::Url::parse(value).map_err(|_|AppError::new("INVALID_LINK","Invalid URL."))?;
 if !matches!(u.scheme(),"http"|"https"|"mailto")||!u.username().is_empty()||u.password().is_some(){return Err(AppError::new("INVALID_LINK","Only HTTP, HTTPS and mail links without embedded credentials are allowed."));}
 if u.scheme()=="mailto"&&(u.path().is_empty()||value.to_ascii_lowercase().contains("%0a")||value.to_ascii_lowercase().contains("%0d")){return Err(AppError::new("INVALID_LINK","Invalid mail link."));}
 Ok(u.to_string())
}
