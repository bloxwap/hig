import React,{useRef,useState} from 'react';
import {chatFollowSlack,type LiveStreamChatBlockProps,type LiveStreamChatMessage} from '@bloxwap/hig/contracts/live-stream';
export type {LiveStreamChatBlockProps,LiveStreamChatMessage,LiveStreamPlatform} from '@bloxwap/hig/contracts/live-stream';
export {platformColors,platformIcons,platformMarks} from '@bloxwap/hig/contracts/live-stream';
import {FlatList,View,type NativeScrollEvent,type NativeSyntheticEvent} from 'react-native';
import {Text} from './surface.js';
import {useColors,useMessageOverrides, resolveMessage,useReducedMotion} from './provider.js';
import * as en from '@bloxwap/hig/contracts/messages';
import {Button,IconButton} from './button.js';
import {CloseIcon} from './icons.js';
import {ChatAvatar,SourceBadge} from './live-stream-platform.js';
import {ScreenHeader} from './screen-header.js';
function ChatLine({message}:{message:LiveStreamChatMessage}){
 return <View style={{flexDirection:'row',gap:12,alignItems:'flex-start'}}>
  <ChatAvatar message={message}/>
  <View style={{flex:1,minWidth:0,gap:2}}>
   <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
    <Text numberOfLines={1} style={{flexShrink:1,fontWeight:'600'}}>{message.username}</Text>
    <SourceBadge message={message}/>
   </View>
   <Text>{message.text}</Text>
  </View>
 </View>;
}
const renderLine=({item}:{item:LiveStreamChatMessage})=><ChatLine message={item}/>;
const lineKey=(message:LiveStreamChatMessage)=>message.id;
const Gap=()=><View style={{height:12}}/>;
export function LiveStreamChatBlock({title,messages,emptyLabel,onClose,headingId}:LiveStreamChatBlockProps){
 const colors=useColors(),t=useMessageOverrides(),reducedMotion=useReducedMotion();
 const list=useRef<FlatList<LiveStreamChatMessage>>(null),following=useRef(true);
 // The list's real content and viewport heights and its offset, as last reported.
 const metrics=useRef({content:0,viewport:0,offset:0});
 // Not at the newest line, for any reason: Scroll to bottom shows across the foot of the block.
 const [away,setAway]=useState(false);
 const gap=()=>{const {content,viewport,offset}=metrics.current;return content-offset-viewport;};
 const show=(next:boolean)=>setAway(current=>current===next?current:next);
 // To the real end of the content. FlatList's own scrollToEnd aims at an estimate of the last
 // row, which falls short while a long chat's newest rows are still measuring in.
 const scrollEnd=(animated:boolean)=>{const {content,viewport}=metrics.current;list.current?.scrollToOffset({offset:Math.max(0,content-viewport),animated});};
 // Opening, new lines and the sheet settling to its height all land on the newest line, unless
 // the reader scrolled back to read earlier ones. Only the reader's own drag decides that: the
 // list's own jumps (and rows measuring in under them) never stop the follow.
 const land=()=>{if(following.current)scrollEnd(false);else show(gap()>chatFollowSlack);};
 const settle=(event:NativeSyntheticEvent<NativeScrollEvent>)=>{track(event);following.current=gap()<=chatFollowSlack;show(!following.current);};
 const track=({nativeEvent:{contentSize,contentOffset,layoutMeasurement}}:NativeSyntheticEvent<NativeScrollEvent>)=>{metrics.current={content:contentSize.height,viewport:layoutMeasurement.height,offset:contentOffset.y};};
 // Back to the newest line with a glide (a jump under reduced motion), following again from there.
 const toBottom=()=>{following.current=true;show(false);scrollEnd(!reducedMotion);};
 return <View style={{padding:16,gap:16,flexShrink:1}}>
  <ScreenHeader title={title} headingId={headingId} action={onClose&&<IconButton intent='ghost' label={resolveMessage(t.close, en.close)} onPress={onClose}><CloseIcon color={colors.text}/></IconButton>}/>
  <FlatList ref={list} data={messages} keyExtractor={lineKey} renderItem={renderLine} ItemSeparatorComponent={Gap}
   accessibilityLabel={title} accessibilityLiveRegion='polite' scrollEventThrottle={64}
   ListEmptyComponent={<Text style={{color:colors.muted}}>{emptyLabel}</Text>}
   // Windowed rendering so opening a 200-message chat sheet doesn't synchronously mount every row.
   initialNumToRender={16} windowSize={7} maxToRenderPerBatch={10}
   // Any position short of the newest line shows the button, whoever moved the list there.
   onScroll={event=>{track(event);show(gap()>chatFollowSlack);}}
   onScrollBeginDrag={()=>{following.current=false;}} onScrollEndDrag={settle} onMomentumScrollEnd={settle}
   onContentSizeChange={(_,height)=>{metrics.current.content=height;land();}}
   onLayout={({nativeEvent:{layout}})=>{metrics.current.viewport=layout.height;land();}}/>
  {away&&messages.length>0?<Button intent='secondary' fullWidth onPress={toBottom}>{resolveMessage(t.scrollToBottom, en.scrollToBottom)}</Button>:null}
 </View>;
}
