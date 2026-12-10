'use client';
import './glows.css';
import React, {useEffect, useRef, useState, type ReactNode} from 'react';
import {NotificationCard, InfoCard, InfoPanel, type NotificationTone} from './notification-card';
import SpecializedToasts from './specialized';
import {basePath} from '../../lib/site';
const tones: NotificationTone[]=['neutral','success','error','warning','info'];
const toastTypes={
 'notification-pill':'Notification pill',
 'inline-action':'Inline action toast',
 'dual-action':'Dual action toast',
 'dismissible-panel':'Dismissible panel',
} as const;
type ToastType=keyof typeof toastTypes;
function previewTitle(type:ToastType,tone:NotificationTone){
 return <span id={`toast-${tone}-${type}`} data-toast-type={type}>{toastTypes[type]}</span>;
}
function ResettablePreview({label,children}:{label:string;children:(dismiss:()=>void)=>ReactNode}){
 const [closed,setClosed]=useState(false);
 const reset=useRef<HTMLButtonElement>(null);
 const content=useRef<HTMLDivElement>(null);
 const wasClosed=useRef(closed);
 useEffect(()=>{
  if(wasClosed.current===closed)return;
  wasClosed.current=closed;
  if(closed)reset.current?.focus();
  else content.current?.querySelector<HTMLElement>('button')?.focus();
 },[closed]);
 return closed?<button ref={reset} type="button" className="min-h-(--docs-target-size) min-w-(--docs-target-size)" onClick={()=>setClosed(false)}>{label}</button>:<div ref={content} className="contents">{children(()=>setClosed(true))}</div>;
}
export default function ToastAlternatives(){
 const [message,setMessage]=useState('');
 const action={label:'Continue',appearance:'badge' as const,onClick:()=>setMessage('Demo action selected')};
 return <section className="not-prose px-6" aria-label="Monorepo toast alternatives">
 <p>Feedback questions are in <a href={`${basePath}/docs/components/feedback-block/`}>Feedback Block</a>.</p><SpecializedToasts/><h2>App and mobile alternatives</h2><p>Toast presentations include: notification, info card, info panel, trend, and payout. Feedback questions now live in Feedback Block. Mobile call sites and states are included; these previews use web renderers.</p>
 <div style={{display:'grid',gap:32}}>{tones.map(tone=><section key={tone}><h3>{tone}</h3><div style={{display:'grid',gap:20,justifyItems:'start',paddingBlock:24}}>
 <NotificationCard tone={tone} title={previewTitle('notification-pill',tone)} description="Short outcome or confirmation" onClick={()=>setMessage(`${tone} pill selected`)}/>
 <InfoCard tone={tone} title={previewTitle('inline-action',tone)} action={action} onClose={()=>setMessage('Demo close selected')}/>
 <ResettablePreview label="Reset two-action preview">{dismiss=><InfoCard tone={tone} title={previewTitle('dual-action',tone)} description="Choose how to proceed." action={{...action,appearance:'solid'}} secondaryAction={{label:'Close',onClick:dismiss}}/>}</ResettablePreview>
 <ResettablePreview label="Reset multiline preview">{dismiss=><InfoPanel tone={tone} title={previewTitle('dismissible-panel',tone)} description="A longer explanation that stays visible until dismissed." onClose={dismiss}/>}</ResettablePreview>
 </div></section>)}</div><p role="status">{message}</p>
 </section>;
}
