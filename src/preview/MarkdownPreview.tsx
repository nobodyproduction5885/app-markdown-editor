import * as React from 'react';
import {MarkdownEngine} from '@app/markdown-engine';
import type {Bridge} from '../document/types';
import {MAX_IMAGES,MAX_IMAGE_TOTAL,MAX_IMAGE_BYTES} from '../document/format';
import {relativeImage,externalUrl,anchorTarget} from './policy';
interface AssetContext {handle:string;bridge:Bridge;count:number;bytes:number;cache:Map<string,Promise<{url:string}|{error:string}>>;urls:Set<string>;alive:boolean}
const Assets=React.createContext<AssetContext|null>(null);
export function SafeImage({src,alt}:{src?:string;alt?:string}){
 const ctx=React.useContext(Assets);const [result,setResult]=React.useState<{url:string}|{error:string}>({error:'Loading local image…'});
 React.useEffect(()=>{let alive=true;const ref=relativeImage(src||'');
 if(!ctx||!ref){setResult({error:'Image blocked — only local raster images are allowed.'});return;}
 let request=ctx.cache.get(ref);
 if(!request){
 if(ctx.count>=MAX_IMAGES){setResult({error:'Image limit reached (32).'});return;}
 ctx.count++;
 request=ctx.bridge.asset(ctx.handle,ref).then(asset=>{
 if(!ctx.alive)return {error:'Document closed.'};
 if(!['image/png','image/jpeg','image/gif','image/webp'].includes(asset.mime)||asset.bytes.length>MAX_IMAGE_BYTES||ctx.bytes+asset.bytes.length>MAX_IMAGE_TOTAL)return {error:'Image exceeds the preview limits.'};
 ctx.bytes+=asset.bytes.length;
 const url=URL.createObjectURL(new Blob([new Uint8Array(asset.bytes)],{type:asset.mime}));ctx.urls.add(url);return {url};
 }).catch(()=>({error:ctx.bridge.kind==='browser'?'Local images require the desktop edition.':'Image unavailable or outside the document folder.'}));ctx.cache.set(ref,request);
 }
 request.then(r=>{if(alive)setResult(r);});return()=>{alive=false;};
 },[ctx,src]);
 return 'url' in result?<img src={result.url} alt={alt||''} loading="lazy" referrerPolicy="no-referrer"/>:<span className="image-placeholder" role="img" aria-label={alt||'Unavailable image'}>{alt&&<strong>{alt} · </strong>}{result.error}</span>;
}
export function SafeLink({href,children,onLink}:{href?:string;children:React.ReactNode;onLink:(url:string)=>void}){
 const anchor=anchorTarget(href||'');const url=externalUrl(href||'');
 if(anchor!==null)return <a href={'#'+encodeURIComponent(anchor)} onClick={e=>{e.preventDefault();document.getElementById(anchor)?.scrollIntoView({block:'start',behavior:'instant'});}}>{children}</a>;
 if(url)return <a href="#external-link" title={url} onClick={e=>{e.preventDefault();onLink(url);}}>{children}</a>;
 return <span className="blocked-link" title={'Not opened: '+(href||'unsupported link')}>{children}</span>;
}
export function MarkdownPreview({text,handle,bridge,onLink,fontSize,visible,resourceKey}:{text:string;handle:string;bridge:Bridge;onLink:(s:string)=>void;fontSize:number;visible:boolean;resourceKey:string}){
 const context=React.useMemo<AssetContext>(()=>({handle,bridge,count:0,bytes:0,cache:new Map(),urls:new Set(),alive:true}),[handle,bridge,resourceKey]);
 React.useEffect(()=>()=>{context.alive=false;for(const url of context.urls)URL.revokeObjectURL(url);},[context]);
 // Leave the pane mounted so its scroll position survives swaps; parse only the visible preview.
 const lastText=React.useRef(text);if(visible)lastText.current=text;
 return <div className="preview-pane" hidden={!visible}><article className="markdown-body" style={{fontSize}} aria-label="Markdown preview"><Assets.Provider value={context}>
 {lastText.current?<MarkdownEngine text={lastText.current} onLink={onLink} Image={SafeImage} Link={SafeLink}/>:<div className="empty-document"><h2>Your document is empty.</h2><p>Switch to Markdown to start writing.</p></div>}
 </Assets.Provider></article></div>;
}
