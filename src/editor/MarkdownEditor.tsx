import * as React from 'react';
import {Compartment,EditorState} from '@codemirror/state';
import {EditorView,keymap,lineNumbers,drawSelection,highlightActiveLine} from '@codemirror/view';
import {defaultKeymap,history,historyKeymap,indentWithTab} from '@codemirror/commands';
import {searchKeymap,highlightSelectionMatches} from '@codemirror/search';
import {markdown} from '@codemirror/lang-markdown';
import {markdownSyntaxHighlighting} from './syntaxHighlighting';
import type {Settings} from '../document/types';
import {MAX_DOCUMENT_BYTES} from '../document/format';
interface Props {value:string;onChange:(s:string)=>void;settings:Settings;visible:boolean;busy:boolean;onLimit:()=>void}
export function MarkdownEditor({value,onChange,settings,visible,busy,onLimit}:Props){
 const host=React.useRef<HTMLDivElement>(null);const view=React.useRef<EditorView|null>(null);
 const callback=React.useRef(onChange);callback.current=onChange;
 const limit=React.useRef(onLimit);limit.current=onLimit;
 const config=React.useRef(new Compartment());const readOnly=React.useRef(new Compartment());
 // CodeMirror needs a dark theme *facet* as well as CSS tokens. Keep the
 // EditorView mounted so changing appearance preserves cursor and undo history.
 const [systemDark,setSystemDark]=React.useState(()=>window.matchMedia?.('(prefers-color-scheme: dark)')?.matches??false);
 React.useEffect(()=>{
  const media=window.matchMedia?.('(prefers-color-scheme: dark)');
  if(!media)return;
  const onChange=()=>setSystemDark(media.matches);
  media.addEventListener('change',onChange);
  onChange();
  return()=>media.removeEventListener('change',onChange);
 },[]);
 const dark=settings.theme==='dark'||(settings.theme==='system'&&systemDark);
 const appearance=()=>[settings.wordWrap?EditorView.lineWrapping:[],settings.lineNumbers?lineNumbers():[],EditorState.tabSize.of(settings.tabSize),
 EditorView.theme({
 '&':{fontSize:settings.editorFontSizePx+'px',backgroundColor:'var(--bg)',color:'var(--text)'},
 '.cm-content':{fontFamily:'Consolas, "Cascadia Code", ui-monospace, monospace',lineHeight:'1.75',padding:'30px 0'},
 '.cm-line':{padding:'0 32px'},
 '.cm-scroller':{overflow:'auto'},
 '.cm-gutters':{backgroundColor:'var(--subtle)',color:'var(--muted)',border:'0'},
 '.cm-activeLine':{backgroundColor:'var(--active-line)'},
 '.cm-activeLineGutter':{backgroundColor:'var(--hover)',color:'var(--text)'},
 '.cm-panels':{backgroundColor:'var(--subtle)',color:'var(--text)',borderColor:'var(--line)'},
 '.cm-panels .cm-textfield':{backgroundColor:'var(--bg)',color:'var(--text)',borderColor:'var(--line)'},
 '.cm-panels .cm-button':{backgroundColor:'var(--bg)',color:'var(--text)',borderColor:'var(--line)'},
 '.cm-searchMatch':{backgroundColor:'var(--selection)',color:'var(--text)'},
 '.cm-searchMatch.cm-searchMatch-selected':{backgroundColor:'var(--hover)',outline:'1px solid var(--accent)'},
 '&.cm-focused':{outline:'none'},'.cm-cursor':{borderLeftColor:'var(--text)'},
 '.cm-selectionBackground':{backgroundColor:'var(--selection) !important'}
 },{dark})];
 React.useLayoutEffect(()=>{
 if(!host.current)return;
 const v=new EditorView({parent:host.current,state:EditorState.create({doc:value,extensions:[
 markdown(),history(),drawSelection(),highlightActiveLine(),markdownSyntaxHighlighting,highlightSelectionMatches(),
 keymap.of([...defaultKeymap,...historyKeymap,...searchKeymap,indentWithTab]),
 EditorView.contentAttributes.of({'aria-label':'Markdown source','spellcheck':'false'}),
 EditorState.changeFilter.of(tr=>{if(!tr.docChanged)return true;const valid=new TextEncoder().encode(tr.newDoc.toString()).length<=MAX_DOCUMENT_BYTES;if(!valid)queueMicrotask(()=>limit.current());return valid;}),
 config.current.of(appearance()),readOnly.current.of(EditorState.readOnly.of(busy)),
 EditorView.updateListener.of(update=>{if(update.docChanged)callback.current(update.state.doc.toString());}),
 ]})});view.current=v;
 return()=>{v.destroy();view.current=null;};
 // A document-key remount initializes a different document. View swaps never remount this component.
 },[]);
 React.useEffect(()=>{view.current?.dispatch({effects:config.current.reconfigure(appearance())});},[settings,systemDark]);
 React.useEffect(()=>{view.current?.dispatch({effects:readOnly.current.reconfigure(EditorState.readOnly.of(busy))});},[busy]);
 React.useEffect(()=>{if(visible){view.current?.requestMeasure();view.current?.focus();}},[visible]);
 return <div className="source-pane" hidden={!visible} ref={host}/>;
}
