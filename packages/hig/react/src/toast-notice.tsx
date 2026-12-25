"use client";
import { CircleCheck } from '@bloxwap/icons/react/circle-check';
import { CircleX } from '@bloxwap/icons/react/circle-x';
import { Info } from '@bloxwap/icons/react/info';
import { TriangleAlert } from '@bloxwap/icons/react/triangle-alert';
import { X } from '@bloxwap/icons/react/x';
import React from 'react';
export interface Notice {id:string;message:string;severity:'info'|'success'|'warning'|'error';action?:React.ReactNode}
export const noticeSymbol={info:Info,success:CircleCheck,warning:TriangleAlert,error:CircleX};
export type ToastNoticeAccent='up'|'down';
const ToastAccentContext=/* @__PURE__ */ React.createContext<'primary'|'secondary'>('primary');
export interface ToastNoticeProps {
 message:React.ReactNode;
 /** A second line under the message, smaller and muted. With one the capsule keeps a fixed corner radius, not a full pill. */
 description?:React.ReactNode;
 severity?:Notice['severity'];
 /** The primary action, usually a `ToastAction`: inline before the close control, or in the action row of a stacked notice. */
 action?:React.ReactNode;
 /** A second, quieter action beside the primary one; the notice is then stacked. */
 secondaryAction?:React.ReactNode;
 /** Replaces the severity symbol in the tile (a spinner, a clock, a coin logo); `null` draws no tile. */
 icon?:React.ReactNode;
 /** Takes the market direction's colour (`up`, `down`) for the border, glow and tile instead of the severity's. */
 accent?:ToastNoticeAccent;
 /** `stacked` moves the actions to a full-width row under the message. Default `inline`. */
 layout?:'inline'|'stacked';
 /** Makes the tile and message one button. */
 onPress?:()=>void;
 /** Accessible name of the `onPress` button. */
 pressName?:string;
 /** Accessible name of the close button. */
 dismissName?:string;
 /** Omit for a notice the host closes itself; the close button is then not drawn. */
 onDismiss?:()=>void;
}
/**
 * One notice: a pill with a border and glow in its accent (the severity's colour, or the market
 * direction's), the symbol in a tinted tile, the message with an optional muted description, the
 * actions as tinted pills and the close control on the trailing edge. A longer notice or one with
 * two actions stacks its actions under the message. Shared by `Toast` and the Sonner-backed
 * `toast()`; it announces nothing itself.
 */
export function ToastNotice({message,description,severity='info',action,secondaryAction,icon,accent,layout='inline',onPress,pressName,dismissName,onDismiss}:ToastNoticeProps){
 const Symbol=noticeSymbol[severity]??Info;
 const described=description!=null&&description!==false&&description!=='';
 const stacked=layout==='stacked'||secondaryAction!=null;
 const tile=icon===null?null:<span className='hig-toast-tile' aria-hidden='true'>{icon??<Symbol size={20} className='hig-toast-icon'/>}</span>;
 const text=<span className='hig-toast-message'>{message}{described&&<span className='hig-toast-description'>{description}</span>}</span>;
 const lead=onPress?<button type='button' className='hig-toast-body' aria-label={pressName} onClick={onPress}>{tile}{text}</button>:<>{tile}{text}</>;
 const close=onDismiss&&<button type='button' className='hig-toast-close' aria-label={dismissName} onClick={onDismiss}><X size={20}/></button>;
 const frame={className:'hig-toast-item','data-severity':severity,'data-accent':accent,'data-described':described?'':undefined,'data-layout':stacked?'stacked':undefined};
 if(stacked)return <div {...frame}><div className='hig-toast-row'>{lead}{close}</div>{(action||secondaryAction)&&<div className='hig-toast-actions' data-count={action&&secondaryAction?2:1}>{action}<ToastAccentContext.Provider value='secondary'>{secondaryAction}</ToastAccentContext.Provider></div>}</div>;
 return <div {...frame}>{lead}{action}{close}</div>;
}
/** A toast's action as a tinted pill in the notice's accent (muted as a secondary action). Its press is the caller's: dismiss the notice in it if it should go. */
export function ToastAction({children,icon,onClick,...props}:React.ButtonHTMLAttributes<HTMLButtonElement>&{/** Drawn before the label, hidden from assistive technology. */icon?:React.ReactNode}){
 const rank=React.useContext(ToastAccentContext);
 return <button type='button' {...props} className={['hig-toast-action',props.className].filter(Boolean).join(' ')} data-rank={rank} onClick={onClick}>{icon&&<span aria-hidden='true' className='hig-toast-action-icon'>{icon}</span>}{children}</button>;
}
