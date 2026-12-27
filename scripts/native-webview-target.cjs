'use strict';

// Match only the app's documented single-page routes on the Rust backend's
// authorized dev and bundled origins. No arbitrary CDP target is accepted.
const roots=[
 {origin:'dev-loopback',address:'http://127.0.0.1:1420',
  pattern:/^http:\/\/127\.0\.0\.1:1420(?:\/|\/index\.html)$/i},
 {origin:'bundled-windows',address:'http://tauri.localhost',
  pattern:/^http:\/\/tauri\.localhost(?:\/|\/index\.html)$/i},
 {origin:'bundled-tauri',address:'tauri://localhost',
  pattern:/^tauri:\/\/localhost(?:\/|\/index\.html)$/i}
];
function nativeMarkdownTarget(rawUrl){
 if(typeof rawUrl!=='string')return null;
 const match=roots.find(x=>x.pattern.test(rawUrl));
 return match?{origin:match.origin,address:match.address}:null;
}
// Never report arbitrary file paths or URL query strings from other CDP
// targets. Only a trusted origin or the scheme is useful diagnostic data.
function safeTargetDescription(rawUrl){
 const target=nativeMarkdownTarget(rawUrl);
 if(target)return {origin:target.origin,allowed:true};
 const match=typeof rawUrl==='string'?/^([a-z][a-z0-9+.-]*):/i.exec(rawUrl):null;
 return {origin:'unrecognized',allowed:false,
  scheme:match?match[1].toLowerCase().slice(0,24):'unknown'};
}
module.exports={nativeMarkdownTarget,safeTargetDescription};
