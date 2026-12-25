import React,{memo,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {Dimensions,PixelRatio,StyleSheet,View,type LayoutChangeEvent,type TextLayoutEvent,type StyleProp,type TextStyle} from 'react-native';
import {scheduleOnUI} from 'react-native-worklets';
import Reanimated,{cancelAnimation,defineAnimation,Easing,ReduceMotion,useAnimatedStyle,useSharedValue,withTiming,type SharedValue} from 'react-native-reanimated';
import {motionBlurCopy,motionBlurShutterMs} from '@bloxwap/hig/contracts/motion-blur';
import {forEachNumberFlowTurn,numberFlowDigitLength,numberFlowEasingSamples,resolveNumberFlowTimings,type NumberFlowDigits,type NumberFlowTiming} from '@bloxwap/hig/contracts/number-flow';
import * as en from '@bloxwap/hig/contracts/messages';
import {presentNumberFormat} from '@bloxwap/hig/contracts/environment';
import {nativeMetrics as tokens} from '@bloxwap/hig/tokens/native-metrics';
import {type NumberProps} from './data.js';
import {createFormattedReelModel,createNumberFlowRoll,createNumberReelModel,formatNumberReadout,formatOptionsKey,numberFlowReelOffset,numberReelPlace,numberReelPlaces,numberTrendDirection,safeNumberLayout,sameOptions,sampleReelEasing,type NumberTrend} from './animated-number-model.js';
import {useColors,useReadoutFormat,useReducedMotion,useTextEnvironment} from './provider.js';
import {detectScript,Text,type TextScript} from './surface.js';

export type AnimatedNumberTrend=NumberTrend;
export type {NumberFlowDigits,NumberFlowEasing,NumberFlowTiming} from '@bloxwap/hig/contracts/number-flow';
export interface AnimatedNumberProps extends NumberProps {
 /** How long a change takes, in milliseconds. Sliding: 180 by default, at most 500. Flowing: sets the roll (500 by default) and fades take half of it; the timings below override it. Zero or less draws the new value at once. */
 duration?:number;
 /** Which way digits move: `1` up, `-1` down, `0` each digit its own way, or a function of the old and new value. Defaults to the direction the value moved. */
 trend?:AnimatedNumberTrend;
 /**
  * How a change is drawn. `'flow'` is NumberFlow's motion: every changed digit rolls through the digits between its old and new
  * value on NumberFlow's curve, a place the figure gains rolls up from zero as it fades in, and a new value joins the roll in
  * flight. `'slide'` is the short settle: the reel eases straight to the new digit and a newer value retargets it.
  * `NumberFlow` flows by default. A reading native cannot lay out place by
  * place (right-to-left, unmeasured glyphs) is drawn static either way.
  */
 motion?:'flow'|'slide';
 /** `false` draws every new value at once, with no motion, as reduced motion does. Use it for typed echoes and until first data arrives. Default `true`. */
 animated?:boolean;
 /** Flowing only: the roll of a changed digit. Defaults to `transformTiming`. */
 spinTiming?:NumberFlowTiming;
 /** Flowing only: the roll unless `spinTiming` is set. On web it also times the sideways slide when the figure changes width; native changes width at once. Default 500 ms on NumberFlow's curve. */
 transformTiming?:NumberFlowTiming;
 /** Flowing only: the fade of a place that arrives. Default 250 ms ease-out. */
 opacityTiming?:NumberFlowTiming;
 /** Flowing only: a limit for an integer place, keyed by place (0 is the ones). `{1:{max:5}}` makes the tens of a seconds counter wrap from 5 to 0. */
 digits?:NumberFlowDigits;
 /** Flowing only, with a trend: every place below the highest one that changed turns once all the way round even when its digit is the same, so the figure reads as counting through the values between. */
 continuous?:boolean;
 /** Accepted so one call site serves both platforms. Web keeps the moving parts on their own layers; native reels already are. */
 willChange?:boolean;
 /** With `formattedValue`, moves the host's text place by place: each digit it contains rolls in place, counted from the end, and the rest stays as written. Without it `formattedValue` is drawn static, as before. */
 animateFormatted?:boolean;
 /** Flowing only: draws a rolling digit smeared along its roll while it moves fast, the way a camera would, and sharp when it lands. Off under reduced motion. Default `true`. */
 motionBlur?:boolean}
const numberTypographyKeys=['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','textAlign','textDecorationLine','textDecorationColor','textDecorationStyle'] as const;
// Android Fabric reads colour 0 as "unset", so 'transparent' (0x00000000) drew the hidden reading in the default
// black under the reels. Clear white is non-zero there and still invisible.
const hiddenColor='#ffffff00';
// While the reels draw, the reading stays for assistive technology and tests but leaves the flow, so the readout is sized by
// what it draws. It sits on the side the figure is aligned to; in a row it is measured at its own width and never wraps.
const hiddenReading={left:{color:hiddenColor,position:'absolute',top:0,left:0},right:{color:hiddenColor,position:'absolute',top:0,right:0},center:{color:hiddenColor,position:'absolute',top:0,left:0,right:0}} as const;
// The reel row is the readout's in-flow content: it keeps its content width (no shrink) and the readout takes that width.
const reelRowStyle={flexDirection:'row',alignItems:'center',flexShrink:0,direction:'ltr'} as const;
const tabularStyle:TextStyle={fontVariant:['tabular-nums']};
const probeContainerStyle={position:'absolute',opacity:0,flexDirection:'row'} as const;
const probeColumnBase={position:'absolute',top:0,left:0,textAlign:'center'} as const;
const clampedDuration=(duration:number)=>Number.isFinite(duration)&&duration>0?Math.min(duration,500):0;

const sameGlyphs=(first:readonly string[],second:readonly string[])=>first===second||(first.length===second.length&&first.every((glyph,index)=>glyph===second[index]));
function reelColumnText(glyphs:readonly string[],rows:number){
 return Array.from({length:rows},(_,index)=>glyphs[index%10]).join('\n');
}
interface DigitReelProps {column:boolean;digits:readonly string[];digit:number;trend:-1|0|1;duration:number;reducedMotion:boolean;width:number;height:number;style:StyleProp<TextStyle>;script:TextScript;maxFontSizeMultiplier?:number}
const slideCurve=tokens.easing.standard;
const slideEasing=/* @__PURE__ */ Easing.bezier(...slideCurve);
function retargetSlide(position:SharedValue<number>,digit:number,trend:-1|0|1,duration:number){
 'worklet';
 cancelAnimation(position);
 if(duration===0){position.value=digit;return;}
 const current=position.value;
 if(!Number.isFinite(current)){position.value=digit;return;}
 const cycle=trend<0?10:0;
 const normalized=current>=cycle&&current<cycle+10?current:((current%10)+10)%10+cycle;
 if(normalized!==current)position.value=normalized;
 let destination=trend<0?digit+10:digit;
 if(trend>0)while(destination<=normalized)destination+=10;
 else if(trend<0)while(destination>=normalized)destination-=10;
 if(destination===normalized){position.value=digit;return;}
 position.value=withTiming(destination,{duration,easing:slideEasing,reduceMotion:ReduceMotion.Never});
}
let animatedReelText:React.ComponentType<React.ComponentProps<typeof Text>>|undefined;
function getAnimatedReelText(){return animatedReelText??=Reanimated.createAnimatedComponent(Text);}
/** The rolling column starts on the last stationary digit, including on its first turn. */
function SlideStrip({column,digits,digit,trend,duration,reducedMotion,width,height,style,script,maxFontSizeMultiplier,from}:DigitReelProps&{from:number}){
 const position=useSharedValue(from),previousDigit=useRef(from);
 const animatedStyle=useAnimatedStyle(()=>{'worklet';return {transform:[{translateY:-position.value*height}]};},[height]);
 useEffect(()=>{
  const motionDuration=reducedMotion?0:clampedDuration(duration);
  if(previousDigit.current===digit&&motionDuration>0)return;
  previousDigit.current=digit;
  scheduleOnUI(retargetSlide,position,digit,trend,motionDuration);
 },[digit,trend,duration,reducedMotion,position]);
 useEffect(()=>()=>{cancelAnimation(position);previousDigit.current=Number.NaN;},[position]);
 // The rows only change with the face, so they are the same elements while the reel turns: a new digit moves the column and draws no text again.
 const rows=useMemo(()=>{
  if(column){
   const AnimatedReelText=getAnimatedReelText();
   return <AnimatedReelText accessible={false} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier}
    style={[style,{width,height:height*20,textAlign:'center'},animatedStyle]}>{reelColumnText(digits,20)}</AnimatedReelText>;
  }
  return Array.from({length:20},(_,index)=><Text accessible={false} key={index} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier} style={[style,{width,height,textAlign:'center'}]}>{digits[index%10]}</Text>);
 },[column,digits,width,height,style,script,maxFontSizeMultiplier,column?animatedStyle:null]);
 return column?rows:<Reanimated.View style={animatedStyle}>{rows}</Reanimated.View>;
}

/** At rest a place needs one glyph. Allocate its twenty-row column and UI-thread position on its first animated change. */
const DigitReel=/* @__PURE__ */ memo(function DigitReel(props:DigitReelProps){
 const {digit,digits,width,height,style,script,maxFontSizeMultiplier}=props;
 const [rest,setRest]=useState({digit,turning:false});
 if(!rest.turning&&rest.digit!==digit){
  const turning=!props.reducedMotion&&clampedDuration(props.duration)>0;
  setRest({digit:turning?rest.digit:digit,turning});
  return null; // React repeats this render before committing the place.
 }
 return <View collapsable={false} style={{width,height,overflow:'hidden'}}>
  {rest.turning?<SlideStrip {...props} from={rest.digit}/>:<Text accessible={false} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier} style={[style,{width,height,textAlign:'center'}]}>{digits[digit]}</Text>}
 </View>;
},(previous,next)=>previous.column===next.column&&previous.digit===next.digit&&previous.duration===next.duration&&previous.reducedMotion===next.reducedMotion&&sameGlyphs(previous.digits,next.digits)&&previous.width===next.width&&previous.height===next.height&&previous.style===next.style&&previous.script===next.script&&previous.maxFontSizeMultiplier===next.maxFontSizeMultiplier);

interface FlowStripProps {column:boolean;glyphs:readonly string[];length:number;from:number;digit:number;delta:number;step:number;duration:number;samples:readonly number[];fade:number;fadeSamples:readonly number[];width:number;height:number;style:StyleProp<TextStyle>;script:TextScript;maxFontSizeMultiplier?:number;blur:boolean}
function EnteringFlowStrip(props:FlowStripProps){
 const {fade,fadeSamples}=props;
 const opacity=useSharedValue(fade>0?0:1);
 useEffect(()=>{
  if(fade>0)opacity.value=withTiming(1,{duration:fade,easing:(progress:number)=>{'worklet';return sampleReelEasing(fadeSamples,progress);},reduceMotion:ReduceMotion.Never});
  // Motion was turned off while the place was still arriving: it is simply there.
  else{cancelAnimation(opacity);opacity.value=1;}
 },[fade,fadeSamples,opacity]);
 useEffect(()=>()=>cancelAnimation(opacity),[opacity]);
 return <FlowStrip {...props} opacity={opacity}/>;
}
/** The motion blur's copy sits over the reel's own box, behind it. */
const ghostLayer={position:'absolute',top:0,left:0} as const;
/** Shared quiet-frame style object so Reanimated 4 shallowEqual skips native updateProps while settled. */
const hiddenGhostStyle={opacity:0,transform:[{translateY:0}]};
interface FlowGhostProps {position:SharedValue<number>;speed:SharedValue<number>;opacity?:SharedValue<number>;length:number;width:number;height:number;style:StyleProp<TextStyle>;script:TextScript;maxFontSizeMultiplier?:number;columnText?:string;rows?:React.ReactNode}
const FlowGhost=/* @__PURE__ */ memo(function FlowGhost({position,speed,opacity,length,width,height,style,script,maxFontSizeMultiplier,columnText,rows}:FlowGhostProps){
 const ghostStyle=useAnimatedStyle(()=>{
  'worklet';
  const copy=motionBlurCopy(-speed.value*height*motionBlurShutterMs,1,1);
  if(copy.opacity===0)return hiddenGhostStyle;
  const trailPosition=position.value-copy.offset/(2*height);
  return {opacity:copy.opacity*.5*(opacity?.value??1),transform:[{translateY:numberFlowReelOffset(trailPosition,length,height)}]};
 },[length,height,opacity]);
 useLayoutEffect(()=>()=>{speed.value=0;},[speed]);
 if(columnText!==undefined){
  const AnimatedReelText=getAnimatedReelText();
  return <AnimatedReelText accessible={false} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier} style={[style,{width,height:height*11,textAlign:'center'},ghostLayer,ghostStyle]}>{columnText}</AnimatedReelText>;
 }
 return <Reanimated.View style={[ghostLayer,ghostStyle]}>{rows}</Reanimated.View>;
});
// Moving strip of `length + 1` glyphs translated on the UI thread; mounts on the place's first turn.
function FlowStrip({column,glyphs,length,from,digit,delta,step,opacity,duration,samples,width,height,style,script,maxFontSizeMultiplier,blur}:FlowStripProps&{opacity?:SharedValue<number>}){
 const position=useSharedValue(from),applied=useRef<{step:number;digit:number;length:number}|null>(null);
 const animatedStyle=useAnimatedStyle(()=>{'worklet';return {opacity:opacity?.value??1,transform:[{translateY:numberFlowReelOffset(position.value,length,height)}]};},[length,height,opacity]);
 const speed=useSharedValue(Number.NaN);
 const land=(to:number)=>{if(blur)speed.value=0;position.value=to;};
 useLayoutEffect(()=>{
  const last=applied.current;applied.current={step,digit,length};
  if(!last||last.step!==step){
   if(duration>0&&delta){
    // A reel of another length: what is in flight was counted on the old one, so this turn starts from the digit it replaces.
    if(last&&last.length!==length){cancelAnimation(position);land(digit-delta);}
    // A new turn joins whatever is still in flight; the roll works out where it ends from where the reel was going.
    position.value=defineAnimation(digit,()=>{'worklet';return createNumberFlowRoll(delta,duration,samples,blur?speed:undefined);}) as unknown as number;
   }else{cancelAnimation(position);land(digit);}
   return;
  }
  // Motion was turned off, the digit changed without a turn or the reel changed length: land on the digit, cutting short whatever was in flight.
  if(last.digit!==digit||last.length!==length||duration<=0){cancelAnimation(position);land(digit);}
 },[step,digit,delta,length,duration,samples,position,blur,speed]);
 // Forgetting the applied turn lets an effect that runs again after this cleanup (React's development double mount) start it again rather than leave the reel where the cancel stopped it.
 useLayoutEffect(()=>()=>{cancelAnimation(position);applied.current=null;},[position]);
 const columnText=useMemo(()=>column&&length===10?reelColumnText(glyphs,11):undefined,[column,length,glyphs]);
 // The rows only change with the reel and the face, so they are the same elements from one turn to the next: a turn moves the strip and draws no text again.
 const mainReel=useMemo(()=>{
  if(columnText!==undefined){
   const AnimatedReelText=getAnimatedReelText();
   return <AnimatedReelText accessible={false} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier}
    style={[style,{width,height:height*11,textAlign:'center'},animatedStyle]}>{columnText}</AnimatedReelText>;
  }
  return Array.from({length:length+1},(_,index)=><Text accessible={false} key={index} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier} style={[style,{width,height,textAlign:'center'}]}>{glyphs[index%length]}</Text>);
 },[columnText,glyphs,length,width,height,style,script,maxFontSizeMultiplier,columnText!==undefined?animatedStyle:null]);
 const strip=columnText!==undefined?mainReel:<Reanimated.View style={animatedStyle}>{mainReel}</Reanimated.View>;
 // The ghost is the same column one copy behind the reel; it is drawn first so the reel covers it.
 return blur?<><FlowGhost position={position} speed={speed} opacity={opacity} length={length} width={width} height={height} style={style} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier} columnText={columnText} rows={columnText===undefined?mainReel:undefined}/>{strip}</>:strip;
}
type FlowDigitProps=Omit<FlowStripProps,'from'>;
// One place of a flowing figure: single glyph at rest, mounting its rolling strip on first turn.
const FlowDigit=/* @__PURE__ */ memo(function FlowDigit(props:FlowDigitProps){
 const {glyphs,digit,delta,step,width,height,style,script,maxFontSizeMultiplier}=props;
 // Where the strip starts from. Set during render, so the strip mounts in the commit that first turns the place.
 const [strip,setStrip]=useState<{from:number;enter:boolean}|null>(()=>step>0&&delta!==0?{from:digit-delta,enter:props.fade>0}:null);
 if(!strip&&step>0&&delta!==0){setStrip({from:digit-delta,enter:false});return null;}
 const Strip=strip?.enter?EnteringFlowStrip:FlowStrip;
 return <View collapsable={false} style={{width,height,overflow:'hidden'}}>{strip?<Strip {...props} from={strip.from}/>:<Text accessible={false} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier} style={[style,{width,height,textAlign:'center'}]}>{glyphs[digit]}</Text>}</View>;
},(previous,next)=>previous.column===next.column&&previous.digit===next.digit&&previous.step===next.step&&previous.delta===next.delta&&previous.length===next.length&&sameGlyphs(previous.glyphs,next.glyphs)&&previous.width===next.width&&previous.height===next.height&&previous.duration===next.duration&&previous.samples===next.samples&&previous.fade===next.fade&&previous.fadeSamples===next.fadeSamples&&previous.style===next.style&&previous.script===next.script&&previous.maxFontSizeMultiplier===next.maxFontSizeMultiplier&&previous.blur===next.blur);
interface StillPartProps {text:string;style:StyleProp<TextStyle>;script:TextScript;maxFontSizeMultiplier?:number}
/** A part of the figure that does not turn: a sign, a separator, an affix. Drawn again only when its text or its face changes. */
const StillPart=/* @__PURE__ */ memo(function StillPart({text,style,script,maxFontSizeMultiplier}:StillPartProps){return <Text accessible={false} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier} style={style}>{text}</Text>;},(previous,next)=>previous.text===next.text&&previous.style===next.style&&previous.script===next.script&&previous.maxFontSizeMultiplier===next.maxFontSizeMultiplier);
/** A place's turn: `step` counts the turns it has taken, `delta` is how far the latest one goes, and `length` is the reel it goes round (long enough for the digit it leaves and the one it reaches). */
interface FlowTurn {step:number;delta:number;length:number}
/** What a flowing figure last drew, how it was measured (`key`) and formatted (`signature`), and each place's turn. */
interface FlowStep {key:string;signature:string;canonical:string;places:ReturnType<typeof numberReelPlaces>;turns:ReadonlyMap<string,FlowTurn>}
interface CachedFlowDigit {digit:number;length:number;turn:FlowTurn|undefined;element:React.ReactElement}
type FlowMotion={timings:ReturnType<typeof resolveNumberFlowTimings>;spinSamples:readonly number[];fadeSamples:readonly number[]};
const noTurns:ReadonlyMap<string,FlowTurn>=/* @__PURE__ */ new Map();
const emptyFlowCache:ReadonlyMap<string,CachedFlowDigit>=/* @__PURE__ */ new Map();

interface GlyphMetrics {key:string;width:number;height:number;column:boolean}
interface GlyphProbe {key:string;record:(index:number,event:LayoutChangeEvent)=>void;lines:(index:number,event:TextLayoutEvent,width?:number)=>void}
interface GlyphReader {startMeasuring:()=>void;receive:(metrics:GlyphMetrics)=>void}
interface GlyphGroup {
 metrics:GlyphMetrics|null;
 owner:GlyphReader|null;
 readers:Set<GlyphReader>;
}
const glyphGroups=/* @__PURE__ */ new Map<string,GlyphGroup>();
const fontScaleReaders=/* @__PURE__ */ new Set<()=>void>();
let fontScaleSubscription:ReturnType<typeof Dimensions.addEventListener>|undefined;
function subscribeFontScale(notify:()=>void){
 fontScaleReaders.add(notify);
 if(!fontScaleSubscription){
  let scale=currentFontScale();
  fontScaleSubscription=Dimensions.addEventListener('change',()=>{
   const next=currentFontScale();
   if(Object.is(next,scale))return;
   scale=next;
   for(const reader of fontScaleReaders)reader();
  });
 }
 return ()=>{
  fontScaleReaders.delete(notify);
  if(!fontScaleReaders.size){fontScaleSubscription?.remove();fontScaleSubscription=undefined;}
 };
}
const skipFontScale=()=>()=>{};
const unmeasuredFontScale=()=>0;
function currentFontScale(){
 try{return PixelRatio.getFontScale();}catch{return 0;}
}
function useGlyphMetrics(key:string|null,columnRows:number){
 const [metrics,setMetrics]=useState<GlyphMetrics|null>(()=>key===null?null:glyphGroups.get(key)?.metrics??null);
 const [probe,setProbe]=useState<GlyphProbe|null>(null);
 useLayoutEffect(()=>{
  if(key===null){setProbe(null);return;}
  const group:GlyphGroup=glyphGroups.get(key)??{metrics:null,owner:null,readers:new Set()};
  glyphGroups.set(key,group);
  const startMeasuring=()=>{
   const sizes=new Map<number,{width:number;height:number}>();
   const baselines=new Map<number,number>();
   let columnWidth:number|undefined;
   let columnLines:TextLayoutEvent['nativeEvent']['lines']=[];
   const publish=()=>{
    if(group.owner!==reader||sizes.size!==10)return;
    let widest=0,tallest=0;
    for(const size of sizes.values()){widest=Math.max(widest,size.width);tallest=Math.max(tallest,size.height);}
    const sameBox=group.metrics?.width===widest&&group.metrics.height===tallest;
    // A multiline paragraph can space fallback fonts differently from isolated glyphs.
    // Use one text node only when every baseline, including the closing zero, agrees.
    // While a transferred owner waits for onTextLayout on the same glyph box, keep the existing column mode to avoid thrash.
    const column=sameBox&&columnWidth===undefined?group.metrics!.column:columnWidth===widest&&columnLines.length===columnRows&&columnLines.every((line,index)=>{
     const baseline=baselines.get(index%10);
     return baseline!==undefined&&Math.abs(line.y+line.ascender-index*tallest-baseline)<0.01;
    });
    if(sameBox&&group.metrics!.column===column)return;
    group.metrics={key,width:widest,height:tallest,column};
    for(const subscriber of group.readers)subscriber.receive(group.metrics);
   };
   setProbe({key,record(index,event){
    const {width,height}=event.nativeEvent.layout;
    if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)return;
    sizes.set(index,{width,height});publish();
   },lines(index,event,width){
    const lines=event.nativeEvent.lines;
    if(index===10){columnWidth=width;columnLines=lines;}
    else if(lines.length===1)baselines.set(index,lines[0].y+lines[0].ascender);
    else baselines.delete(index);
    publish();
   }});
  };
  const reader:GlyphReader={startMeasuring,receive:setMetrics};
  group.readers.add(reader);
  if(group.metrics)setMetrics(group.metrics);
  if(!group.owner){group.owner=reader;startMeasuring();}else setProbe(null);
  return ()=>{
   const wasOwner=group.owner===reader;
   group.readers.delete(reader);
   if(!group.readers.size){group.owner=null;glyphGroups.delete(key);}
   else if(wasOwner){
    let last:GlyphReader;
    for(const next of group.readers)last=next;
    group.owner=last!;last!.startMeasuring();
   }
  };
 },[key,columnRows]);
 return {metrics:metrics?.key===key?metrics:null,probe:probe?.key===key?probe:null};
}

const tableIds=/* @__PURE__ */ new WeakMap<object,number>();
let nextTableId=1;
function tableId(value:object|undefined):number{
 if(!value)return 0;
 let id=tableIds.get(value);
 if(id===undefined){id=nextTableId++;tableIds.set(value,id);}
 return id;
}
function typographyKey(style:TextStyle):string{
 const record=style as Record<string,unknown>;
 let out='';
 for(let i=0;i<numberTypographyKeys.length;i++){
  const k=numberTypographyKeys[i];
  if(k in record)out+=`${i}:${String(record[k])}\u0001`;
 }
 return out;
}
function isPlainObject(value:object):boolean{
 const proto=Object.getPrototypeOf(value);
 return proto===Object.prototype||proto===null;
}
function samePlain(a:unknown,b:unknown):boolean{
 if(Object.is(a,b))return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
 if(Array.isArray(a)){
  if(!Array.isArray(b)||a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(!samePlain(a[i],b[i]))return false;
  return true;
 }
 if(Array.isArray(b)||!isPlainObject(a)||!isPlainObject(b))return false;
 const oa=a as Record<string,unknown>,ob=b as Record<string,unknown>;
 let n=0;
 for(const k in oa){if(!(k in ob)||!samePlain(oa[k],ob[k]))return false;n++;}
 for(const _ in ob)n--;
 return n===0;
}
const isFlowOnlyProp=(k:string)=>k==='spinTiming'||k==='transformTiming'||k==='opacityTiming'||k==='digits';
type InternalNumberReadoutProps=AnimatedNumberProps&{renderFontScale:number};
/** What each options object held when a readout last drew with it, so one edited in place still reads as a change. */
const drawnOptions=/* @__PURE__ */ new WeakMap<object,Intl.NumberFormatOptions>();
function sameReadoutProps(prev:InternalNumberReadoutProps,next:InternalNumberReadoutProps):boolean{
 if(!Object.is(prev.value,next.value)||!Object.is(prev.motion,next.motion))return false;
 const a=prev as unknown as Record<string,unknown>,b=next as unknown as Record<string,unknown>;
 const bothSlide=prev.motion==='slide';
 let n=0;
 for(const k in a){
  if(bothSlide&&isFlowOnlyProp(k))continue;
  n++;
  if(Object.is(a[k],b[k])){if(k==='options'&&next.options){const drawn=drawnOptions.get(next.options);if(drawn&&!sameOptions(next.options,drawn))return false;}continue;}
  if(k==='options'){if(!sameOptions(prev.options,next.options))return false;}
  else if(k==='style'||isFlowOnlyProp(k)){if(!samePlain(a[k],b[k]))return false;}
  else return false;
 }
 for(const k in b){if(!bothSlide||!isFlowOnlyProp(k))n--;}
 return n===0;
}
/** A localized number that rolls through changes and honors reduced motion. */
export function NumberFlow(props:NumberFlowProps){
 // A parent render can observe a new system font scale before the dimensions notification arrives.
 return <MemoNumberReadout {...props} renderFontScale={currentFontScale()}/>;
}
export type NumberFlowProps=AnimatedNumberProps;
/** On web, moves the flowing figures inside it together when one changes width. Native figures change width at once, so this draws its children and nothing else; it exists so one tree serves both platforms. */
export function NumberFlowGroup({children}:{children?:React.ReactNode}){return <>{children}</>;}
const MemoNumberReadout=/* @__PURE__ */ memo(function NativeNumberReadout({renderFontScale,value,options:requested,formattedValue,animateFormatted,stale,label,tone='text',style,testID,maxFontSizeMultiplier,trend,prefix,suffix,duration:requestedDuration,motion='flow',animated=true,spinTiming,transformTiming,opacityTiming,digits,continuous=false,motionBlur=true}:InternalNumberReadoutProps){
 const duration=requestedDuration??180,flow=motion==='flow';
 const {locale,staleLabel,numberFormat}=useReadoutFormat(requested?.style==='currency');
 const {direction,fontFamily,fontFamilies,fontFamiliesByScript,letterSpacingByScript,maxFontSizeMultiplier:providerMaxFontSizeMultiplier}=useTextEnvironment();
 const colors=useColors(),reducedMotion=useReducedMotion()||!animated;
 if(requested)drawnOptions.set(requested,{...requested});
 const options=presentNumberFormat(requested,numberFormat);
 const optRef=useRef<{o?:Intl.NumberFormatOptions;k:string}|null>(null);
 // A snapshot, not the caller's object: options edited in place must still read as a change.
 if(!optRef.current||!sameOptions(options,optRef.current.o))optRef.current={o:options?{...options}:undefined,k:formatOptionsKey(options)};
 const stableOptions=optRef.current.o,optionsKey=optRef.current.k;
 // The reading and its reels depend on the value and the format alone. A readout draws more often than its value changes (its
 // parent draws, the digits are measured, a turn is worked out), and none of those renders formats anything again.
 const {reading,formatter}=useMemo(()=>({reading:formatNumberReadout(value,locale,stableOptions,formattedValue,prefix,suffix),formatter:globalThis.Intl?.NumberFormat}),[value,locale,optionsKey,formattedValue,prefix,suffix]),staleSuffix=stale?` ${staleLabel??en.stale}`:'';
 const previousValue=useRef(value);
 useLayoutEffect(()=>{previousValue.current=value;},[value]);
 const trendRef=useRef(trend);
 trendRef.current=trend;
 const prevType=useRef<Record<string,unknown>|undefined>(undefined);
 const typography=useMemo(()=>{
  const f=StyleSheet.flatten(style) as Record<string,unknown>|undefined,r:Record<string,unknown>={},p=prevType.current;
  if(f)for(const k of numberTypographyKeys)if(k in f)r[k]=f[k];
  if(r.fontSize!==undefined&&r.lineHeight===undefined)r.lineHeight=undefined;
  return (p&&numberTypographyKeys.every(k=>(k in r)===(k in p)&&Object.is(r[k],p[k]))?p:prevType.current=r) as TextStyle;
 },[style]);
 const color=colors[tone==='positive'||tone==='negative'||tone==='warning'||tone==='muted'||tone==='faint'||tone==='up'||tone==='down'||tone==='action'?tone:'text'];
 const probeStyle=useMemo<StyleProp<TextStyle>>(()=>[typography,tabularStyle],[typography]);
 const textStyle=useMemo<StyleProp<TextStyle>>(()=>[typography,{color,fontVariant:['tabular-nums']}],[typography,color]);
 const script=detectScript(`${reading.text}${staleSuffix}`,locale);
 const safeAffixes=useMemo(()=>safeNumberLayout(`${prefix??''}${suffix??''}${staleSuffix}`,direction),[prefix,suffix,staleSuffix,direction]);
 const own=reading.known&&!!formattedValue;
 const safeModel=useMemo(()=>{
  if(!safeAffixes)return null;
  if(own)return animateFormatted&&typeof Intl!=='undefined'?createFormattedReelModel(reading.core,locale,direction):null;
  return createNumberReelModel(value,locale,stableOptions,formattedValue,direction,animateFormatted,reading.core);
 },[safeAffixes,own,reading.known,locale,optionsKey,formattedValue,direction,animateFormatted,reading.core,formatter]);
 const getFontScale=safeModel?currentFontScale:unmeasuredFontScale;
 const fontScale=useSyncExternalStore(safeModel?subscribeFontScale:skipFontScale,getFontScale,()=>safeModel?renderFontScale:0);
 const glyphs=safeModel?.digits;
 const measurementKey=useMemo(()=>glyphs?`${flow?1:0}\u0000${glyphs.join('\u0001')}\u0000${typographyKey(typography)}\u0000${fontScale}\u0000${maxFontSizeMultiplier}\u0000${providerMaxFontSizeMultiplier}\u0000${script}\u0000${fontFamily??''}\u0000${tableId(fontFamilies)}\u0000${tableId(fontFamiliesByScript)}\u0000${tableId(letterSpacingByScript)}`:'',[flow,glyphs,typography,fontScale,maxFontSizeMultiplier,providerMaxFontSizeMultiplier,script,fontFamily,fontFamilies,fontFamiliesByScript,letterSpacingByScript]);
 const columnRows=flow?11:20;
 const {metrics:activeMetrics,probe}=useGlyphMetrics(safeModel&&fontScale>0&&Number.isFinite(fontScale)?measurementKey:null,columnRows);
 const activeModel=activeMetrics?safeModel:null;
 // Raw ticks advance previousValue, but only a visible change needs a direction.
 const directionTrend=useMemo(()=>activeModel?numberTrendDirection(trendRef.current,previousValue.current,value):0,[activeModel]);
 const align=typography.textAlign==='right'?'right':typography.textAlign==='center'?'center':'left';
 const justifyContent=align==='right'?'flex-end':align==='center'?'center':'flex-start';
 const visualProps={accessible:false,script,maxFontSizeMultiplier};
 // Flowing: the turn of every place for this change, worked out in the render that first draws the new reading so the places
 // that turn get their strip in the same commit. Only a committed render advances the previous reading.
 const flowMotionRef=useRef<FlowMotion|null>(null);
 const flowMotion=useMemo<FlowMotion|null>(()=>{
  if(!flow)return null;
  const timings=resolveNumberFlowTimings({duration:requestedDuration,spinTiming,transformTiming,opacityTiming});
  const spinSamples=numberFlowEasingSamples(timings.spin.easing),fadeSamples=numberFlowEasingSamples(timings.opacity.easing);
  const prev=flowMotionRef.current;
  if(prev&&prev.timings.spin.duration===timings.spin.duration&&prev.timings.opacity.duration===timings.opacity.duration&&prev.spinSamples===spinSamples&&prev.fadeSamples===fadeSamples)return prev;
  return flowMotionRef.current={timings,spinSamples,fadeSamples};
 },[flow,requestedDuration,spinTiming,transformTiming,opacityTiming]);
 const digitsRef=useRef<NumberFlowDigits|undefined>(undefined);
 if(flow&&!samePlain(digits,digitsRef.current))digitsRef.current=digits;
 const stableDigits=flow?digitsRef.current:undefined;
 const previousStep=useRef<FlowStep|null>(null);
 const flowStep=previousStep.current;let nextStep=flowStep;
 if(flowMotion&&activeModel){
  // A new locale or format is a different reading rather than a new value, as on web: it is drawn at once and the next value rolls from it.
  const signature=`${locale}\u0000${optionsKey}\u0000${formattedValue?1:0}`;
  if(!flowStep||flowStep.key!==measurementKey||flowStep.signature!==signature)nextStep={key:measurementKey,signature,canonical:activeModel.canonical,places:numberReelPlaces(activeModel),turns:noTurns};
  else if(flowStep.canonical!==activeModel.canonical){
   const places=numberReelPlaces(activeModel),next=new Map<string,FlowTurn>();
   const keepTurn=(place:typeof places[number],_from:number,delta:number,length:number)=>{
    const old=flowStep.turns.get(place.key);
    if(delta)next.set(place.key,{step:(old?.step??0)+1,delta,length});
    else if(old)next.set(place.key,place.digit<old.length?old:{...old,length:numberFlowDigitLength(stableDigits,place.place,place.digit)});
   };
   if(!reducedMotion&&flowMotion.timings.spin.duration>0){
    forEachNumberFlowTurn(flowStep.places,places,{trend:directionTrend,digits:stableDigits,continuous,uniqueKeys:true},keepTurn);
   }else for(const place of places)keepTurn(place,0,0,0);
   nextStep={key:measurementKey,signature,canonical:activeModel.canonical,places,turns:next};
  }
 }else nextStep=null;
 useLayoutEffect(()=>{previousStep.current=nextStep;},[nextStep]);
 const turns=nextStep?.turns??noTurns;
 // The same digit, turn and display settings can keep the element already reconciled by React.
 const flowPartFactory=useMemo(()=>{
  if(!activeModel||!flowMotion)return null;
  const metrics=activeMetrics!,glyphs=activeModel.digits,blur=motionBlur&&!reducedMotion;
  const spinDuration=reducedMotion?0:flowMotion.timings.spin.duration,fadeDuration=reducedMotion?0:flowMotion.timings.opacity.duration;
  return (model:NonNullable<typeof activeModel>,updates:ReadonlyMap<string,FlowTurn>,committed:ReadonlyMap<string,CachedFlowDigit>)=>{
   const next=new Map<string,CachedFlowDigit>();
   const elements=model.tokens.map(token=>{
    if(token.kind==='static')return <StillPart key={token.key} text={token.value} style={textStyle} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier}/>;
    const digit=token.digit!,turn=updates.get(token.key);
    const length=turn?.length??numberFlowDigitLength(stableDigits,numberReelPlace(token),digit);
    let cached=committed.get(token.key);
    if(!cached||cached.digit!==digit||cached.turn!==turn||cached.length!==length){
     const element=<FlowDigit key={token.key} column={metrics.column} glyphs={glyphs} length={length} digit={digit}
      delta={turn?.delta??0} step={turn?.step??0} duration={spinDuration} samples={flowMotion.spinSamples}
      fade={fadeDuration} fadeSamples={flowMotion.fadeSamples} width={metrics.width} height={metrics.height}
      style={textStyle} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier} blur={blur}/>;
     cached={digit,length,turn,element};
    }
    next.set(token.key,cached);return cached.element;
   });
   return {elements,next};
  };
 },[activeMetrics,flowMotion,activeModel?.digits,stableDigits,reducedMotion,motionBlur,textStyle,script,maxFontSizeMultiplier]);
 const flowCache=useRef<{factory:typeof flowPartFactory;map:ReadonlyMap<string,CachedFlowDigit>}|null>(null);
 const flowResult=useMemo(()=>{
  if(!flowPartFactory)return null;
  const committed=flowCache.current?.factory===flowPartFactory?flowCache.current.map:emptyFlowCache;
  return flowPartFactory(activeModel!,turns,committed);
 },[flowPartFactory,activeModel,turns]);
 useLayoutEffect(()=>{flowCache.current=flowResult?{factory:flowPartFactory,map:flowResult.next}:null;},[flowPartFactory,flowResult]);
 const flowElements=flowResult?.elements;
 // The ten digits, measured for a face and size: drawn again when what is measured changes, not with every value.
 const probes=useMemo(()=>probe&&safeModel?<View accessible={false} accessibilityElementsHidden importantForAccessibility='no-hide-descendants' pointerEvents='none' style={probeContainerStyle}>{safeModel.digits.map((glyph,index)=><Text {...visualProps} key={`${measurementKey}:${index}`} onTextLayout={event=>probe.lines(index,event)} onLayout={event=>probe.record(index,event)} style={probeStyle}>{glyph}</Text>)}{activeMetrics&&<Text {...visualProps} onTextLayout={event=>probe.lines(10,event,activeMetrics.width)} style={[probeStyle,probeColumnBase,{width:activeMetrics.width}]}>{reelColumnText(safeModel.digits,columnRows)}</Text>}</View>:null,[probe,measurementKey,probeStyle,activeMetrics?.width,columnRows]);
 const readingStyle=activeModel?hiddenReading[align]:undefined;
 const accessibleReading=useMemo(()=><Text accessibilityLabel={label?`${label}: ${reading.text}${staleSuffix}`:undefined} testID={testID} maxFontSizeMultiplier={maxFontSizeMultiplier} style={[textStyle,readingStyle]}>{reading.text}{staleSuffix}</Text>,[label,reading.text,staleSuffix,testID,maxFontSizeMultiplier,textStyle,readingStyle]);
 // Reels sit in flow so the readout takes their width; the accessible reading sits absolute and invisible.
 return useMemo(()=>{
  const partProps={style:textStyle,script,maxFontSizeMultiplier};
  return <View collapsable={false} style={activeModel?{position:'relative',flexDirection:'row',alignItems:'center',justifyContent}:{position:'relative'}}>
   {accessibleReading}
   {probes}
   {activeModel&&activeMetrics&&<View collapsable={false} accessible={false} accessibilityElementsHidden importantForAccessibility='no-hide-descendants' pointerEvents='none' style={reelRowStyle}>
    {prefix&&<StillPart {...partProps} text={prefix}/>}
    {flowElements??activeModel.tokens.map(token=>token.kind==='static'?<StillPart {...partProps} key={token.key} text={token.value}/>:<DigitReel column={activeMetrics.column} key={token.key} digits={activeModel.digits} digit={token.digit!} trend={directionTrend} duration={duration} reducedMotion={reducedMotion} width={activeMetrics.width} height={activeMetrics.height} style={textStyle} script={script} maxFontSizeMultiplier={maxFontSizeMultiplier}/>)}
    {(suffix||staleSuffix)&&<StillPart {...partProps} text={`${suffix??''}${staleSuffix}`}/>}
   </View>}
  </View>;
 },[flowElements,accessibleReading,probes,activeModel,activeMetrics,justifyContent,prefix,suffix,staleSuffix,duration,directionTrend,reducedMotion,textStyle,script,maxFontSizeMultiplier]);
},sameReadoutProps);
