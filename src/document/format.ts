import {AppError, type Eol} from './types';
export const MAX_DOCUMENT_BYTES=10*1024*1024;
export const MAX_IMAGE_BYTES=5*1024*1024;
export const MAX_IMAGES=32;
export const MAX_IMAGE_TOTAL=20*1024*1024;
export function validExtension(name: string): boolean { return /\.(md|markdown)$/i.test(name); }
export function normalizeText(text: string): string {return text.replace(/\r\n/g,'\n').replace(/\r/g,'\n');}
export function detectEol(text: string): Eol {
  let lf=0, crlf=0, cr=0;
  for(let i=0;i<text.length;i++) { if(text[i]==='\r') {if(text[i+1]==='\n'){crlf++;i++;}else cr++;} else if(text[i]==='\n')lf++; }
  if(cr || (crlf && lf)) return 'mixed';
  return crlf?'crlf':lf?'lf':'none';
}
export function decode(bytes: Uint8Array) {
  if(bytes.length>MAX_DOCUMENT_BYTES) throw new AppError('FILE_TOO_LARGE','This file exceeds the 10 MiB document limit.');
  if((bytes[0]===255&&bytes[1]===254)||(bytes[0]===254&&bytes[1]===255)) throw new AppError('INVALID_ENCODING','UTF-16 is not supported. Save a UTF-8 copy in your current editor.');
  const bom=bytes[0]===239&&bytes[1]===187&&bytes[2]===191;
  let raw: string;
  try {raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bom?bytes.subarray(3):bytes);} catch {throw new AppError('INVALID_ENCODING','The file is not valid UTF-8. Its contents have not been changed.');}
  if(raw.includes('\0')) throw new AppError('INVALID_ENCODING','The file contains binary NUL characters.');
  return {text:normalizeText(raw),bom,eol:detectEol(raw),finalNewline:/[\r\n]$/.test(raw)};
}
export function encode(text: string, bom: boolean, eol: Eol, selected: 'lf'|'crlf'|null): Uint8Array {
  if(text.includes('\r') || text.includes('\0')) throw new AppError('INVALID_ENCODING','The editor buffer must contain normalized UTF-8 text.');
  if(eol==='mixed'&&!selected) throw new AppError('SAVE_FAILED','Choose LF or CRLF before saving a modified mixed-newline file.');
  const style=selected || (eol==='crlf'?'crlf':'lf');
  const raw=(bom?'\ufeff':'')+(style==='crlf'?text.replace(/\n/g,'\r\n'):text);
  const bytes=new TextEncoder().encode(raw);
  if(bytes.length>MAX_DOCUMENT_BYTES)throw new AppError('FILE_TOO_LARGE','The encoded document exceeds 10 MiB. Save was not started.');
  return bytes;
}
export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest=await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer);
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
}
export function formatError(e: unknown): string {
  if(e instanceof AppError)return `${e.code}: ${e.message}`;
  if(e && typeof e==='object' && 'name' in e && e.name==='AbortError')return 'CANCELLED';
  return 'Operation failed. Your unsaved document is still available.';
}
export function isCancelled(e: unknown): boolean {
  return e instanceof AppError&&e.code==='CANCELLED' || !!(e&&typeof e==='object'&&'name' in e&&e.name==='AbortError');
}
