import React,{useRef,useState} from 'react';
import {chatFollowSlack,type LiveStreamChatBlockProps,type LiveStreamChatMessage} from '@bloxwap/hig/contracts/live-stream';
export type {LiveStreamChatBlockProps,LiveStreamChatMessage,LiveStreamPlatform} from '@bloxwap/hig/contracts/live-stream';
export {platformColors,platformIcons,platformMarks} from '@bloxwap/hig/contracts/live-stream';
import {FlatList,View,type NativeScrollEvent,type NativeSyntheticEvent} from 'react-native';
import {Text} from './surface.js';
import {useColors,useMessages,useReducedMotion} from './provider.js';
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
 const colors=useColors(),t=useMessages(),reducedMotion=useReducedMotion();
 const list=useRef<FlatList<LiveStreamChatMessage>>(null),following=useRef(true);
 // Scrolled back from the newest line: Scroll to bottom shows across the foot of the block.
 const [away,setAway]=useState(false);
 // Opening, new lines and the sheet settling to its height all land on the newest line, unless
 // the reader scrolled back to read earlier ones. Only the reader's own drag decides that: the
 // list's own jumps (and a long chat's rows measuring in under them) never stop the follow.
 const toEnd=()=>{if(following.current)list.current?.scrollToEnd({animated:false});};
 const settle=({nativeEvent:{contentSize,contentOffset,layoutMeasurement}}:NativeSyntheticEvent<NativeScrollEvent>)=>{following.current=contentSize.height-contentOffset.y-layoutMeasurement.height<=chatFollowSlack;setAway(!following.current);};
 // Back to the newest line with a glide (a jump under reduced motion), following again from there.
 const toBottom=()=>{following.current=true;setAway(false);list.current?.scrollToEnd({animated:!reducedMotion});};
 return <View style={{padding:16,gap:16,flexShrink:1}}>
  <ScreenHeader title={title} headingId={headingId} action={onClose&&<IconButton intent='ghost' label={t.close} onPress={onClose}><CloseIcon color={colors.text}/></IconButton>}/>
  <FlatList ref={list} data={messages} keyExtractor={lineKey} renderItem={renderLine} ItemSeparatorComponent={Gap}
   accessibilityLabel={title} accessibilityLiveRegion='polite' scrollEventThrottle={64}
   ListEmptyComponent={<Text style={{color:colors.muted}}>{emptyLabel}</Text>}
   // Hosts keep a bounded history (Bloxwap: 200 lines), so every row draws on open and the end is exact.
   initialNumToRender={Math.max(10,messages.length)}
   onScrollBeginDrag={()=>{following.current=false;}} onScrollEndDrag={settle} onMomentumScrollEnd={settle}
   onContentSizeChange={toEnd} onLayout={toEnd}/>
  {away&&messages.length>0?<Button intent='secondary' fullWidth onPress={toBottom}>{t.scrollToBottom}</Button>:null}
 </View>;
}
