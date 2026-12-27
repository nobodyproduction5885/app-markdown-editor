import * as React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import {MarkdownPre} from '../components/CodePanel';
export function MarkdownEngine({text,onLink,Image,Link}:{text:string;onLink:(url:string)=>void;Image:React.ComponentType<{src?:string;alt?:string}>;Link:React.ComponentType<{href?:string;children:React.ReactNode;onLink:(url:string)=>void}>}){
 const slugs=new Map<string,number>();
 const plain=(nodes:React.ReactNode):string=>React.Children.toArray(nodes).map(node=>typeof node==='string'||typeof node==='number'?String(node):React.isValidElement<{children?:React.ReactNode}>(node)?plain(node.props.children):'').join('');
 const heading=(tag:string,children:React.ReactNode)=>{
 const base=plain(children).toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').trim().replace(/\s+/g,'-')||'section';
 const count=slugs.get(base)||0;slugs.set(base,count+1);return React.createElement(tag,{id:base+(count?'-'+count:'')},children);
 };
 return <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]} urlTransform={url=>url}
 components={{pre:({children})=><MarkdownPre>{children}</MarkdownPre>,h1:({children})=>heading('h1',children),h2:({children})=>heading('h2',children),h3:({children})=>heading('h3',children),h4:({children})=>heading('h4',children),h5:({children})=>heading('h5',children),h6:({children})=>heading('h6',children),a:({href,children})=><Link href={href} onLink={onLink}>{children}</Link>,img:({src,alt})=><Image src={typeof src==='string'?src:undefined} alt={alt}/>,input:({checked})=><input type="checkbox" checked={!!checked} disabled aria-label={checked?'Completed task':'Incomplete task'}/>}}>{text}</ReactMarkdown>;
}
