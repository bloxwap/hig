import React,{useEffect,useRef,useState} from 'react';
import {Platform,ScrollView,View,useWindowDimensions,type DimensionValue,type StyleProp,type ViewStyle} from 'react-native';
import {notificationDelta} from '@bloxwap/hig/contracts/announcements';
import * as en from '@bloxwap/hig/contracts/messages';
import {CloseIcon,SeverityIcon} from './icons.js';
import {Button} from './button.js';
import {Stack,Text} from './surface.js';
import {useColors,useLayoutDirection,useMessageOverrides} from './provider.js';
import {speak} from './announce.js';

export interface Notice {
 id:string;
 message:string;
 description?:string;
 severity:'info'|'success'|'warning'|'error';
 action?:React.ReactNode;
 /** Defaults to true when Toast has an onDismiss handler. */
 closable?:boolean;
}
export interface ToastProps {
 notices:readonly Notice[];
 onDismiss?:(id:string)=>void;
 /** Dismiss wording inside the close control's accessible name; defaults to HIGProvider messages.dismiss. The control shows an x, not text. */
 dismissLabel?:string;
 /** Scroll viewport limit, in dp or a percentage of the parent. Defaults to 60% of the window height. */
 maxHeight?:DimensionValue;
 testID?:string;
}
const severityAccent={info:'info',success:'positive',warning:'warning',error:'negative'} as const;
const hex=(color:string)=>/^#[0-9a-f]{6}$/i.test(color);
/** `color` at `alpha` (0–1) over whatever is behind, as web color-mix with transparent; a colour that is not #rrggbb stays opaque. */
const alphaOf=(color:string,alpha:number)=>hex(color)?color+Math.round(alpha*255).toString(16).padStart(2,'0'):color;
export interface ToastFrameOptions {severity?:Notice['severity'];accent?:'up'|'down';described?:boolean;stacked?:boolean}
/**
 * A notice's frame: its accent colour (the severity's role, or the market direction's) and the
 * pill's border, glow, fill and radius. `ToastNotice` draws it; the `Toaster` draws it on the card
 * that moves, so a notice behind a collapsed stack keeps its edge while its content is hidden.
 */
export function toastFrame(colors:Readonly<Record<string,string>>,{severity='info',accent,described=false,stacked=false}:ToastFrameOptions):{accent:string;style:ViewStyle}{
 const color=accent?colors[accent]:colors[severityAccent[severity]];
 return {accent:color,style:{borderWidth:2,borderColor:color,backgroundColor:colors.background,borderRadius:stacked?32:described?16:9999,boxShadow:hex(color)?`0 0 24px ${alphaOf(color,0.55)}`:undefined}};
}
export type NotificationVariant='notification-pill'|'inline-action'|'dual-action'|'dismissible-panel';
const ToastActionContext=/* @__PURE__ */ React.createContext<{accent:string;rank:'primary'|'secondary';fullWidth?:boolean}|null>(null);
export interface ToastNoticeProps {
 /** Uses the matching HIG notification gallery presentation. */
 variant?:NotificationVariant;
 message:string;
 /** A second line under the message, smaller and muted. */
 description?:string;
 severity?:Notice['severity'];
 /** The primary action, usually a `ToastAction`: inline before the close control, or in the action row of a stacked notice. */
 action?:React.ReactNode;
 /** A second, quieter action beside the primary one; the notice is then stacked. */
 secondaryAction?:React.ReactNode;
 /** Replaces the severity symbol in the tile (a spinner, a clock, a coin logo); `null` draws no tile. */
 icon?:React.ReactNode;
 /** Takes the market direction's colour (`up`, `down`) for the border, glow and tile instead of the severity's. */
 accent?:'up'|'down';
 /** `stacked` moves the actions to a full-width row under the message. Default `inline`. */
 layout?:'inline'|'stacked';
 /** Makes the tile and message one button. */
 onPress?:()=>void;
 /** Accessible name of the `onPress` button; defaults to the message. */
 pressName?:string;
 /** Accessible name of the close control; defaults to HIGProvider `messages.dismissNotice` around the message. */
 dismissName?:string;
 /** Draws the close control and takes its press. Omitted, the notice has none. */
 onDismiss?:()=>void;
 /** Sizes the capsule to its content, up to the room it has, instead of filling its parent. `Toaster` draws it this way. Default `false`. */
 hug?:boolean;
 /** Merged over the capsule's frame (border, glow, fill, radius). */
 style?:StyleProp<ViewStyle>;
}
/**
 * One notice: a pill with a border and glow in its accent (the severity's colour, or the market
 * direction's), the symbol in a tinted tile, the message with an optional muted description, the
 * actions as tinted pills and the close control on the trailing edge. A longer notice or one with
 * two actions stacks its actions under the message. Shared by `Toast` and the transient `Toaster`
 * of `@bloxwap/hig/native/toast`; it announces nothing itself.
 */
export function ToastNotice({variant,message,description,severity='info',action,secondaryAction,icon,accent,layout='inline',onPress,pressName,dismissName,onDismiss,hug=false,style}:ToastNoticeProps){
 const messages=useMessageOverrides();const direction=useLayoutDirection();const colors=useColors();
 const pill=variant==='notification-pill';
 const panel=variant==='dismissible-panel';
 const stacked=panel||variant==='dual-action'||layout==='stacked'||secondaryAction!=null;
 const frame=toastFrame(colors,{severity,accent,described:!pill&&!!description,stacked});
 const closeLabel=messages.close??en.close;
 const closeName=dismissName??(panel?closeLabel:(messages.dismissNotice??en.dismissNotice)(message,messages.dismiss??en.dismiss));
 // A compact pill can be tapped to dismiss even though it has no separate close button.
 const press=onPress??(pill?onDismiss:undefined);
 const close=onDismiss&&(!variant||variant==='inline-action')?<Button intent='ghost' contentMode='custom' suppressFeedback accessibilityLabel={closeName} hitSlop={8} onPress={onDismiss} style={{minHeight:32,minWidth:32,paddingHorizontal:0,paddingVertical:0,alignSelf:stacked?'flex-start':'center'}}><CloseIcon color={colors.muted}/></Button>:null;
 const tile=icon===null?null:<View accessibilityElementsHidden importantForAccessibility='no-hide-descendants' aria-hidden style={{width:36,height:36,borderRadius:18,overflow:'hidden',alignItems:'center',justifyContent:'center',backgroundColor:alphaOf(frame.accent,0.15)}}>{icon??<SeverityIcon kind={severity} color={frame.accent}/>}</View>;
 const text=<View style={hug&&!stacked?{flexShrink:1,minWidth:0}:{flex:1,minWidth:0}}><Text style={{fontWeight:'600',fontSize:14,lineHeight:18}}>{message}</Text>{description?<Text style={{fontSize:12,lineHeight:16,fontWeight:'500',color:colors.muted,marginTop:2}}>{description}</Text>:null}</View>;
 if(pill){
  const pillStyle=[{direction,flexDirection:'row' as const,alignItems:'center' as const,alignSelf:'stretch' as const,justifyContent:'flex-start' as const,gap:10,minHeight:52,paddingStart:8,paddingEnd:20,paddingVertical:description?8:2},frame.style,style];
  return press?<Button intent='ghost' contentMode='custom' accessibilityLabel={pressName??(onPress?message:closeName)} onPress={press} style={pillStyle}>{tile}{text}</Button>:<View accessibilityLiveRegion='none' style={pillStyle}>{tile}{text}</View>;
 }
 const row={flexDirection:'row' as const,alignItems:stacked?'flex-start' as const:'center' as const,gap:12};
 const lead=press?<Button intent='ghost' contentMode='custom' accessibilityLabel={pressName??message} onPress={press} style={[row,{flexShrink:1,flexGrow:hug&&!stacked?0:1,minWidth:0,paddingHorizontal:0,paddingVertical:0,minHeight:36,backgroundColor:'transparent'}]}>{tile}{text}</Button>:<>{tile}{text}</>;
 const actions=(rank:'primary'|'secondary',node:React.ReactNode,fullWidth:boolean)=>node?<ToastActionContext.Provider value={{accent:frame.accent,rank,fullWidth}}>{node}</ToastActionContext.Provider>:null;
 const primary=actions('primary',action,variant==='dual-action'),secondary=actions('secondary',secondaryAction,variant==='dual-action');
 const panelDismiss=panel&&onDismiss?actions('primary',<ToastAction accessibilityLabel={closeName} onPress={onDismiss}>{closeLabel}</ToastAction>,true):null;
 if(panel)return <View accessibilityLiveRegion='none' style={[{direction,gap:12,padding:12},frame.style,style]}>
  <View style={row}>{lead}{primary}</View>
  {panelDismiss}
 </View>;
 if(stacked)return <View accessibilityLiveRegion='none' style={[{direction,gap:12,padding:12},frame.style,style]}>
  <View style={row}>{lead}{close}</View>
  {action||secondaryAction?<View style={{flexDirection:'row',gap:8}}>{primary?<View style={{flex:1}}>{primary}</View>:null}{secondary?<View style={{flex:1}}>{secondary}</View>:null}</View>:null}
 </View>;
 return <View accessibilityLiveRegion='none' style={[{direction,...row,minHeight:52,paddingVertical:4,paddingLeft:8,paddingRight:8},frame.style,style]}>
  {lead}
  {primary}
  {close}
 </View>;
}
export interface ToastActionProps {children?:React.ReactNode;/** Drawn before the label. */icon?:React.ReactNode;onPress:()=>void;accessibilityLabel?:string;testID?:string}
/** A toast's action as a tinted pill in the notice's accent (muted as a secondary action). Its press is the caller's: dismiss the notice in it if it should go. */
export function ToastAction({children,icon,onPress,accessibilityLabel,testID}:ToastActionProps){
 const colors=useColors();const context=React.useContext(ToastActionContext);
 const color=context?.rank==='secondary'?colors.muted:context?.accent??colors.info;
 return <Button intent='ghost' contentMode='custom' fullWidth={context?.fullWidth} testID={testID} accessibilityLabel={accessibilityLabel} onPress={onPress} style={{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,minHeight:36,paddingHorizontal:12,paddingVertical:0,borderRadius:9999,backgroundColor:alphaOf(color,0.15)}}>
  {icon}
  {typeof children==='string'?<Text style={{fontWeight:'800',fontSize:14,color}}>{children}</Text>:children}
 </Button>;
}
const PersistentNotice = /* @__PURE__ */ React.memo(function PersistentNotice({
 id, message, severity, action, dismiss, formatDismiss, onDismiss, description, closable
}: Notice & {dismiss:string; formatDismiss:typeof en.dismissNotice; onDismiss?:(id:string)=>void}) {
 return <ToastNotice message={message} severity={severity} action={action} description={description}
  dismissName={formatDismiss(message,dismiss)} onDismiss={closable!==false && onDismiss ? ()=>onDismiss(id) : undefined}/>;
});
/** Each notice is one capsule row: severity symbol, message, optional action, then a close control. Compact, scrollable notices remain visible until their host removes them. */
export function Toast({notices,onDismiss,dismissLabel,maxHeight,testID}:ToastProps){
 const messages=useMessageOverrides();
 const {height}=useWindowDimensions();
 const dismiss=dismissLabel??messages.dismiss??en.dismiss;
 const unique=React.useMemo(()=>[...new Map(notices.map(n=>[n.id,n])).values()],[notices]);

 const previous=useRef(new Map<string,string>()),[announcement,setAnnouncement]=useState('');
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>{
  const spoken=unique.map(n=>({...n,message:[n.message,n.description].filter(Boolean).join('. ')}));
  const delta=notificationDelta(previous.current,spoken);previous.current=delta.next;
  if(!delta.message)return;
  if(Platform.OS!=='web'){speak(delta.message,delta.severity);return;}
  setAnnouncement('');
  if(timer.current!==null)clearTimeout(timer.current);
  timer.current=setTimeout(()=>{timer.current=null;if(previous.current.get(delta.id!)===delta.next.get(delta.id!))setAnnouncement(delta.message!);},25);
 },[unique]);
 useEffect(()=>()=>{if(timer.current!==null)clearTimeout(timer.current);},[]);
 return <View testID={testID} style={{maxHeight:maxHeight??height*.6,flexShrink:1}}>
  <ScrollView style={{flexGrow:0,flexShrink:1}} nestedScrollEnabled keyboardShouldPersistTaps='handled' accessibilityLabel={messages.notifications??en.notifications}>
   <Stack style={{gap:8}}>{unique.map(n=><PersistentNotice key={n.id} {...n} dismiss={dismiss} formatDismiss={messages.dismissNotice??en.dismissNotice} onDismiss={onDismiss}/>)}</Stack>
  </ScrollView>
  {Platform.OS==='web'&&<Text accessibilityLiveRegion='polite' style={{position:'absolute',width:1,height:1,overflow:'hidden'}}>{announcement}</Text>}
 </View>;
}
/** One transient notice: shown for about four seconds, replaced by the next one, dismissible, and cleared on unmount. Render it with `Toast`, which announces it. */
export function useTransientNotice(duration=4000):{notice:Notice|null;show:(message:string,severity?:Notice['severity'])=>void;dismiss:()=>void}{
 const [notice,setNotice]=useState<Notice|null>(null);const sequence=useRef(0),timer=useRef<ReturnType<typeof setTimeout>|null>(null),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(timer.current!==null)clearTimeout(timer.current);};},[]);
 const stop=()=>{if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}};
 return {notice,dismiss:()=>{stop();setNotice(null);},show:(message,severity='success')=>{if(!alive.current)return;stop();setNotice({id:`notice-${++sequence.current}`,message,severity});timer.current=setTimeout(()=>{timer.current=null;setNotice(null);},duration);}};
}
