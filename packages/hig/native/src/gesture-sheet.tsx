import {BackdropBlur} from './backdrop-blur.js';
import {GestureSheetHeaderContext,GestureSheetSurfaceContext,sheetGripStyle,sheetHandlePadding} from './sheet-header-glow.js';
import {gestureSheetResize,gestureSheetTravel} from './gesture-sheet-motion.js';
export {gestureSheetResize,gestureSheetTravel} from './gesture-sheet-motion.js';
import {validateSnapPoints} from './gesture-sheet-model.js';
import React,{createContext,useCallback,useContext,useEffect,useId,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {AccessibilityInfo,BackHandler,findNodeHandle,Keyboard,PixelRatio,Platform,Pressable,StyleSheet,Text as RNText,TextInput,View,type LayoutChangeEvent,type StyleProp,type ViewStyle} from 'react-native';
import Reanimated,{cancelAnimation,ReduceMotion,runOnJS,scrollTo,useAnimatedProps,useAnimatedReaction,useAnimatedRef,useAnimatedScrollHandler,useAnimatedStyle,useDerivedValue,useSharedValue,withTiming,type DerivedValue,type SharedValue} from 'react-native-reanimated';
import {Gesture,GestureDetector,type GestureType} from 'react-native-gesture-handler';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {nativeMetrics as tokens} from '@bloxwap/hig/tokens/native-metrics';
import * as en from '@bloxwap/hig/contracts/messages';
import {Raised,useColors,useLayoutDirection,useMessageOverrides,useReducedMotion} from './provider.js';
import {Heading,Text,Stack} from './surface.js';
import {Button} from './button.js';
import {backdropProgress,detentHeights,dragPosition,releaseTarget,scrollerOwnsDrag,type SheetSnapPoint} from './gesture-sheet-model.js';
export type {SheetSnapPoint} from './gesture-sheet-model.js';

type FocusTarget=React.ComponentRef<typeof View>|React.ComponentRef<typeof RNText>|React.ComponentRef<typeof TextInput>|null;
interface SheetCommonProps {
 open:boolean;
 onOpenChange:(open:boolean)=>void;
 /** Names the sheet. Drawn as the heading in default mode; in custom mode it is read by assistive technology unless `titleRef` points at the host's own heading. */
 title:string;
 description?:string;
 children:React.ReactNode;
 /** Default anatomy scrolls the title, description, content and a Close action. Custom content owns layout, scrolling and its own way out. */
 contentMode?:'default'|'custom';
 /** In custom mode, the host's accessible title. It takes accessibility focus when the sheet opens. */
 titleRef?:React.RefObject<FocusTarget>;
 /** Takes accessibility focus back when the sheet has closed. */
 returnFocusRef?:React.RefObject<FocusTarget>;
 /** `nativeID` of a heading inside the sheet that names it (Android `accessibilityLabelledBy`). Same prop as web. */
 labelledBy?:string;
 /** Close button text and accessible name; defaults to HIGProvider `messages.close`. */
 closeLabel?:string;
 /** `false` blocks every dismissal the user can start: drag, backdrop press, Android Back and the accessibility escape. Default `true`. */
 dismissible?:boolean;
 /** Modal draws in the nearest `GestureSheetHost`, above the screen. Inline draws where it is rendered and keeps its children mounted while closed. */
 presentation?:'modal'|'inline';
 /** Called once after an accepted dismissal has finished moving. */
 onDismiss?:()=>void;
 /** Called with the detent index (0 is the lowest) each time the sheet settles on one. */
 onChange?:(index:number)=>void;
 /** Return true to consume Android Back, or false to leave it to another handler. Omit for default dismissal. */
 onHardwareBackPress?:()=>boolean;
 /** Room kept clear above the sheet, and padding under its content so nothing sits behind the home indicator. Default to the safe-area insets; pass `bottomInset={0}` for content that runs to the edge. */
 topInset?:number;
 bottomInset?:number;
 /** Draws the drag handle. Default `true`. The whole sheet drags either way. */
 handle?:boolean;
 /** Merged over the sheet's fill, radius and clipping. */
 backgroundStyle?:StyleProp<ViewStyle>;
 /** Content sits one elevation up, so wells and rows step up a shade on the `overlay` fill. Pass `false` when `backgroundStyle` paints the page background. Default `true`. */
 raised?:boolean;
 /** Scales the modal scrim behind the sheet (the same scrim as Dialog), 0 to 1. Default 1; 0 draws none and lets presses through. */
 backdropOpacity?:number;
 /** Prefix of the test IDs: `<testID>`, `-backdrop`, `-surface`, `-handle` and `-content`. */
 testID?:string;
}
export type GestureSheetProps=SheetCommonProps&(
 /** Fixed detents, as points or a percentage of the room under `topInset`. Sorted for you; `initialIndex` counts from the lowest. */
 {enableDynamicSizing?:false;snapPoints:readonly SheetSnapPoint[];initialIndex?:number;maxDynamicContentSize?:never}
 /** One detent as tall as the content, up to `maxDynamicContentSize` points (default: all the room). */
 |{enableDynamicSizing:true;snapPoints?:never;initialIndex?:never;maxDynamicContentSize?:number}
);

interface HostLayer {id:string;node:React.ReactNode}
interface HostStore {
 show:(id:string,node:React.ReactNode)=>void;
 hide:(id:string)=>void;
 subscribe:(listener:()=>void)=> () => void;
 getSnapshot:()=>readonly HostLayer[];
}
interface HostValue {height:React.RefObject<number>;show:(id:string,node:React.ReactNode)=>void;hide:(id:string)=>void}
const EMPTY_LAYERS:readonly HostLayer[]=[];
function createHostStore():HostStore{
 const map=new Map<string,React.ReactNode>();
 const listeners=new Set<()=>void>();
 let snapshot:readonly HostLayer[]=EMPTY_LAYERS;
 const publish=()=>{
  snapshot=map.size===0?EMPTY_LAYERS:Array.from(map,([id,node])=>({id,node}));
  for(const listener of listeners)listener();
 };
 return {
  show(id,node){map.set(id,node);publish();},
  hide(id){if(!map.has(id))return;map.delete(id);publish();},
  subscribe(listener){listeners.add(listener);return ()=>{listeners.delete(listener);};},
  getSnapshot(){return snapshot;},
 };
}
const HostLayers=React.memo(function HostLayers({store}:{store:HostStore}){
 const layers=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 return <>{layers.map(layer=><View key={layer.id} pointerEvents='box-none' style={StyleSheet.absoluteFill}>{layer.node}</View>)}</>;
});
/** The JS-thread end of the scroll worklet's guard: the message reaches the log instead of a crash report that has none. */
function reportScrollWorkletError(message:string){console.error(`GestureSheetScrollView: a scroll event threw and was skipped: ${message}`);}
const HostContext=createContext<HostValue|null>(null);
/**
 * Where modal sheets draw: wrap the screen (inside GestureHandlerRootView and SafeAreaProvider) once. Sheets render in a
 * layer over its children, so they cover the tab bar and anything else inside it. Without a host a modal sheet draws in place.
 */
export function GestureSheetHost({children,style}:{children:React.ReactNode;style?:StyleProp<ViewStyle>}){
 const height=useRef(0);
 const store=useMemo(createHostStore,[]);
 const measureHost=useCallback((event:LayoutChangeEvent)=>{height.current=event.nativeEvent.layout.height;},[]);
 const value=useMemo<HostValue>(()=>({height,show:store.show,hide:store.hide}),[store]);
 const hostStyle=useMemo(()=>style?[styles.fill,style]:styles.fill,[style]);
 return <HostContext.Provider value={value}>
  <View onLayout={measureHost} style={hostStyle}>
   {children}
   <HostLayers store={store}/>
  </View>
 </HostContext.Provider>;
}

interface ScrollValue {pan:GestureType;scrollY:SharedValue<number>;attachScroller:()=>()=>void;atTop:DerivedValue<boolean>}
const ScrollContext=createContext<ScrollValue|null>(null);
/**
 * A ScrollView that shares the drag with its sheet: at the top detent it scrolls, and a pull down from the top of the
 * content moves the sheet; below the top detent the drag moves the sheet and the content stays put. Outside a sheet it is a
 * plain ScrollView. Content taller than the scroller rubber-bands at its edges (iOS bounce, Android's overscroll effect);
 * content that fits does not move. A host can pass `bounces={false}` and `overScrollMode='never'` to turn that off. While
 * the sheet is away from its top detent the content is held at its offset, so it cannot move while the sheet does: a pull
 * down from the top of the content moves the sheet and the bounce it began is put back.
 */
export const GestureSheetScrollView=React.forwardRef<React.ComponentRef<typeof Reanimated.ScrollView>,React.ComponentProps<typeof Reanimated.ScrollView>>(function GestureSheetScrollView(props,ref){
 const sheet=useContext(ScrollContext);
 const ownY=useSharedValue(0),free=useSharedValue(true);
 const scrollY=sheet?.scrollY??ownY,atTop=sheet?.atTop??free,pan=sheet?.pan,attachScroller=sheet?.attachScroller;
 const native=useMemo(()=>pan?Gesture.Native().simultaneousWithExternalGesture(pan):Gesture.Native(),[pan]);
 // This scroller's own offset as it was while the sheet last rested at its top detent: where its content is held.
 const held=useSharedValue(0),scroller=useAnimatedRef<Reanimated.ScrollView>();
 const setRef=useCallback((node:Reanimated.ScrollView|null)=>{scroller(node);if(typeof ref==='function')ref(node);else if(ref)ref.current=node;},[scroller,ref]);
 useEffect(()=>attachScroller?.(),[attachScroller]);
 // A list drawn through this scroller windows its rows from scroll events, and a pinned header reads them too, so the host's
 // listener hears each one as well as the sheet's pan.
 const listener=typeof props.onScroll==='function'?props.onScroll as (event:{nativeEvent:unknown;timeStamp:number})=>void:undefined;
 const listenerRef=useRef(listener);
 listenerRef.current=listener;
 const notifyScroll=useCallback((nativeEvent:unknown)=>listenerRef.current?.({nativeEvent,timeStamp:Date.now()}),[]);
 const hasListener=!!listener;
 const lastJsScrollAt=useSharedValue(0),lastJsScrolled=useSharedValue(false);
 const onScroll=useAnimatedScrollHandler(event=>{
  'worklet';
  // React Native calls this synchronously from the platform's scroll callback, often in the middle of a mount that resizes
  // the content (UIKit clamps the offset), before the ref or the sheet is ready. A throw here aborts the app (bloxwap
  // TestFlight 0.1.0 (30)), so nothing here may throw: an event with no usable offset is skipped, and anything else that
  // throws is reported on the JS thread and skipped.
  try{
   const raw=(event as {contentOffset?:{y?:unknown}}|undefined)?.contentOffset?.y;
   if(typeof raw!=='number'||!Number.isFinite(raw))return;
   // A bounce past the top edge reports a negative offset. To the sheet that is content at its top, never a scroll: the
   // pull that caused it is the one that moves the sheet, and the content is held at its top while it does.
   const y=raw>0?raw:0;
   // Away from its top detent the sheet has the drag and the content holds still. `scrollEnabled` reaches the native view a
   // frame or more after the sheet moves, and until it does the scroller measures the finger against a view that is moving
   // with it and scrolls by the difference. That is put back here, on the same frame, and no one is told: the pan would read
   // it as a scroll and hand the drag over, the sheet would jump to its top, and the two would trade the drag every frame.
   if(!atTop.value){const hold=held.value;if(Number.isFinite(hold)&&Math.abs(raw-hold)>0.5)scrollTo(scroller,0,hold,false);return;}
   held.value=y;scrollY.value=y;
   if(hasListener){
    const crossedTop=(y>0.5)!==lastJsScrolled.value;
    const now=Date.now();
    if(crossedTop||now-lastJsScrollAt.value>=32){
     lastJsScrolled.value=y>0.5;
     lastJsScrollAt.value=now;
     runOnJS(notifyScroll)(event);
    }
   }
  }catch(error){
   try{runOnJS(reportScrollWorkletError)(String((error as {message?:unknown})?.message??error));}catch{/* Reporting must not throw either. */}
  }
 },[hasListener,notifyScroll]);
 const allowScroll=props.scrollEnabled!==false;
 const animatedProps=useAnimatedProps(()=>{'worklet';return {scrollEnabled:allowScroll&&atTop.value};},[allowScroll,atTop]);
 return <GestureDetector gesture={native}><Reanimated.ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps='handled' alwaysBounceVertical={false} overScrollMode='auto' {...props} ref={setRef} scrollEventThrottle={props.scrollEventThrottle??16} onScroll={onScroll} animatedProps={animatedProps}/></GestureDetector>;
});


const focusOn=(node:FocusTarget)=>{if(!node)return;try{const handle=findNodeHandle(node);if(handle!=null){AccessibilityInfo.setAccessibilityFocus(handle);if(Platform.OS==='android')AccessibilityInfo.sendAccessibilityEvent(node,'viewHoverEnter');}}catch{/* A detached focus target cannot block the sheet. */}};
const OFFSCREEN=100000;
const EMPTY_SNAP_POINTS:readonly SheetSnapPoint[]=[];

const SheetBackdrop=React.memo(function SheetBackdrop({testID,open,visible,dismissible,opacity,positions,roomValue,position,onPress}:{
 testID?:string;open:boolean;visible:boolean;dismissible:boolean;opacity:number;
 positions:DerivedValue<number[]>;roomValue:SharedValue<number>;position:SharedValue<number>;onPress:()=>void;
}){
 const backdropStyle=useAnimatedStyle(()=>{
  'worklet';
  const list=positions.value,space=roomValue.value;
  return {opacity:list.length===0?0:backdropProgress(position.value,list[list.length-1],space)*opacity};
 },[positions,roomValue,position,opacity]);
 const frameStyle=useMemo(()=>[StyleSheet.absoluteFill,backdropStyle],[backdropStyle]);
 return <Reanimated.View testID={testID} pointerEvents={open?'auto':'none'} style={frameStyle}>
  {visible&&<BackdropBlur/>}
  <Pressable accessible={false} importantForAccessibility='no' style={styles.backdropScrim} onPress={dismissible?onPress:undefined}/>
 </Reanimated.View>;
});

/** The sheet itself. It lives in the host's layer (modal) or in place (inline), so a parent re-render reaches it only through the props below. */
function Surface({open,onOpenChange,title,description,children,contentMode='default',titleRef,returnFocusRef,labelledBy,closeLabel,dismissible=true,presentation='modal',onDismiss,onChange,onHardwareBackPress,topInset,bottomInset,handle=true,backgroundStyle,raised=true,backdropOpacity=1,testID,snapPoints,initialIndex=0,enableDynamicSizing=false,maxDynamicContentSize,onClosed,hostHeight,backdropVisible}:GestureSheetProps&{backdropVisible:boolean;onClosed:()=>void;hostHeight?:number}){
 const reducedMotion=useReducedMotion(),direction=useLayoutDirection(),messages=useMessageOverrides(),colors=useColors(),insets=useSafeAreaInsets();
 const top=topInset??insets.top,bottom=bottomInset??insets.bottom;
 const id=(part:string)=>testID===undefined?undefined:part?`${testID}-${part}`:testID;
 const heading=useRef<React.ComponentRef<typeof RNText>>(null);
 const latest=useRef({open,dismissible,onOpenChange,onDismiss,onChange,onHardwareBackPress,onClosed,returnFocusRef,titleRef,contentMode});latest.current={open,dismissible,onOpenChange,onDismiss,onChange,onHardwareBackPress,onClosed,returnFocusRef,titleRef,contentMode};
 const containerHeight=useRef(hostHeight??0);
 // Layout the JS side needs: the room under the top inset sizes the content box. It changes on rotation and when Android resizes the window for the keyboard, not while the sheet moves.
 const [room,setRoom]=useState(()=>Math.max(0,(hostHeight??0)-top));
 const roomRef=useRef(room);
 // Cache the sheet surface in an Android hardware texture only while traveling; holding it permanently wastes
 // ~15 MB VRAM per sheet and forces full-sheet FBO re-rasterization on every 120 Hz scroll frame.
 const [inFlight,setInFlight]=useState(false);
 const inFlightRef=useRef(false);
 const setAndroidLayer=useCallback((next:boolean)=>{
  if(Platform.OS!=='android'||inFlightRef.current===next)return;
  inFlightRef.current=next;
  setInFlight(next);
 },[]);
 const resolvedPoints=snapPoints??EMPTY_SNAP_POINTS;
 const roomValue=useSharedValue(room),contentHeight=useSharedValue(0),position=useSharedValue(OFFSCREEN),dragStart=useSharedValue(0),rebase=useSharedValue(0),scrolled=useSharedValue(false),dragging=useSharedValue(false),closing=useSharedValue(false),shown=useSharedValue(open),keyboard=useSharedValue(0),kick=useSharedValue(0);
 const points=useSharedValue<readonly SheetSnapPoint[]>(resolvedPoints),dynamic=useSharedValue(enableDynamicSizing),ceiling=useSharedValue(maxDynamicContentSize??0),canDismiss=useSharedValue(dismissible),reduce=useSharedValue(reducedMotion);
 const detentCount=enableDynamicSizing?1:resolvedPoints.length;
 const active=useSharedValue(Math.max(0,Math.min(initialIndex,detentCount-1)));
 const scrollY=useSharedValue(0),scrollers=useSharedValue(0);
 // The wait before a travel the host asked for: 0 none, 1 waiting to open, 2 clear to open, 3 waiting to close, 4 clear to close. `launch` is a ticket that cancels a wait.
 const primed=useSharedValue(0),launch=useSharedValue(0);
 const pixel=PixelRatio.get();
 const pointsKey=snapPoints?snapPoints.join('|'):'';
 const configSynced=useRef(false);
 useEffect(()=>{
  if(!configSynced.current){configSynced.current=true;return;}
  points.value=resolvedPoints;dynamic.value=enableDynamicSizing;ceiling.value=maxDynamicContentSize??0;canDismiss.value=dismissible;reduce.value=reducedMotion;
 },[pointsKey,enableDynamicSizing,maxDynamicContentSize,dismissible,reducedMotion]);
 // translateY of each detent, tallest first. Empty until the sheet knows its room (and, sized by content, its content).
 const positions=useDerivedValue(()=>{
  'worklet';
  const space=roomValue.value;if(space<=0)return [] as number[];
  const heights=dynamic.value?(contentHeight.value>0?[Math.min(contentHeight.value,ceiling.value>0?Math.min(ceiling.value,space):space)]:[]):detentHeights(points.value,space);
  const result:number[]=[];for(let index=heights.length-1;index>=0;index--)result.push(space-heights[index]);
  return result;
 });
 const atTop=useDerivedValue(()=>{'worklet';const list=positions.value;return list.length===0||position.value<=list[0]+0.5;});
 const scrollerCount=useRef(0);
 const attachScroller=useCallback(()=>{
  scrollers.value=++scrollerCount.current;
  return ()=>{
   scrollers.value=--scrollerCount.current;
   if(scrollerCount.current===0)scrollY.value=0;
  };
 },[scrollers,scrollY]);
 const reported=useRef(-1);
 const settled=useCallback((index:number)=>{
  setAndroidLayer(false);
  if(!latest.current.open||reported.current===index)return;
  reported.current=index;latest.current.onChange?.(index);
 },[setAndroidLayer]);
 const requested=useRef(false),requestFrame=useRef<number|null>(null);
 const clearRequestFrame=useCallback(()=>{
  if(requestFrame.current!==null){cancelAnimationFrame(requestFrame.current);requestFrame.current=null;}
 },[]);
 const requestClose=useCallback(()=>{
  if(requested.current||!latest.current.open)return;requested.current=true;latest.current.onOpenChange(false);
  // A host may decline, for example to pop a pushed view first. A tap or an escape has no closing motion to end, so the
  // sheet listens again a frame later if it is still open.
  clearRequestFrame();
  requestFrame.current=requestAnimationFrame(()=>{requestFrame.current=null;requested.current=false;});
 },[clearRequestFrame]);
 // An inline sheet first mounts closed. Only a sheet that was shown can be dismissed.
 const presented=useRef(open),closeFrame=useRef<number|null>(null),kickCount=useRef(0);
 const finishClose=useCallback(()=>{
  setAndroidLayer(false);
  // One frame for a host that answers `onOpenChange(false)` asynchronously, then: still open means the dismissal was rejected and the sheet returns to its detent.
  if(closeFrame.current!==null)cancelAnimationFrame(closeFrame.current);
  closeFrame.current=requestAnimationFrame(()=>{
   closeFrame.current=null;requested.current=false;closing.value=false;
   if(latest.current.open){kick.value=++kickCount.current;return;}
   if(!presented.current)return;
   presented.current=false;reported.current=-1;
   focusOn(latest.current.returnFocusRef?.current??null);latest.current.onDismiss?.();latest.current.onClosed();
  });
 },[closing,kick,setAndroidLayer]);
 useEffect(()=>()=>{
  clearRequestFrame();
  if(closeFrame.current!==null)cancelAnimationFrame(closeFrame.current);
  cancelAnimation(position);
 },[clearRequestFrame,position]);
 const openSynced=useRef(false);
 useEffect(()=>{
  if(!openSynced.current){openSynced.current=true;return;}
  clearRequestFrame();
  requested.current=false;shown.value=open;
  if(open){presented.current=true;reported.current=-1;active.value=Math.max(0,Math.min(initialIndex,detentCount-1));}
 },[open,clearRequestFrame]);
 const hasRoom=room>0;
 // Open focus: once per presentation, after the first frame so the content exists.
 useEffect(()=>{
  if(!open||!hasRoom)return;
  const frame=requestAnimationFrame(()=>focusOn(latest.current.contentMode==='custom'?(latest.current.titleRef?.current??heading.current):heading.current));
  return ()=>cancelAnimationFrame(frame);
 },[open,hasRoom]);
 useEffect(()=>{
  if(!open)return;
  const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{
   if(latest.current.onHardwareBackPress)return latest.current.onHardwareBackPress();
   if(latest.current.dismissible)requestClose();
   return true;
  });
  return ()=>subscription.remove();
 },[open,requestClose]);
 // iOS lifts the sheet over the keyboard. Android resizes the window instead, which arrives here as a new room.
 useEffect(()=>{
  if(Platform.OS!=='ios'||!open){keyboard.value=0;return;}
  const show=Keyboard.addListener('keyboardWillShow',event=>{keyboard.value=withTiming(event.endCoordinates.height,{duration:event.duration||250});}),
   hide=Keyboard.addListener('keyboardWillHide',event=>{keyboard.value=withTiming(0,{duration:event.duration||250});});
  return ()=>{show.remove();hide.remove();};
 },[open,keyboard]);
 // The one place the sheet is told where to rest: opening, closing, a new detent set and content that changed height all arrive here and become one timed transition on the UI thread.
 useAnimatedReaction(()=>{
  'worklet';
  const list=positions.value,space=roomValue.value,ready=primed.value===2||primed.value===4?primed.value:0;
  if(space<=0)return {target:-1,kick:kick.value,index:active.value,primed:ready};
  if(!shown.value)return {target:space,kick:kick.value,index:active.value,primed:ready};
  if(list.length===0)return {target:-1,kick:kick.value,index:active.value,primed:ready};
  const index=Math.max(0,Math.min(list.length-1,active.value));return {target:list[list.length-1-index],kick:kick.value,index,primed:ready};
 },(next,previous)=>{
  'worklet';
  const target=next.target;
  if(target<0||dragging.value||(previous!==null&&target===previous.target&&next.kick===previous.kick&&next.index===previous.index&&next.primed===0))return;
  const space=roomValue.value;
  if(position.value>space)position.value=space;
  const closes=target>=space;
  if(closes&&closing.value)return;
  const opens=!closes&&position.value>=space;
  // The same detent at a new offset is the content or the room changing size: the sheet follows on the resize curve. Opening, closing and a change of detent travel.
  const resizes=previous!==null&&!closes&&!opens&&previous.target>=0&&previous.target<space&&next.index===previous.index&&next.kick===previous.kick;
  const motion={...(resizes?gestureSheetResize:gestureSheetTravel),reduceMotion:reduce.value?ReduceMotion.Always:ReduceMotion.System};
  // A travel the host asks for arrives with a render: opening, the content has only just been mounted; closing, the screen
  // behind is often drawn again. The frame that render is drawn in is the costly one (text is laid out, images are
  // decoded, vector canvases are rasterised), so the sheet holds still for two display frames and only then moves. The
  // travel never starts with a stall, and the wait is counted in frames, not time: a slow frame holds the second
  // callback back for as long as it takes. A release from a drag is not held; it carries on from the finger.
  if(opens||closes){
   const waiting=closes?3:1;
   if(primed.value!==waiting+1){
    if(primed.value!==waiting){
     primed.value=waiting;
     const ticket=launch.value+1;launch.value=ticket;
     requestAnimationFrame(()=>{requestAnimationFrame(()=>{if(launch.value===ticket)primed.value=waiting+1;});});
    }
    return;
   }
  }
  // Anything else supersedes a wait that was still running.
  if(primed.value!==0){primed.value=0;launch.value+=1;}
  if(closes){
   closing.value=true;
   runOnJS(setAndroidLayer)(true);
   position.value=withTiming(target,motion,finished=>{'worklet';if(finished)runOnJS(finishClose)();});
   return;
  }
  closing.value=false;
  const index=next.index;active.value=index;
  runOnJS(setAndroidLayer)(true);
  position.value=withTiming(target,motion,finished=>{'worklet';if(finished)runOnJS(settled)(index);});
 });
 const pan=useMemo(()=>Gesture.Pan().activeOffsetY([-6,6]).failOffsetX([-28,28])
  .onStart(()=>{'worklet';cancelAnimation(position);dragStart.value=position.value;rebase.value=0;scrolled.value=false;dragging.value=true;closing.value=false;primed.value=0;launch.value+=1;runOnJS(setAndroidLayer)(true);})
  .onChange(event=>{
   'worklet';
   const list=positions.value;if(list.length===0)return;
   const space=roomValue.value,highest=list[0],lowest=list[list.length-1];
   // At the top detent with the content scrolled, the scroller owns the drag. The sheet holds still and the drag is rebased, so it picks up from here once the content is back at its top.
   // Once the drag has moved the sheet it stays the sheet's until the finger is back above where it began (`scrollerOwnsDrag`).
   if(scrollerOwnsDrag(scrollers.value,dragStart.value,highest,position.value,scrollY.value,event.translationY-rebase.value)){if(scrollY.value>0)scrolled.value=true;rebase.value=event.translationY;position.value=highest;return;}
   position.value=dragPosition(dragStart.value+event.translationY-rebase.value,highest,lowest,space,canDismiss.value);
  })
  .onEnd((event,success)=>{
   'worklet';
   dragging.value=false;
   const list=positions.value;if(list.length===0){runOnJS(setAndroidLayer)(false);return;}
   const space=roomValue.value;
   const motion={...gestureSheetTravel,reduceMotion:reduce.value?ReduceMotion.Always:ReduceMotion.System};
   if(!shown.value){closing.value=true;position.value=withTiming(space,motion,finished=>{'worklet';if(finished)runOnJS(finishClose)();});return;}
   const target=success===false?list.length-1-Math.max(0,Math.min(list.length-1,active.value)):releaseTarget(position.value,event.velocityY,list,space,canDismiss.value,dragStart.value,scrolled.value,space);
   if(target<0){closing.value=true;runOnJS(requestClose)();position.value=withTiming(space,motion,finished=>{'worklet';if(finished)runOnJS(finishClose)();});return;}
   const index=list.length-1-target;active.value=index;
   position.value=withTiming(list[target],motion,finished=>{'worklet';if(finished)runOnJS(settled)(index);});
  })
  .onFinalize(()=>{'worklet';dragging.value=false;}),[setAndroidLayer]);
 const scroll=useMemo<ScrollValue>(()=>({pan,scrollY,attachScroller,atTop}),[pan,scrollY,attachScroller,atTop]);
 // Only transforms and opacity change while the sheet moves, so no frame lays anything out. Hide fully parked
 // closed inline sheets with opacity 0 so CoreAnimation (backboardd) and Android HWUI prune their subtrees at 120 Hz.
 const surfaceStyle=useAnimatedStyle(()=>{
  'worklet';
  const space=roomValue.value;
  const parkedClosed=!shown.value&&!dragging.value&&space>0&&position.value>=space-0.5;
  return {
   opacity:parkedClosed?0:1,
   transform:[{translateY:Math.round(Math.max(0,position.value-keyboard.value)*pixel)/pixel}],
  };
 });
 const applyRoom=useCallback((next:number)=>{
  if(roomRef.current===next)return;
  roomRef.current=next;roomValue.value=next;setRoom(next);
 },[roomValue]);
 const onRoom=useCallback((event:LayoutChangeEvent)=>{
  const measured=event.nativeEvent.layout.height;
  containerHeight.current=measured;
  applyRoom(Math.max(0,measured-top));
 },[top,applyRoom]);
 useLayoutEffect(()=>{
  if(containerHeight.current>0)applyRoom(Math.max(0,containerHeight.current-top));
 },[top,applyRoom]);
 const onContent=useCallback((event:LayoutChangeEvent)=>{contentHeight.value=event.nativeEvent.layout.height;},[contentHeight]);
 const tallest=useMemo(()=>{
  if(enableDynamicSizing)return 0;
  const heights=detentHeights(resolvedPoints,room);
  return heights[heights.length-1]??0;
 },[enableDynamicSizing,pointsKey,room]);
 const limit=enableDynamicSizing?(maxDynamicContentSize?Math.min(maxDynamicContentSize,room):room):tallest;
 const modal=presentation==='modal';
 const accessibility={...(modal?{accessibilityViewIsModal:true,onAccessibilityEscape:dismissible?requestClose:undefined}:{accessibilityElementsHidden:!open,importantForAccessibility:open?'auto' as const:'no-hide-descendants' as const}),...(labelledBy?{accessibilityLabelledBy:labelledBy}:{})};
 const hiddenTitle=!titleRef?<Heading ref={heading} accessible accessibilityLabel={title} style={styles.hidden}>{title}</Heading>:null;
 const contentContainerStyle=useMemo(()=>({paddingVertical:tokens.space.xl,paddingHorizontal:16,paddingBottom:tokens.space.xl+bottom,direction}),[bottom,direction]);
 const customContentStyle=useMemo(()=>[enableDynamicSizing?styles.shrink:styles.grow,{paddingHorizontal:16,direction}],[enableDynamicSizing,direction]);
 const content=contentMode==='custom'
  ?<View {...accessibility} testID={id('content')} collapsable={false} style={customContentStyle}>{hiddenTitle}{children}</View>
  :<GestureSheetScrollView {...accessibility} testID={id('content')} style={enableDynamicSizing?styles.shrink:styles.grow} contentContainerStyle={contentContainerStyle}><Stack><Heading ref={heading}>{title}</Heading>{description?<Text>{description}</Text>:null}{children}<Button intent='secondary' onPress={requestClose}>{closeLabel??messages.close??en.close}</Button></Stack></GestureSheetScrollView>;
 const surfaceColor=useMemo(()=>{
  const painted=StyleSheet.flatten(backgroundStyle)?.backgroundColor;
  return typeof painted==='string'?painted:colors.overlay;
 },[backgroundStyle,colors.overlay]);
 const surfaceFrameStyle=useMemo(()=>[styles.surface,{top,backgroundColor:colors.overlay},backgroundStyle,surfaceStyle],[top,colors.overlay,backgroundStyle,surfaceStyle]);
 const boxStyle=useMemo(()=>[enableDynamicSizing?{maxHeight:limit}:{height:limit},contentMode==='custom'?{paddingBottom:bottom}:null],[enableDynamicSizing,limit,contentMode,bottom]);
 const gripStyle=useMemo(()=>sheetGripStyle(colors.action),[colors.action]);
 const lifted=<GestureSheetSurfaceContext.Provider value={surfaceColor}><GestureSheetHeaderContext.Provider value={contentMode}><Raised raised={raised}>{content}</Raised></GestureSheetHeaderContext.Provider></GestureSheetSurfaceContext.Provider>;
 return <View testID={id('')} pointerEvents={open?'box-none':'none'} style={StyleSheet.absoluteFill} onLayout={onRoom}>
  {backdropOpacity>0?<SheetBackdrop testID={id('backdrop')} open={open} visible={backdropVisible} dismissible={dismissible} opacity={backdropOpacity} positions={positions} roomValue={roomValue} position={position} onPress={requestClose}/>:null}
  <GestureDetector gesture={pan}>
   <Reanimated.View testID={id('surface')} renderToHardwareTextureAndroid={Platform.OS==='android'&&inFlight} style={surfaceFrameStyle}>
    {hasRoom?<ScrollContext.Provider value={scroll}>
     <View onLayout={enableDynamicSizing?onContent:undefined} style={boxStyle}>
      {handle?<View testID={id('handle')} accessible={false} importantForAccessibility='no' style={styles.handle}><View style={gripStyle}/></View>:null}
      {lifted}
     </View>
    </ScrollContext.Provider>:null}
   </Reanimated.View>
  </GestureDetector>
 </View>;
}

/**
 * HIG's own sheet, one engine for iOS and Android: Reanimated moves it and Gesture Handler reads the finger, both on the UI
 * thread. While it moves only a transform and the backdrop's opacity change, so content of any weight costs no layout per frame.
 * Host supplies GestureHandlerRootView, SafeAreaProvider and, for modal sheets, GestureSheetHost.
 */
export const GestureSheet=React.memo(function GestureSheet(props:GestureSheetProps){
 if(!props.enableDynamicSizing)validateSnapPoints(props.snapPoints??[],props.initialIndex);
 if(props.enableDynamicSizing&&props.snapPoints!==undefined)throw new Error('Content-sized GestureSheet does not accept fixed snapPoints.');
 if(props.maxDynamicContentSize!==undefined&&(!Number.isFinite(props.maxDynamicContentSize)||props.maxDynamicContentSize<=0))throw new Error('GestureSheet maxDynamicContentSize must be finite and greater than zero.');
 const host=useContext(HostContext),key=useId(),inline=props.presentation==='inline'||!host;
 // A modal sheet stays mounted from the moment it opens until its closing motion has finished.
 const [mounted,setMounted]=useState(props.open);
 if(props.open&&!mounted)setMounted(true);
 const onClosed=useCallback(()=>setMounted(false),[]);
 const needsSurface=props.presentation==='inline'||mounted;
 const surface=needsSurface?<Surface {...props} backdropVisible={mounted} hostHeight={props.presentation==='inline'?undefined:host?.height.current} onClosed={onClosed}/>:null;
 useLayoutEffect(()=>{
  if(!host)return;
  if(!inline&&mounted)host.show(key,surface);
  else host.hide(key);
 },[host,inline,key,mounted,surface]);
 useLayoutEffect(()=>()=>{host?.hide(key);},[host,key]);
 return inline?surface:null;
});

const styles=StyleSheet.create({
 fill:{flex:1},
 backdropScrim:{flex:1,backgroundColor:'#000b'},
 surface:{position:'absolute',left:0,right:0,bottom:0,overflow:'hidden',borderTopLeftRadius:48,borderTopRightRadius:48},
 handle:{alignItems:'center',...sheetHandlePadding},
 grow:{flex:1,minHeight:0},
 shrink:{flexShrink:1,minHeight:0},
 hidden:{position:'absolute',width:1,height:1,overflow:'hidden'},
});
