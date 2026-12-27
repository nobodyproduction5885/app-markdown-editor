import * as React from 'react';
import {tokenizePowerShell} from '../preview/powershellTokens';

function languageLabel(input?:string):{label:string;highlight:boolean}{
 const code=(input||'text').trim().toLowerCase().slice(0,32);
 if(['powershell','ps1','pwsh','psm1','psd1'].includes(code))
  return {label:'PowerShell',highlight:true};
 if(!/^[a-z0-9+#.-]{1,32}$/.test(code))return {label:'Text',highlight:false};
 const known:Record<string,string>={
  js:'JavaScript',javascript:'JavaScript',ts:'TypeScript',typescript:'TypeScript',
  py:'Python',python:'Python',json:'JSON',sh:'Shell',bash:'Bash',
  cs:'C#',csharp:'C#',rust:'Rust',html:'HTML',css:'CSS',sql:'SQL',
  yaml:'YAML',yml:'YAML',text:'Text',txt:'Text'
 };
 return {label:known[code]||code,highlight:false};
}
function CopyIcon(){
 return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
  <rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>
 </svg>;
}
async function copyCode(source:string):Promise<boolean>{
 try{
  if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(source);return true;}
 }catch{
  // file:// browser companions sometimes restrict asynchronous clipboard.
 }
 const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
 const field=document.createElement('textarea');
 field.value=source;field.readOnly=true;field.tabIndex=-1;
 field.setAttribute('aria-hidden','true');
 field.style.cssText='position:fixed;left:-10000px;top:0;opacity:0';
 document.body.append(field);
 try{
  field.focus();field.select();return document.execCommand('copy');
 }catch{return false;}
 finally{
  field.remove();previous?.focus({preventScroll:true});
 }
}
export function CodePanel({source,language}:{source:string;language?:string}){
 const info=React.useMemo(()=>languageLabel(language),[language]);
 const pieces=React.useMemo(()=>info.highlight?tokenizePowerShell(source):null,[info.highlight,source]);
 const [state,setState]=React.useState<'ready'|'copied'|'failed'>('ready');
 const timeout=React.useRef<ReturnType<typeof setTimeout>|null>(null);
 React.useEffect(()=>{
  setState('ready');
  return()=>{if(timeout.current)clearTimeout(timeout.current);};
 },[source]);
 const copy=async()=>{
  if(timeout.current)clearTimeout(timeout.current);
  const success=await copyCode(source);
  setState(success?'copied':'failed');
  timeout.current=setTimeout(()=>setState('ready'),2500);
 };
 const actionText=state==='copied'?'Copied':state==='failed'?'Copy unavailable':'Copy';
 return <div className="md-code-panel" data-language={info.label.toLowerCase()}>
  <div className="md-code-header">
   <div className="md-code-ident"><span className="md-code-language">{info.label}</span><span className="md-code-origin">Markdown Editor</span></div>
   <button type="button" className="md-code-copy" aria-label={'Copy '+info.label+' code'} title="Copy code without Markdown fences" onClick={()=>void copy()}>
    <CopyIcon/><span>{actionText}</span>
   </button>
  </div>
  <pre className="md-code-pre" tabIndex={0} aria-label={info.label+' code block'}>
   <code>{pieces?pieces.map((part,i)=>part.kind?<span className={'md-ps-'+part.kind} key={i}>{part.text}</span>:part.text):source}</code>
  </pre>
  {state==='failed'&&<span className="md-code-error" role="status">Clipboard unavailable. Select the code manually.</span>}
  <span className="md-sr-only" role="status" aria-live="polite">{state==='copied'?'Code copied to clipboard.':''}</span>
 </div>;
}
// Fenced react-markdown nodes render as a pre with one code child. Inline
// code never calls this component and retains its original presentation.
export function MarkdownPre({children}:{children?:React.ReactNode}){
 const code=React.Children.toArray(children).find(child=>React.isValidElement(child)&&child.type==='code');
 if(!React.isValidElement<{className?:string;children?:React.ReactNode}>(code))return <pre>{children}</pre>;
 const child=code.props.children;
 const text=typeof child==='string'?child:
  Array.isArray(child)&&child.every(part=>typeof part==='string')?child.join(''):null;
 if(typeof text!=='string')return <pre>{children}</pre>;
 const language=code.props.className?.match(/(?:^|\s)language-([^\s]+)/)?.[1];
 // react-markdown's generated code element has an extra trailing newline.
 return <CodePanel source={text.replace(/\n$/,'')} language={language}/>;
}
