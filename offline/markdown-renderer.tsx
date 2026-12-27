import * as React from 'react';
import {lexer} from 'marked';
import {CodePanel} from '../src/components/CodePanel';
interface Token {type:string;text?:string;raw?:string;tokens?:Token[];depth?:number;href?:string;title?:string;lang?:string;ordered?:boolean;start?:number;items?:Token[];task?:boolean;checked?:boolean;header?:{text:string;tokens:Token[]}[];rows?:{text:string;tokens:Token[]}[][];align?:('left'|'right'|'center'|null)[]}
interface Props {text:string;onLink:(s:string)=>void;Image:React.ComponentType<{src?:string;alt?:string}>;Link:React.ComponentType<{href?:string;children:React.ReactNode;onLink:(s:string)=>void}>}
function entities(s:string){const named:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:'\u00a0',copy:'©',reg:'®',mdash:'—',ndash:'–',hellip:'…'};return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(all,n:string)=>{
 if(n[0]==='#'){const value=n[1].toLowerCase()==='x'?parseInt(n.slice(2),16):parseInt(n.slice(1),10);return value>0&&value<=0x10ffff&&!(value>=0xd800&&value<=0xdfff)?String.fromCodePoint(value):'�';}return named[n]??all;});}
/** Companion-only renderer. Real Marked tokens become an explicit React allowlist, never HTML. */
export function MarkdownEngine({text,onLink,Image,Link}:Props){
 const tokens=React.useMemo(()=>lexer(text,{gfm:true,breaks:false}) as Token[],[text]);
 const slugs=new Map<string,number>();
 function slug(value:string){const base=entities(value).toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').trim().replace(/\s+/g,'-')||'section';const count=slugs.get(base)||0;slugs.set(base,count+1);return base+(count?'-'+count:'');}
 function render(items:Token[]|undefined):React.ReactNode{return (items||[]).map((t,i)=>{
 const child=t.tokens?render(t.tokens):entities(t.text||'');
 switch(t.type){
 case 'space':case 'html':case 'def':return null;
 case 'heading':return React.createElement('h'+Math.min(6,Math.max(1,t.depth||1)),{key:i,id:slug(t.text||'')},child);
 case 'paragraph':return <p key={i}>{child}</p>;
 case 'text':case 'escape':return <React.Fragment key={i}>{child}</React.Fragment>;
 case 'strong':return <strong key={i}>{child}</strong>;
 case 'em':return <em key={i}>{child}</em>;
 case 'del':return <del key={i}>{child}</del>;
 case 'codespan':return <code key={i}>{entities(t.text||'')}</code>;
 case 'code':return <CodePanel key={i} source={t.text||''} language={t.lang||'text'}/>;
 case 'br':return <br key={i}/>;
 case 'hr':return <hr key={i}/>;
 case 'blockquote':return <blockquote key={i}>{child}</blockquote>;
 case 'link':return <Link key={i} href={t.href} onLink={onLink}>{child}</Link>;
 case 'image':return <Image key={i} src={t.href} alt={entities(t.text||'')}/>;
 case 'list':{const children=(t.items||[]).map((item,j)=><li key={j} className={item.task?'task-item':undefined}>{item.task&&<input type="checkbox" disabled checked={!!item.checked} aria-label={item.checked?'Completed task':'Incomplete task'}/>} {render(item.tokens)}</li>);return t.ordered?<ol key={i} start={t.start}>{children}</ol>:<ul key={i}>{children}</ul>;}
 case 'table':return <table key={i}><thead><tr>{(t.header||[]).map((cell,j)=><th key={j} style={{textAlign:t.align?.[j]||'left'}}>{render(cell.tokens)}</th>)}</tr></thead><tbody>{(t.rows||[]).map((row,j)=><tr key={j}>{row.map((cell,k)=><td key={k} style={{textAlign:t.align?.[k]||'left'}}>{render(cell.tokens)}</td>)}</tr>)}</tbody></table>;
 default:return <React.Fragment key={i}>{entities(t.text||'')}</React.Fragment>;
 }
 });}
 return <>{render(tokens)}</>;
}
