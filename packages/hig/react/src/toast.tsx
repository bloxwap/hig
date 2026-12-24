"use client";
import React,{useEffect,useRef,useState} from 'react';
import {Toaster as SonnerToaster,toast as sonner,type ToasterProps} from 'sonner';
import * as en from '@bloxwap/hig/contracts/messages';
import {TOAST_DURATION,TOAST_GAP,TOAST_MOTION,TOAST_NARROW_OFFSET,TOAST_OFFSET,TOAST_VISIBLE,toastDuration,toastEdge,toastLead,type ToastBaseOptions,type ToastCall,type ToastId,type ToastPosition,type ToastSeverity} from '@bloxwap/hig/contracts/toast';
import {useHIG} from './provider.js';
import {ToastNotice} from './toast-notice.js';
export {ToastAction} from './toast-notice.js';
import {registerNotifier} from './notify.js';
export type {ToasterProps} from 'sonner';
export type {ToastAccent,ToastBaseOptions,ToastCall,ToastId,ToastLayout,ToastPosition,ToastSeverity,ToastSwipeDirection} from '@bloxwap/hig/contracts/toast';
const edges=['top','right','bottom','left'] as const;
/** A number, for every edge or for one named edge, is a distance added to that edge's safe-area inset, as the native host places its stack; an edge left out keeps the default. A string is the host's own CSS and reaches Sonner untouched. */
const inset=(offset:ToasterProps['offset'],fallback:number):ToasterProps['offset']=>typeof offset==='string'?offset:Object.fromEntries(edges.map(edge=>{const value=typeof offset==='object'?offset[edge]:offset;return [edge,typeof value==='string'?value:`calc(env(safe-area-inset-${edge}, 0px) + ${value??fallback}px)`];}));
/** The Sonner host (`toasterId`) that holds the pinned notice. `toast()` names it for a `pinned` notice; a host that calls Sonner itself, to draw its own content, pins a notice by naming it too. */
export const PINNED_TOASTER='hig-pinned';
/**
 * Sonner's host for transient HIG notices. Mount once near the app root, inside HIGProvider. It shares its defaults with the
 * native `Toaster` (`@bloxwap/hig/contracts/toast`): three visible notices, a 14px gap, four seconds, and offsets that clear
 * the safe area. Any Sonner prop overrides them. As on native, `offset` places the stack at every window width: Sonner's
 * `mobileOffset`, for windows under 600px, takes `offset` unless it is given itself, and an edge neither names keeps the
 * narrow default.
 *
 * A `pinned` notice is held by a second Sonner host at the same edge, one notice deep, and the stack starts past it: the
 * pinned notice stays in full view while other notices come and go, as on native. The newest pinned notice is the one in
 * view; an earlier one waits behind it.
 */
export function Toaster({offset,mobileOffset,style,...props}:ToasterProps){const {direction,messages,reducedMotion}=useHIG();
 // While mounted, HIG components that report a result (InstallCommand) raise it here instead of inline.
 useEffect(()=>registerNotifier(toast),[]);
 const gap=props.gap??TOAST_GAP,lift=toastEdge((props.position??'bottom-center') as ToastPosition).lift,name=messages.notifications??en.notifications;
 // Sonner publishes the height of a host's front notice on its list, and takes it away the moment that notice starts to leave: the stack follows the pinned notice in and out with nothing measured here.
 const pin=useRef<HTMLElement>(null),[lead,setLead]=useState(0);
 useEffect(()=>{const host=pin.current;if(!host||typeof MutationObserver==='undefined')return;
  const read=()=>{const height=parseFloat(host.querySelector<HTMLElement>('[data-sonner-toaster]')?.style.getPropertyValue('--front-toast-height')??'')||0;setLead(toastLead(height,gap));};
  const observer=new MutationObserver(read);observer.observe(host,{childList:true,subtree:true,attributes:true,attributeFilter:['style']});read();
  return()=>observer.disconnect();},[gap]);
 const shared:ToasterProps={position:'bottom-center',theme:'dark',dir:direction,visibleToasts:TOAST_VISIBLE,gap:TOAST_GAP,duration:TOAST_DURATION,containerAriaLabel:name,offset:inset(offset,TOAST_OFFSET),mobileOffset:inset(mobileOffset??offset,TOAST_NARROW_OFFSET),...props};
 // `translate` moves the whole stack without touching the `transform` Sonner centres and lifts it with. The pinned host comes second, so a notice entering or leaving the stack passes behind the pinned one. It has no hotkey of its own, which also keeps the two regions' names apart.
 return <><SonnerToaster {...shared} style={{...style,translate:`0 ${lift*lead}px`,transition:reducedMotion?'none':`transform ${TOAST_MOTION.duration}ms ease, translate ${TOAST_MOTION.duration}ms ease`}}/><SonnerToaster {...shared} ref={pin} id={PINNED_TOASTER} visibleToasts={1} expand={false} hotkey={[]} customAriaLabel={name} style={style}/></>;}
export interface ToastOptions extends ToastBaseOptions {/** The primary action, usually a `ToastAction` pill: before the close button, or in the action row of a stacked notice. */action?:React.ReactNode;/** A second, quieter action; the notice is then stacked. */secondaryAction?:React.ReactNode;/** Replaces the severity symbol in the tile (a spinner, a clock, a coin logo); `null` draws no tile. */icon?:React.ReactNode;/** Drawn in place of the message text (a live countdown, a figure in a numeric face); `message` stays what is announced and what names the close button. */messageNode?:React.ReactNode}
/** The capsule as Sonner draws it: inside the Toaster's tree, so the close button's name comes from the provider's translation. */
function Raised({message,options,onClose}:{message:string;options:ToastOptions;onClose:()=>void}){const {messages}=useHIG();
 return <ToastNotice message={options.messageNode??message} description={options.description} severity={options.severity??'info'} action={options.action} secondaryAction={options.secondaryAction} icon={options.icon} accent={options.accent} layout={options.layout} onPress={options.onPress} pressName={options.pressName} dismissName={options.dismissName??(messages.dismissNotice??en.dismissNotice)(message,messages.dismiss??en.dismiss)} onDismiss={()=>{options.onClose?.();onClose();}}/>;}
function raise(message:string,options:ToastOptions={}):ToastId{const {duration,id,pinned,onDismiss,onAutoClose}=options;
 return sonner.custom(current=><Raised message={message} options={options} onClose={()=>sonner.dismiss(current)}/>,{duration:toastDuration(duration),id,toasterId:pinned?PINNED_TOASTER:undefined,onDismiss:onDismiss&&(()=>onDismiss()),onAutoClose:onAutoClose&&(()=>onAutoClose())});
}
/** Dismisses one notice by id, or every notice when the id is omitted. */
export function dismissToast(id?:ToastId):void{sonner.dismiss(id);}
const as=(severity:ToastSeverity)=>(message:string,options?:Omit<ToastOptions,'severity'>):ToastId=>raise(message,{...options,severity});
/**
 * Raises a transient HIG capsule through Sonner and returns its id. Needs a mounted `Toaster` (or the host's own Sonner
 * `Toaster`). `toast.success`, `toast.error`, `toast.warning` and `toast.info` set the severity; `toast.dismiss` is
 * `dismissToast`. The same call, options and names work in `@bloxwap/hig/native/toast`.
 */
export const toast:ToastCall<ToastOptions>=/* @__PURE__ */ Object.assign(raise,{success:as('success'),error:as('error'),warning:as('warning'),info:as('info'),dismiss:dismissToast});
