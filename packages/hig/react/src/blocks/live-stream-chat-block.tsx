"use client";
import { X } from '@bloxwap/icons/react/x';
import React,{useLayoutEffect,useRef} from 'react';
import * as en from '@bloxwap/hig/contracts/messages';
import {chatFollowSlack,type LiveStreamChatBlockProps,type LiveStreamChatMessage} from '@bloxwap/hig/contracts/live-stream';
export type {LiveStreamChatBlockProps,LiveStreamChatMessage,LiveStreamPlatform} from '@bloxwap/hig/contracts/live-stream';
export {platformColors,platformIcons,platformMarks} from '@bloxwap/hig/contracts/live-stream';
import {useMessageOverrides} from '../provider.js';
import {IconButton} from '../button.js';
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
 const overrides=useMessageOverrides();
 const log=useRef<HTMLDivElement>(null),following=useRef(true);
 // A new line keeps the newest in view unless the reader scrolled back to read earlier ones.
 useLayoutEffect(()=>{const node=log.current;if(node&&following.current)node.scrollTop=node.scrollHeight;},[messages]);
 return <section className='hig-live-chat'>
  <ScreenHeader title={title} headingId={headingId} action={onClose&&<IconButton intent='ghost' label={overrides.close??en.close} onClick={onClose}><X className='hig-swap-icon' size={20}/></IconButton>}/>
  {messages.length===0&&<p className='hig-settings-description'>{emptyLabel}</p>}
  {/* The log is the scroller; the list inside keeps its list semantics, which a log role on the list itself would replace. */}
  <div ref={log} className='hig-live-chat-log' role='log' aria-label={title} hidden={messages.length===0}
   onScroll={event=>{const node=event.currentTarget;following.current=node.scrollHeight-node.scrollTop-node.clientHeight<=chatFollowSlack;}}>
  <ol className='hig-live-chat-list'>
   {messages.map(message=><ChatMessageRow key={message.id} message={message}/>)}
  </ol>
  </div>
 </section>;
}
