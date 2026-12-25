import {StaticLoadingRing} from './static-loading-ring.js';
import {useBusySpinner} from './use-busy-spinner.js';
import {progressValue} from '@bloxwap/hig/contracts/invariants';
import React,{useEffect,useRef} from 'react';
import {nativeMetrics} from '@bloxwap/hig/tokens/native-metrics';
import {capsuleRadius} from './modal-radius.js';
import {EmptyIcon,SeverityIcon} from './icons.js';
import {ActivityIndicator,Animated,Easing,View,Platform,type ViewProps,type TextProps} from 'react-native';
import {Text,Heading,Surface} from './surface.js';
import {formatNumber} from './number-format.js';
import * as en from '@bloxwap/hig/contracts/messages';
import {useColors,useFills,useLayoutDirection,useReducedMotion,useMessageOverrides,useTextEnvironment} from './provider.js';
import {blockText,plainText} from './text-content.js';
import {roleColor,type AccentRole} from './roles.js';
import {speak} from './announce.js';
import type {Notice} from './toast-notice.js';
export type {AccentRole} from './roles.js';
export {Toast,ToastAction,ToastNotice,toastFrame,useTransientNotice,type Notice,type NotificationVariant,type ToastActionProps,type ToastFrameOptions,type ToastNoticeProps,type ToastProps} from './toast-notice.js';
const severityRole={info:'info',note:'info',success:'positive',tip:'positive',warning:'warning',error:'negative'} as const;
/** `note` and `tip` are documentation callout severities that reuse the info and positive token roles; `default` is the neutral variant (a faint `text` tint, title in `text`). */
export type AlertSeverity=keyof typeof severityRole|'default';
export {Badge,type BadgeProps,type BadgeTone} from './badge.js';
/** Opaque sRGB blend of `tone` into `base` (both `#rrggbb`): the native counterpart of CSS `color-mix`. */
const tint=(tone:string,base:string,amount:number)=>'#'+[1,3,5].map(i=>Math.round(parseInt(base.slice(i,i+2),16)*(1-amount)+parseInt(tone.slice(i,i+2),16)*amount).toString(16).padStart(2,'0')).join('');
/** Severity tints the fill 10% and colours the title from a token role (info/note → info, success/tip → positive, warning, error → negative; default → 6% of `text`), with no stroke or glow; `tone` swaps in another approved token role, never a raw colour. A non-string title renders inside the Heading, so pass strings or inline Text; its visible text is announced. A string or number child is drawn in a HIG `Text`. `announce` (default true) speaks the title and body when they appear or change; pass `false` for guidance that is present from the start. */
export function Alert({title,children:body,severity='info',tone,action,announce=true}:React.PropsWithChildren<{title:React.ReactNode;severity?:AlertSeverity;tone?:AccentRole;action?:React.ReactNode;/** Speaks the alert when it appears or changes (iOS announcement, Android live region). Defaults to true. */announce?:boolean}>){const children=React.Children.map(body,child=>typeof child==='string'||typeof child==='number'?<Text>{child}</Text>:child);const colors=useColors();const neutral=severity==='default'&&tone===undefined;const accent=neutral?colors.text:roleColor(tone,severityRole[severity as keyof typeof severityRole]??'info',colors);const message=[plainText(title),blockText(children)].filter(Boolean).join('. ');const previous=useRef('');useEffect(()=>{const key=severity+message;if(announce&&key!==previous.current){previous.current=key;if(Platform.OS==='ios')speak(message,severity);}});return <Surface style={{gap:12,borderRadius:nativeMetrics.space.xl+capsuleRadius,backgroundColor:tint(accent,colors.surface,neutral?0.06:0.1)}} accessibilityLiveRegion={announce&&Platform.OS!=='ios'?(severity==='error'?'assertive':'polite'):'none'}><View style={{flexDirection:"row",alignItems:"center",gap:8}}><View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden><SeverityIcon kind={severity==='tip'?'success':severity==='note'||severity==='default'?'info':severity} color={accent}/></View><Heading style={{color:colors.text,flexShrink:1}}>{title}</Heading></View>{children}{action}</Surface>;}
export const Callout=Alert;

export interface InlineNoticeProps {
 /** Selects the decorative icon and surface tint. Defaults to info. */
 severity?:Notice['severity'];
 icon?:React.ReactNode;
 title:string;
 description:React.ReactNode;
 testID?:string;
 accessible?:boolean;
}
/** An inline severity card with a decorative leading icon beside a stacked title and description. */
export function InlineNotice({severity='info',icon,title,description,testID,accessible}:InlineNoticeProps){
 const colors=useColors();
 const accent=colors[severityRole[severity]];
 const padding=nativeMetrics.space.xl;
 return <Surface testID={testID} accessible={accessible} style={{padding,borderRadius:capsuleRadius+padding,flexDirection:'row',gap:12,alignItems:'flex-start',backgroundColor:tint(accent,colors.surface,0.1)}}>
  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={{width:capsuleRadius*2,height:capsuleRadius*2,borderRadius:capsuleRadius,alignItems:'center',justifyContent:'center',backgroundColor:tint(accent,colors.surface,0.2)}}>
   {icon??<SeverityIcon kind={severity} color={accent}/>}
  </View>
  <View style={{flex:1,minWidth:0,gap:4}}>
   <Heading testID={testID&&testID+'-title'} style={{fontSize:17,lineHeight:24}}>{title}</Heading>
   <Text testID={testID&&testID+'-body'}>{description}</Text>
  </View>
 </Surface>;
}

/** Loops a 0→1 value while `active`; rests at 0 otherwise (reduced motion, or nothing to show). */
function useLoop(active:boolean,duration:number,easing:(value:number)=>number=Easing.linear){
 const value=React.useMemo(()=>active?new Animated.Value(0):null,[active]);
 useEffect(()=>{
  if(!value)return;
  const loop=Animated.loop(Animated.timing(value,{toValue:1,duration,easing,useNativeDriver:Platform.OS!=='web',isInteraction:false}));
  loop.start();
  return ()=>loop.stop();
 },[duration,easing,value]);
 return value;
}
export interface SpinnerProps {
 /** What is loading; defaults to HIGProvider `messages.loading`. */
 label?:string;
 /** Draws the indicator alone, for a tight spot such as a row or a button-sized slot: the label is not drawn but stays the element's accessibility label. */
 hideLabel?:boolean;
 testID?:string;
}
export function Spinner({label,hideLabel,testID}:SpinnerProps){
 const messages=useMessageOverrides();const reducedMotion=useReducedMotion();
 const colors=useColors(),visible=useBusySpinner(true);
 const text=label??messages.loading??en.loading;
 return <View testID={testID} accessible accessibilityLabel={text}>
  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{height:20,minWidth:20,alignItems:'center',justifyContent:'center'}}>
   {visible&&(reducedMotion?<StaticLoadingRing color={colors.action} trackColor={colors.muted}/>:<ActivityIndicator size="small" color={colors.action}/>)}
  </View>
  {hideLabel?null:<Text>{text}</Text>}
 </View>;
}
export function Progress({label,value,max=100,hideValue}: {label:string;value?:number;max?:number;/** Draws the label without the ` value/max` suffix (or the `…` while indeterminate), for a host that shows the figure itself. The value is still read. */hideValue?:boolean}){({value,max}=progressValue(value,max));
 const {locale,direction}=useTextEnvironment();const messages=useMessageOverrides();const colors=useColors();const fills=useFills();
 const describe=messages.progressValue??en.progressValue;
 const inProgress=messages.inProgress??en.inProgress;
 const accessibilityValue=React.useMemo(()=>({
  min:0,max,now:value,text:value===undefined?inProgress:describe(formatNumber(value,locale),formatNumber(max,locale)),
 }),[max,value,locale,inProgress,describe]);
 const fill=value===undefined?35:Math.min(100,Math.max(0,value/max*100));
 return <View style={{gap:12,direction}} accessibilityRole='progressbar' accessibilityLabel={label} accessibilityValue={accessibilityValue}>
  <Text>{label}{hideValue?null:value===undefined?'…':` ${value}/${max}`}</Text>
  <View accessible={false} accessibilityElementsHidden importantForAccessibility='no-hide-descendants' style={{height:6,borderRadius:9999,overflow:'hidden',backgroundColor:fills.raised}}>
   <View style={{width:`${fill}%`,height:'100%',alignSelf:value===undefined?'center':'flex-start',borderRadius:9999,backgroundColor:colors.action}}/>
  </View>
 </View>;
}
/** Pulses while content is on its way; still with reduced motion. */
export function Skeleton({label}: {label?:string}){const messages=useMessageOverrides();const reducedMotion=useReducedMotion();const fills=useFills();const pulse=useLoop(!reducedMotion,1500);
 const opacity=React.useMemo(()=>pulse?pulse.interpolate({inputRange:[0,.5,1],outputRange:[1,.5,1]}):1,[pulse]);
 return <Animated.View accessible accessibilityLabel={label??messages.loadingContent??en.loadingContent} style={{minHeight:48,backgroundColor:fills.raised,borderRadius:10,opacity}}/>;}
export interface EmptyStateProps extends Omit<ViewProps,'children'> {
 title:string;
 description?:string;
 action?:React.ReactNode;
 /** Decorative mark above the title, hidden from accessibility; the title and description supply its meaning. Omitted, a neutral outline icon shows; `null` shows none. */
 illustration?:React.ReactNode;
 titleStyle?:TextProps['style'];
 descriptionStyle?:TextProps['style'];
 /** Applies to both actual text nodes; omitted values retain the provider's scaling policy. */
 maxFontSizeMultiplier?:number;
}
/** A strokeless card, centred: icon, title, optional description, then the action. */
export function EmptyState({title,description,action,illustration,titleStyle,descriptionStyle,maxFontSizeMultiplier,...props}:EmptyStateProps){const colors=useColors();const mark=illustration!==undefined?illustration:<EmptyIcon color={colors.muted}/>;return <Surface {...props} style={[{gap:12,alignItems:'center'},props.style]}>
 {mark!=null&&<View accessible={false} accessibilityElementsHidden importantForAccessibility='no-hide-descendants'>{mark}</View>}
 <Heading style={[{textAlign:'center'},titleStyle]} maxFontSizeMultiplier={maxFontSizeMultiplier}>{title}</Heading>
 {description?<Text style={[{textAlign:'center',color:colors.muted},descriptionStyle]} maxFontSizeMultiplier={maxFontSizeMultiplier}>{description}</Text>:null}
 {action}
</Surface>;}
const statusRole={online:'positive',stale:'warning',offline:'muted'} as const;
const ringEasing=/* @__PURE__ */ Easing.out(Easing.quad);
/** The dot carries the state colour. Online and stale emit a ring that grows and fades in that colour; offline and reduced motion stay still. */
export function StatusIndicator({label,state}: {label:string;state:'online'|'offline'|'stale'}){const messages=useMessageOverrides();const reducedMotion=useReducedMotion();const direction=useLayoutDirection();const colors=useColors();const text={online:messages.statusOnline??en.statusOnline,offline:messages.statusOffline??en.statusOffline,stale:messages.statusStale??en.statusStale}[state]??state;const color=colors[statusRole[state]??'muted'];const live=!reducedMotion&&(state==='online'||state==='stale');const ring=useLoop(live,1600,ringEasing);
 const motion=React.useMemo(()=>ring?{
  opacity:ring.interpolate({inputRange:[0,1],outputRange:[.6,0]}),
  transform:[{scale:ring.interpolate({inputRange:[0,1],outputRange:[1,3]})}],
 }:null,[ring]);
 return <View style={{direction,flexDirection:'row',alignItems:'center',gap:nativeMetrics.space.sm}}><View accessible={false} accessibilityElementsHidden importantForAccessibility='no-hide-descendants' style={{width:7,height:7}}>{motion&&<Animated.View style={[{position:'absolute',width:7,height:7,borderRadius:4,backgroundColor:color},motion]}/>}<View style={{width:7,height:7,borderRadius:4,backgroundColor:color}}/></View><Text style={{flexShrink:1,minWidth:0}}>{label}: {text}</Text></View>;}
