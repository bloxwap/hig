"use client";
import { X } from '@bloxwap/icons/react/x';
import React,{useLayoutEffect,useRef,useState} from 'react';
import * as en from '@bloxwap/hig/contracts/messages';
import {chatFollowSlack,type LiveStreamChatBlockProps,type LiveStreamChatMessage} from '@bloxwap/hig/contracts/live-stream';
export type {LiveStreamChatBlockProps,LiveStreamChatMessage,LiveStreamPlatform} from '@bloxwap/hig/contracts/live-stream';
export {platformColors,platformIcons,platformMarks} from '@bloxwap/hig/contracts/live-stream';
import {useMessageOverrides,useReducedMotion} from '../provider.js';
import {Button,IconButton} from '../button.js';
import {ChatAvatar,SourceBadge} from './live-stream-platform.js';
import {ScreenHeader} from './screen-header.js';
const ChatMessageRow=/* @__PURE__ */ React.memo(function ChatMessageRow({message}:{message:LiveStreamChatMessage}){
 return <li className='hig-live-chat-message'>
  <ChatAvatar message={message}/>
  <div className='hig-live-chat-body'>
   <div className='hig-live-chat-meta'><span className='hig-live-chat-name'>{message.username}</span><SourceBadge message={message}/></div>
   <p className='hig-live-chat-text'>{message.text}</p>
  </div>
 </li>;
});
export function LiveStreamChatBlock({title,messages,emptyLabel,onClose,headingId}:LiveStreamChatBlockProps){
 const overrides=useMessageOverrides(),reducedMotion=useReducedMotion();
 const log=useRef<HTMLDivElement>(null),following=useRef(true),gliding=useRef(false);
 // Scrolled back from the newest line: Scroll to bottom shows across the foot of the block.
 const [away,setAway]=useState(false);
 // A new line keeps the newest in view unless the reader scrolled back to read earlier ones.
 useLayoutEffect(()=>{const node=log.current;if(node&&following.current)node.scrollTop=node.scrollHeight;},[messages]);
 // Back to the newest line with a glide (a jump under reduced motion); the glide's own scroll
 // events land within the slack at its end, so following resumes there.
 const toBottom=()=>{const node=log.current;if(!node)return;following.current=true;gliding.current=true;setAway(false);node.scrollTo({top:node.scrollHeight,behavior:reducedMotion?'auto':'smooth'});};
 return <section className='hig-live-chat'>
  <ScreenHeader title={title} headingId={headingId} action={onClose&&<IconButton intent='ghost' label={overrides.close??en.close} onClick={onClose}><X className='hig-swap-icon' size={20}/></IconButton>}/>
  {messages.length===0&&<p className='hig-settings-description'>{emptyLabel}</p>}
  {/* The log is the scroller; the list inside keeps its list semantics, which a log role on the list itself would replace. */}
  <div ref={log} className='hig-live-chat-log' role='log' aria-label={title} hidden={messages.length===0}
   // A glide back down passes through scrolled-back offsets, so until it reaches the end only the
   // reader's own wheel, touch or key ends it.
   onWheel={()=>{gliding.current=false;}} onTouchStart={()=>{gliding.current=false;}} onKeyDown={()=>{gliding.current=false;}}
   onScroll={event=>{const node=event.currentTarget,end=node.scrollHeight-node.scrollTop-node.clientHeight<=chatFollowSlack;
    if(end)gliding.current=false;else if(gliding.current)return;
    following.current=end;setAway(!end);}}>
  <ol className='hig-live-chat-list'>
   {messages.map(message=><ChatMessageRow key={message.id} message={message}/>)}
  </ol>
  </div>
  {away&&messages.length>0&&<Button intent='secondary' fullWidth onClick={toBottom}>{overrides.scrollToBottom??en.scrollToBottom}</Button>}
 </section>;
}
