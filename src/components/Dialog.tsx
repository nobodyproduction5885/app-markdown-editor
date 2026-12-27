import * as React from 'react';
import type {Decision} from '../document/types';
export function Dialog({title,children,onCancel,footer}:{title:string;children:React.ReactNode;onCancel:()=>void;footer?:React.ReactNode}){
 const ref=React.useRef<HTMLDialogElement>(null);const id=React.useId();
 React.useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);
 return <dialog ref={ref} aria-labelledby={id} onCancel={e=>{e.preventDefault();onCancel();}} className="dialog"><div className="dialog-header"><h2 id={id}>{title}</h2><button className="icon-button" aria-label="Close dialog" onClick={onCancel}>×</button></div><div className="dialog-body">{children}</div>{footer&&<div className="dialog-footer">{footer}</div>}</dialog>;
}
export function DecisionDialog({decision,resolve}:{decision:Decision;resolve:(id:string)=>void}){
 return <Dialog title={decision.title} onCancel={()=>resolve('cancel')} footer={decision.choices.map(c=><button key={c.id} autoFocus={c.id==='cancel'} className={c.danger?'danger':c.id==='cancel'?'secondary':'primary'} onClick={()=>resolve(c.id)}>{c.label}</button>)}><p className="decision-copy">{decision.message}</p></Dialog>;
}
