import * as React from 'react';
import type {Settings} from '../document/types';
import {Dialog} from './Dialog';
export function Preferences({settings,onSave,onClose}:{settings:Settings;onSave:(s:Settings)=>Promise<boolean>;onClose:()=>void}){
 const [draft,setDraft]=React.useState(settings);const [saving,setSaving]=React.useState(false);const [saveFailed,setSaveFailed]=React.useState(false);
 const set=<K extends keyof Settings>(key:K,value:Settings[K])=>setDraft(s=>({...s,[key]:value}));
 return <Dialog title="Preferences" onCancel={onClose} footer={<><button autoFocus onClick={onClose}>Cancel</button><button className="primary" disabled={saving} onClick={async()=>{setSaving(true);setSaveFailed(false);try{if(await onSave(draft))onClose();else setSaveFailed(true);}finally{setSaving(false);}}}>Save preferences</button></>}>
 <div className="settings-grid">
 <label>Appearance<select value={draft.theme} onChange={e=>set('theme',e.target.value as Settings['theme'])}><option value="system">Follow system</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
 <label>Open documents in<select value={draft.defaultView} onChange={e=>set('defaultView',e.target.value as Settings['defaultView'])}><option value="preview">Preview</option><option value="markdown">Markdown</option></select></label>
 <label>Editor font size<input type="number" min="11" max="24" value={draft.editorFontSizePx} onChange={e=>set('editorFontSizePx',Number(e.target.value))}/></label>
 <label>Preview font size<input type="number" min="12" max="28" value={draft.previewFontSizePx} onChange={e=>set('previewFontSizePx',Number(e.target.value))}/></label>
 <label>Tab width<select value={draft.tabSize} onChange={e=>set('tabSize',Number(e.target.value) as 2|4)}><option value="2">2 spaces</option><option value="4">4 spaces</option></select></label>
 </div>
 <div className="check-settings">{([['wordWrap','Wrap long lines'],['lineNumbers','Show line numbers'],['recoveryEnabled','Keep separate local recovery copies'],['confirmExternalLinks','Confirm before opening external links']] as const).map(([k,label])=><label key={k}><input type="checkbox" checked={draft[k]} onChange={e=>set(k,e.target.checked)}/>{label}</label>)}</div>
 {saveFailed&&<p role="alert" className="message error">Preferences were not saved. Review the reported error and try again.</p>}
 <p className="fineprint">Recovery copies stay on this device. They never automatically overwrite your Markdown file. Turning recovery off does not delete existing copies.</p>
 </Dialog>;
}
