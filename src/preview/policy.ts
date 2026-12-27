export function externalUrl(value: string): string | null {
  if(!value||/[\u0000-\u0020\u007f]/.test(value)||value.startsWith('//')||value.includes('\\')) return null;
  try {const u=new URL(value);if(!['https:','http:','mailto:'].includes(u.protocol))return null;
    if(u.username||u.password)return null;
    if(u.protocol==='mailto:' && (!u.pathname || /%0[ad]/i.test(value)))return null;
    return u.href;
  }catch{return null;}
}
export function relativeImage(value: string): string | null {
  if(!value||value.length>512||/[\u0000-\u001f\u007f?#:]/.test(value)||value.includes('\\')||value.startsWith('/')) return null;
  let decoded: string;try {decoded=decodeURIComponent(value);}catch{return null;}
  if(/[\u0000-\u001f\u007f?#:\\]/.test(decoded)||decoded.startsWith('/'))return null;
  const parts=decoded.split('/');if(parts.some(x=>x==='..'||x===''))return null;
  if(!/\.(png|jpe?g|gif|webp)$/i.test(decoded))return null;
  return decoded;
}
export function anchorTarget(value:string):string|null {
  if(!value.startsWith('#'))return null;
  try{return decodeURIComponent(value.slice(1));}catch{return null;}
}
