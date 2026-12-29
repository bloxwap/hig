"use client";
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {appendTrailSample,appendLiveTail,beginTrail,fillTrail,historyPath,visibleFrames} from './chart-renderer.js';
import {nativeMetrics as tokens} from '@bloxwap/hig/tokens/native-metrics';
import {p3ColorChannels} from '@bloxwap/hig/tokens';
import * as en from '@bloxwap/hig/contracts/messages';
import {useHIG,useColors} from '@bloxwap/hig/react/provider';
import {NumberFlow} from '@bloxwap/hig/react/animated-number';
import {ALTIMETER_FLOW_PX,ALTIMETER_SAMPLE_MS,ALTIMETER_TICK_PX,gridPhase,labelDecimalsFor,ladderPrices,priceTween,tickSpacingFor,type AltimeterTick} from './altimeter-model.js';
import {drawPlusGrid,monoFallback,monoFont} from './plus-grid.js';
import {bitcoinPrice,type AltimeterFeed} from './bitcoin-price.js';
import type {TargetLabelInsets} from './outcome-model.js';
import {targetLayout,targetCrossings,validTargets,type AltimeterTarget} from './altimeter-targets.js';
import {ALTIMETER_BURST_COOLDOWN_MS,burstAtPill} from './altimeter-burst.js';
import {motionBlurCopy,motionBlurMaxLength,motionBlurTravel,motionBlurWeight} from '@bloxwap/hig/contracts/motion-blur';
import {createLadderBlurGL,type LadderBlurGL} from './ladder-blur-gl.js';

import type {AltimeterPosition} from './altimeter-core.js';
export type {AltimeterPosition} from './altimeter-core.js';

export interface AltimeterChartProps extends Omit<React.HTMLAttributes<HTMLElement>,'children'> {
 /** Text alternative shown as the figure's caption, for example what the chart tracks and where the price comes from. */
 summary:string;
 /** Suspend chart frames while an opaque overlay covers the plot. */
 paused?:boolean;
 /** Latest price, owned by the host. `null` reads as waiting for a price. Omit it to use `feed`. */
 price?:number|null;
 /** Live price source, used only while `price` is omitted. Defaults to `bitcoinPrice`. Keep its identity stable. */
 feed?:AltimeterFeed;
 /** Shade the trail to break-even and color the capsule by actual P&L. */
 position?:AltimeterPosition;
 /** Chart height in pixels. Default 320. */
 height?:number;
 /** Format of the current price and the ladder. Defaults to US dollars with the digits the ladder needs. */
 priceOptions?:Intl.NumberFormatOptions;
 /** Horizontal dotted levels with optional right-aligned labels and CSS colors. Offscreen labels pin and stack at the edges. Use stable, unique IDs. */
 targets?:readonly AltimeterTarget[];
 /** Top and bottom clearance for target text only. Defaults to 8 per edge. */
 targetLabelInsets?:TargetLabelInsets;
 /** DEGEN: shake the live pill and burst particles on target crossings. Off by default; suppressed by reduced motion. */
 degen?:boolean;
 /** Called with each DEGEN burst: the target the displayed price just crossed and the direction it moved. Shares the burst's cooldown and reduced-motion rule. */
 onTargetCross?:(target:AltimeterTarget,direction:'up'|'down')=>void;
 /** Smear the price ladder and the pill's rolling digits along their motion while the price moves fast, as a camera would, and draw them sharp at rest. Off under reduced motion. Default `true`. */
 motionBlur?:boolean;
}

/** Inset of the ladder's tick marks from the chart edges. */
const PAD=18;
/** Length of a ladder tick mark, and the gap between the pill and the trailing edge. */
const EDGE=8;
/** Trailing copies of the ladder for its motion blur. A canvas draws them cheaply, and five close together read as a smear where two far apart read as a double image. */
const LADDER_BLUR_COPIES=5;
const NO_TARGETS:readonly AltimeterTarget[]=[];
const gainP3=`color(display-p3 ${p3ColorChannels.positive.join(' ')})`;
const lossP3=`color(display-p3 ${p3ColorChannels.negative.join(' ')})`;
const transparent=(color:string)=>/^#[0-9a-f]{6}$/i.test(color)?`${color}00`:'transparent';
const RETURN_RATIO_OPTIONS:Intl.NumberFormatOptions=/* @__PURE__ */ Object.freeze({style:'percent',minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'exceptZero'});
type BreakEvenShade={tip:number;bottom:number;color:string;gradient:CanvasGradient};
const breakEvenShades=/* @__PURE__ */ new WeakMap<CanvasRenderingContext2D,BreakEvenShade>();
const canvasFonts=/* @__PURE__ */ new WeakMap<CanvasRenderingContext2D,{requested:string;resolved:string}>();
const setCanvasFont=(ctx:CanvasRenderingContext2D,font:string)=>{
 const cached=canvasFonts.get(ctx);
 if(cached&&cached.requested===font&&cached.resolved===ctx.font)return;
 ctx.font=font;
 canvasFonts.set(ctx,{requested:font,resolved:ctx.font});
};
const breakEvenGradient=(ctx:CanvasRenderingContext2D,tip:number,bottom:number,color:string)=>{
 const y0=Math.round(tip),y1=Math.round(bottom);
 const cached=breakEvenShades.get(ctx);
 if(cached&&cached.tip===y0&&cached.bottom===y1&&cached.color===color)return cached.gradient;
 const gradient=ctx.createLinearGradient(0,y0,0,y1);
 gradient.addColorStop(0,color);gradient.addColorStop(1,transparent(color));
 breakEvenShades.set(ctx,{tip:y0,bottom:y1,color,gradient});
 return gradient;
};
const usable=(price:number|null|undefined):price is number=>price!=null&&Number.isFinite(price)&&price>0;
const positionColor=(value:number,colors:ReturnType<typeof useColors>)=>
 !Number.isFinite(value)||value===0?colors.muted:value>0?colors.positive:colors.negative;
const formatter=(locale:string,options:Intl.NumberFormatOptions|undefined,decimals:number)=>new Intl.NumberFormat(locale,{style:'currency',currency:'USD',minimumFractionDigits:decimals,maximumFractionDigits:decimals,...options});
const optionsKeyOf=(options:Intl.NumberFormatOptions|undefined)=>{
 if(!options)return '';
 let out='';
 for(const key in options){const value=(options as Record<string,unknown>)[key];if(value!==undefined)out+=`${key}=${String(value)};`;}
 return out;
};

export interface AltimeterFrame {
 width:number;height:number;now:number;
 /** Grid offset in (-50, 0]. */
 phase:number;
 ticks:readonly AltimeterTick[];
 /** Eased price held at the vertical center; `NaN` while waiting. */
 display:number;
 anchor:number;spacing:number;
 breakEvenPrice?:number;
 colors:{grid:string;ladder:string;line:string};
 label:(price:number)=>string;
 /** Resolved font stack for the ladder labels. Defaults to the mono family by name. */
 font?:string;
 /** Optional text-width cache for a live renderer; invalidated when the resolved font changes. */
 labelWidth?:(text:string)=>number;
 /** Vertical text bounds of target labels; colliding ladder numbers yield to them. */
 targetLabelBounds?:readonly (readonly [number,number])[];
 /** How far the ladder moves in one shutter, in pixels (down is positive), for its motion blur. Zero or omitted draws it sharp. */
 ladderTravel?:number;
 /** Draw the ladder here instead, with no blur copies, for a GPU pass to smear (`createLadderBlurGL`). It must have the frame's size and transform. */
 ladderContext?:CanvasRenderingContext2D;
 /** Skip redrawing the separate GPU ladder canvas when its inputs have not changed since the last frame; supply the previous trailEnd. */
 skipLadder?:boolean;
 /** Draw only the 8px edge tick marks (and their blur copies) when `skipLadder` is true and a GPU strip draws the ladder labels. */
 ticksOnly?:boolean;
 /** Cached trailEnd returned when `skipLadder` is true. */
 cachedTrailEnd?:number;
}
/** Paints one frame (grid, ladder, trail) and returns the x where the trail ends and the price pill begins. */
export function drawAltimeter(ctx:CanvasRenderingContext2D,frame:AltimeterFrame):number{
 const {width,height,display,spacing}=frame;
 ctx.clearRect(0,0,width,height);
 ctx.lineJoin='round';
 drawPlusGrid(ctx,width,height,frame.phase,frame.colors.grid);
 const right=width-PAD;
 if(!(display>0)||!(spacing>0))return right-100;
 const center=height/2,yFor=(price:number)=>center-((price-display)/spacing)*ALTIMETER_TICK_PX;
 let trailEnd:number;
 if(frame.skipLadder&&frame.cachedTrailEnd!==undefined){
  trailEnd=frame.cachedTrailEnd;
  if(frame.ticksOnly){
   const reach=(center/ALTIMETER_TICK_PX+1)*spacing;
   const first=Math.ceil((display-reach-frame.anchor)/spacing),last=Math.floor((display+reach-frame.anchor)/spacing);
   if(last>=first){
    const count=Math.min(200,last-first+1),startY=yFor(frame.anchor+first*spacing);
    ctx.strokeStyle=frame.colors.ladder;ctx.lineWidth=1;ctx.globalAlpha=.75;
    ctx.beginPath();
    for(let i=0;i<count;i++){const y=startY-i*ALTIMETER_TICK_PX;ctx.moveTo(PAD-EDGE,y);ctx.lineTo(PAD,y);ctx.moveTo(right,y);ctx.lineTo(right+EDGE,y);}
    ctx.stroke();
    const travel=frame.ladderTravel??0;
    if(motionBlurWeight(travel)>0){
     for(let index=1;index<=LADDER_BLUR_COPIES;index++){
      const copy=motionBlurCopy(travel,index,LADDER_BLUR_COPIES);
      ctx.globalAlpha=.75*copy.opacity;ctx.beginPath();
      for(let i=0;i<count;i++){const y=startY-i*ALTIMETER_TICK_PX+copy.offset;ctx.moveTo(PAD-EDGE,y);ctx.lineTo(PAD,y);ctx.moveTo(right,y);ctx.lineTo(right+EDGE,y);}
      ctx.stroke();
     }
    }
    ctx.globalAlpha=1;
   }
  }
 }else{
  const reach=(center/ALTIMETER_TICK_PX+1)*spacing,prices=ladderPrices(frame.anchor,spacing,display-reach,display+reach);
  const font=`13px ${frame.font??monoFallback}`;
  // Reassigning the canvas font can synchronously resolve document styles, even if the font is unchanged.
  setCanvasFont(ctx,font);
  // The ladder goes to its own layer when a GPU pass blurs it; otherwise it is drawn here, under the trail.
  const ink=frame.ladderContext??ctx;
  if(ink!==ctx){ink.clearRect(0,0,width,height);setCanvasFont(ink,font);}
  ink.textAlign='right';ink.textBaseline='middle';
  ink.globalAlpha=.75;ink.strokeStyle=frame.colors.ladder;ink.fillStyle=frame.colors.ladder;
  const travel=ink===ctx?frame.ladderTravel??0:0,blurring=motionBlurWeight(travel)>0;
  const texts=blurring?new Array<string>(prices.length):undefined;
  let widest=0;
  ink.beginPath();
  for(let i=0;i<prices.length;i++){
   const price=prices[i]!,y=yFor(price),text=frame.label(price);
   if(texts)texts[i]=text;
   ink.moveTo(PAD-EDGE,y);ink.lineTo(PAD,y);ink.moveTo(right,y);ink.lineTo(right+EDGE,y);
   if(!frame.targetLabelBounds?.some(([top,bottom])=>y+7>top-2&&y-7<bottom+2))ink.fillText(text,right-14,y);
   widest=Math.max(widest,frame.labelWidth?.(text)??ink.measureText(text).width);
  }
  ink.stroke();
  // Motion blur: faded copies of the ticks and labels trailing behind the ladder, as long as it moves in one shutter.
  if(blurring)for(let index=1;index<=LADDER_BLUR_COPIES;index++){
   const copy=motionBlurCopy(travel,index,LADDER_BLUR_COPIES);
   ctx.globalAlpha=.75*copy.opacity;ctx.beginPath();
   for(let i=0;i<prices.length;i++){
    const y=yFor(prices[i]!)+copy.offset;
    ctx.moveTo(PAD-EDGE,y);ctx.lineTo(PAD,y);ctx.moveTo(right,y);ctx.lineTo(right+EDGE,y);
    if(!frame.targetLabelBounds?.some(([top,bottom])=>y+7>top-2&&y-7<bottom+2))ctx.fillText(texts![i]!,right-14,y);
   }
   ctx.stroke();
  }
  ink.globalAlpha=1;
  // The trail stops short of the ladder labels; the pill covers the rest of the row.
  trailEnd=Math.max(PAD+40,right-Math.max(100,Math.ceil(widest)+22));
 }
 const history=historyPath(ctx,frame.ticks,frame.now,PAD,trailEnd,yFor,yFor(frame.anchor),spacing,frame.anchor);
 if(!history)return trailEnd;
 const end=trailEnd-history.dx,tip=center-history.dy;
 ctx.lineWidth=2.5;
 beginTrail(ctx,history,frame.ticks,PAD,trailEnd,frame.colors.line);
 appendLiveTail(ctx,history.last,end,tip);ctx.stroke();
 if(usable(frame.breakEvenPrice)){
  const baseline=yFor(frame.breakEvenPrice);
  if(baseline!==center){
   const bottom=Math.max(0,Math.min(height,baseline));
   ctx.fillStyle=breakEvenGradient(ctx,tip,bottom-history.dy,frame.colors.line);ctx.globalAlpha=.5;
   fillTrail(ctx,history,end,tip,baseline-history.dy,frame.breakEvenPrice,height);
   ctx.globalAlpha=1;
  }
 }
 if(history.cached)ctx.restore();
 return trailEnd;
}

/**
 * The Bloxwap live chart on its own: a grid of plus marks and a price trail that flow left at 50px per second, a
 * price ladder that keeps the current price at the vertical center, and the current price at the trail's tip. It
 * accepts optional target lines and opt-in DEGEN crossing feedback. Web only.
 */
export function AltimeterChart({summary,paused=false,price,feed=bitcoinPrice,height=320,priceOptions,position,targets=NO_TARGETS,targetLabelInsets,degen=false,onTargetCross,motionBlur=true,style,...props}:AltimeterChartProps){
 const {locale,messages,reducedMotion,primaryColor}=useHIG();
 const theme=useColors();
 const [supportsP3,setSupportsP3]=useState(false);
 useEffect(()=>{const wide=globalThis.CSS?.supports?.('color',gainP3)??false;setSupportsP3(wide);},[]);
 const colors=useMemo(()=>supportsP3?{...theme,positive:gainP3,negative:lossP3,action:primaryColor?theme.action:gainP3}:theme,[theme,supportsP3,primaryColor]);
 const pauseFrames=useRef<((paused:boolean)=>void)|undefined>(undefined);
 const initiallyPaused=useRef(paused);
 useEffect(()=>{initiallyPaused.current=paused;pauseFrames.current?.(paused);},[paused]);
 const box=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),gpuCanvas=useRef<HTMLCanvasElement>(null),pill=useRef<HTMLSpanElement>(null);
 const targetRows=useRef(new Map<string,HTMLDivElement>()),targetLabels=useRef(new Map<string,HTMLSpanElement>()),effects=useRef<HTMLDivElement>(null);
 const rowRefs=useRef(new Map<string,(node:HTMLDivElement|null)=>void>()),labelRefs=useRef(new Map<string,(node:HTMLSpanElement|null)=>void>());
 const rowRefFor=(id:string)=>{let cb=rowRefs.current.get(id);if(!cb){cb=node=>{if(node)targetRows.current.set(id,node);else{targetRows.current.delete(id);rowRefs.current.delete(id);}};rowRefs.current.set(id,cb);}return cb;};
 const labelRefFor=(id:string)=>{let cb=labelRefs.current.get(id);if(!cb){cb=node=>{if(node)targetLabels.current.set(id,node);else{targetLabels.current.delete(id);labelRefs.current.delete(id);}};labelRefs.current.set(id,cb);}return cb;};
 const levels=useMemo(()=>validTargets(targets),[targets]);
 const crossings=useMemo(()=>targetCrossings({immutableTargets:true}),[]),cancelBurst=useRef<(()=>void)|undefined>(undefined);
 const onCross=useRef(onTargetCross);onCross.current=onTargetCross;
 const [stale,setStale]=useState(false);
 const controlled=price!==undefined;
 const latest=useRef<number|null>(usable(price)?price:null);
 const [reading,setReading]=useState<number|null>(()=>usable(price)?price:null);
 const digits=reading==null?2:labelDecimalsFor(tickSpacingFor(reading),reading);
 const priceOptionsKey=useMemo(()=>optionsKeyOf(priceOptions),[priceOptions]);
 const readingOptions=useMemo(():Intl.NumberFormatOptions=>({style:'currency',currency:'USD',minimumFractionDigits:digits,maximumFractionDigits:digits,...priceOptions}),[digits,priceOptionsKey]);
 const capsuleColor=position?positionColor(position.pnl,colors):colors.action;
 const capsule=position?.capsule;
 const pillValue=typeof capsule==='object'?capsule.returnRatio:capsule==='pnl'?position?.pnl:reading;
 const pnlCurrency=priceOptions?.currency??'USD';
 const pnlOptions=useMemo(():Intl.NumberFormatOptions=>({style:'currency',currency:pnlCurrency,signDisplay:'exceptZero'}),[pnlCurrency]);
 const pillOptions:Intl.NumberFormatOptions=typeof capsule==='object'?RETURN_RATIO_OPTIONS:capsule==='pnl'?pnlOptions:readingOptions;
 const targetFormat=useMemo(()=>new Intl.NumberFormat(locale,readingOptions),[locale,readingOptions]);
 const formattedLevels=useMemo(()=>levels.map(level=>({level,formatted:targetFormat.format(level.price)})),[levels,targetFormat]);
 // The frame loop reads the newest props without restarting, so a re-render never clears the trail.
 const settings=useRef({colors,locale,priceOptions,optionsKey:priceOptionsKey,reducedMotion,levels,degen,position,targetLabelInsets,motionBlur});
 useEffect(()=>{settings.current={colors,locale,priceOptions,optionsKey:priceOptionsKey,reducedMotion,levels,degen,position,targetLabelInsets,motionBlur};if(controlled)latest.current=usable(price)?price:null;},[colors,locale,priceOptions,priceOptionsKey,reducedMotion,levels,degen,position,targetLabelInsets,motionBlur,controlled,price]);
 useEffect(()=>{if(!degen||reducedMotion){cancelBurst.current?.();cancelBurst.current=undefined;}},[degen,reducedMotion]);
 useEffect(()=>{
  if(controlled){setStale(false);return;}let alive=true;let deadline:ReturnType<typeof setTimeout>|undefined;
  latest.current=null;setStale(false);
  const expire=()=>{if(alive){latest.current=null;setStale(true);}};
  deadline=setTimeout(expire,30_000);
  const stop=feed(next=>{if(alive&&usable(next)){latest.current=next;setStale(false);clearTimeout(deadline);deadline=setTimeout(expire,30_000);}},expire);
  return()=>{alive=false;clearTimeout(deadline);stop();};
 },[controlled,feed]);
 useEffect(()=>{
  const surface=canvas.current!,container=box.current!;
  let context:CanvasRenderingContext2D|null=null;
  try{context=surface.getContext('2d',{colorSpace:'display-p3'});}catch{/* Older engines may reject the colour space. */}
  if(!context){try{context=surface.getContext('2d');}catch{/* The caption and price reading remain available. */}}
  // The ladder's motion blur on the GPU: lazily initialized on the first fast frame that actually blurs, rendering ONLY the
  // narrow right ladder strip into a vertically padded texture translated via shader uniforms so steady-state ticks need zero
  // per-frame fillText and zero texSubImage2D uploads. Without WebGL2 the chart keeps its 2D canvas blur copies.
  let gpu:LadderBlurGL|null=null,gpuAttempted=false,ladderSurface:HTMLCanvasElement|null=null,ladderContext:CanvasRenderingContext2D|null=null;
  const gpuSurface=gpuCanvas.current;
  const ensureGpu=()=>{
   if(gpuAttempted)return gpu;
   gpuAttempted=true;
   if(gpuSurface&&typeof document!=='undefined'){
    const created=createLadderBlurGL(gpuSurface);
    if(created){
     ladderSurface=document.createElement('canvas');
     try{ladderContext=ladderSurface.getContext('2d',{colorSpace:'display-p3'});}catch{ladderContext=null;}
     ladderContext??=ladderSurface.getContext('2d');
     if(!ladderContext){created.dispose();ladderSurface=null;return null;}
     gpu=created;
    }
   }
   return gpu;
  };
  let layeredLast=false,hasBaked=false,bakedDisplay=0,bakedMarginDev=0,bakedStripLeft=0,bakedStripCssW=0,bakedTrailEnd=0,bakedStaticKey='';
  let lastGpuDeltaY=NaN,lastGpuWeight=0,lastGpuTravel=0,lastGpuBoundsVersion=-1;
  let lastGpuLeftCss='',lastGpuWidthCss='',lastGpuHeightCss='',lastPillLeft='';
  let width=container.clientWidth,sampled=-Infinity,shown:number|null|undefined;
  let lastFrame=-Infinity,lastBurst=-Infinity;
  crossings.reset();
  const observer=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(entries=>{width=entries[0].contentRect.width;});
  observer?.observe(container);
  // The canvas cannot read CSS variables, so it takes the font stack the box resolved, again once fonts load.
  let font=monoFallback;
  const widths=new Map<string,number>();
  const readFont=()=>{const resolved=typeof getComputedStyle==='function'?getComputedStyle(container).fontFamily:'';if(resolved)font=resolved;widths.clear();hasBaked=false;};
  readFont();document.fonts?.ready.then(readFont).catch(()=>{});
  const motion=priceTween();let display=NaN;
  const layout=targetLayout({reuseSettled:true});
  let appliedPositions:ReturnType<typeof layout.update>|undefined;
  let targetLabelBounds:(readonly [number,number])[]=[],targetBoundsVersion=0;
  let gpuHideBands:(readonly [number,number])[]|undefined,gpuHideBandsVersion=-1,gpuHideBandsRatio=0;
  let ticks:AltimeterTick[]=[],anchor=NaN,spacing=0,format:Intl.NumberFormat|undefined,formatKey='';
  const labels=new Map<number,string>();
  const labelFor=(value:number)=>{let text=labels.get(value);if(text===undefined){text=format!.format(value);labels.set(value,text);}return text;};
  const labelWidthFor=(text:string)=>{let size=widths.get(text);if(size===undefined){size=context!.measureText(text).width;widths.set(text,size);}return size;};
  const frameColors={grid:'',ladder:'',line:''};
  const show=(next:number|null)=>{if(next!==shown){shown=next;setReading(next);}};
  const step=(now:number)=>{
   const {colors,locale,priceOptions,optionsKey,reducedMotion,levels,degen,position,targetLabelInsets,motionBlur:blur}=settings.current,target=latest.current;
   const previousDisplay=display,previousSpacing=spacing,elapsed=now-lastFrame;
   const resumed=now-lastFrame>2000;lastFrame=now;
   if(resumed){crossings.reset();cancelBurst.current?.();}
   if(target==null){display=NaN;motion.reset();ticks=[];sampled=-Infinity;show(null);crossings.reset();cancelBurst.current?.();}
   else{
    display=motion.update(target,now,reducedMotion||resumed);
    // Re-anchor the ladder before a drifting price runs past its ticks.
    if(!(spacing>0)||Math.abs(display-anchor)/spacing>40){spacing=tickSpacingFor(display);anchor=Math.round(display/spacing)*spacing;labels.clear();widths.clear();}
    const key=`${locale}|${optionsKey}|${labelDecimalsFor(spacing,display)}`;
    if(key!==formatKey||!format){formatKey=key;format=formatter(locale,priceOptions,labelDecimalsFor(spacing,display));labels.clear();widths.clear();}
    if(now-sampled>=ALTIMETER_SAMPLE_MS){
     const keep=(Math.max(width,0)/ALTIMETER_FLOW_PX)*1000+2000;
     // Start flat, and again after a pause (a hidden tab stops the frames), so no line bridges the gap.
     if(now-sampled>2000)ticks=[];
     appendTrailSample(ticks,{t:now,p:display},now-keep);
     sampled=now;show(target);
    }
   }
   const positions=layout.update(levels,display,spacing,height,now,reducedMotion||resumed,targetLabelInsets);
   const crossed=target==null?[]:crossings.update(display,levels,degen&&!reducedMotion);
   const hit=crossed.at(-1);
   const shouldBurst=!!(pill.current&&hit&&degen&&!reducedMotion&&now-lastBurst>=ALTIMETER_BURST_COOLDOWN_MS&&effects.current);
   // Read pill layout geometry before DOM style writes below to avoid forcing a synchronous layout flush.
   const pillMeasure=shouldBurst&&pill.current?{width:pill.current.offsetWidth,height:pill.current.offsetHeight,top:pill.current.offsetTop}:undefined;
   if(positions!==appliedPositions){
    appliedPositions=positions;
    targetBoundsVersion++;
    targetLabelBounds=[];
    for(const {labelTop} of positions.values())if(labelTop!==undefined)targetLabelBounds.push([labelTop,labelTop+18]);
    for(const level of levels){
     const row=targetRows.current.get(level.id);if(!row)continue;
     const label=targetLabels.current.get(level.id);
     const position=positions.get(level.id);
     if(!position){row.style.visibility='hidden';if(label)label.style.visibility='hidden';continue;}
     const {anchor,labelTop,pinned}=position;
     row.style.visibility=pinned?'hidden':'visible';
     row.style.transform=`translateY(${anchor}px)`;
     row.style.borderTopColor=pinned?'transparent':'currentColor';
     if(pinned){if(row.dataset.higAltimeterPinned!==pinned)row.dataset.higAltimeterPinned=pinned;}
     else if(row.dataset.higAltimeterPinned)delete row.dataset.higAltimeterPinned;
     // Line tracking is immediate. Only the side offset eases, before collision and edge constraints.
     if(label&&labelTop!==undefined){
      label.style.visibility='visible';
      label.style.transform=`translateY(${labelTop}px)`;
     }
    }
   }
   let trailEnd:number|undefined;
   // Keep DOM writes together; the canvas and labels use the same resolved geometry.
   if(context&&width>0){
    const ratio=window.devicePixelRatio||1,w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
    if(surface.width!==w)surface.width=w;
    if(surface.height!==h)surface.height=h;
    context.setTransform(ratio,0,0,ratio,0,0);
    const spread=position&&usable(position.breakEvenPrice)&&target!=null?(target-position.breakEvenPrice)*(position.side==='short'?-1:1):0;
    // A frame that re-scaled the ladder or resumed from a pause jumped rather than moved: it is drawn sharp.
    const ladderTravel=blur&&!reducedMotion&&!resumed&&spacing===previousSpacing&&spacing>0?motionBlurTravel((display-previousDisplay)/spacing*ALTIMETER_TICK_PX,elapsed):0;
    const travelWeight=blur&&!reducedMotion?motionBlurWeight(ladderTravel):0;
    const activeGpu=travelWeight>0?ensureGpu():gpu;
    const useGpu=travelWeight>0&&!!activeGpu&&!!ladderSurface&&!!ladderContext&&display>0&&spacing>0;
    frameColors.grid=colors.nested;frameColors.ladder=colors.muted;frameColors.line=position?positionColor(spread,colors):colors.action;
    if(useGpu&&activeGpu&&ladderSurface&&ladderContext){
     const right=width-PAD,fontStr=`13px ${font}`;
     const useShaderHide=targetLabelBounds.length<=8;
     const staticKey=useShaderHide
      ?`${anchor}|${spacing}|${w}|${h}|${ratio}|${font}|${colors.muted}|${formatKey}`
      :`${anchor}|${spacing}|${w}|${h}|${ratio}|${font}|${colors.muted}|${formatKey}|${targetBoundsVersion}|${Math.round(((display-anchor)/spacing)*ALTIMETER_TICK_PX*ratio*4)}`;
     const deltaYDev=hasBaked?((display-bakedDisplay)/spacing)*ALTIMETER_TICK_PX*ratio:Infinity;
     const maxDriftDev=hasBaked?Math.max(0,bakedMarginDev-Math.ceil(motionBlurMaxLength*ratio)):-1;
     const reuse=hasBaked&&staticKey===bakedStaticKey&&useShaderHide&&Math.abs(deltaYDev)<=maxDriftDev;
     if(!reuse){
      const maxTexH=Math.min(activeGpu.maxTextureSize,4096);
      const maxMarginDev=Math.max(0,Math.floor((maxTexH-h)/2));
      const wantedMarginDev=useShaderHide?Math.ceil((Math.min(height,1024)+motionBlurMaxLength)*ratio):0;
      const marginDev=Math.min(wantedMarginDev,maxMarginDev);
      const marginCss=marginDev/ratio,texH=h+2*marginDev,center=height/2;
      const bakeReach=((center+marginCss)/ALTIMETER_TICK_PX+1)*spacing;
      const prices=ladderPrices(anchor,spacing,display-bakeReach,display+bakeReach);
      setCanvasFont(context,fontStr);
      let widest=0;
      const texts=new Array<string>(prices.length);
      for(let i=0;i<prices.length;i++){const text=labelFor(prices[i]!);texts[i]=text;widest=Math.max(widest,labelWidthFor(text));}
      // Size the GPU strip tightly around ONLY the ladder labels; both left & right 8px ticks draw cheaply on the 2D canvas.
      const stripRight=Math.min(width,Math.ceil(right-14+2));
      const stripLeft=Math.max(0,Math.floor(right-14-Math.ceil(widest)-2));
      const stripCssW=Math.max(1,stripRight-stripLeft),stripW=Math.max(1,Math.round(stripCssW*ratio));
      const trailEndForBake=Math.max(PAD+40,right-Math.max(100,Math.ceil(widest)+22));
      if(ladderSurface.width!==stripW)ladderSurface.width=stripW;
      if(ladderSurface.height!==texH)ladderSurface.height=texH;
      ladderContext.setTransform(1,0,0,1,0,0);
      ladderContext.clearRect(0,0,stripW,texH);
      ladderContext.setTransform(ratio,0,0,ratio,-stripLeft*ratio,marginDev);
      setCanvasFont(ladderContext,fontStr);
      ladderContext.textAlign='right';ladderContext.textBaseline='middle';
      ladderContext.globalAlpha=.75;ladderContext.fillStyle=colors.muted;
      const bakeHide=useShaderHide?undefined:targetLabelBounds;
      for(let i=0;i<prices.length;i++){
       const y=center-((prices[i]!-display)/spacing)*ALTIMETER_TICK_PX;
       if(!bakeHide?.some(([top,bottom])=>y+7>top-2&&y-7<bottom+2))ladderContext.fillText(texts[i]!,right-14,y);
      }
      ladderContext.globalAlpha=1;
      hasBaked=true;bakedDisplay=display;bakedMarginDev=marginDev;
      bakedStripLeft=stripLeft;bakedStripCssW=stripCssW;bakedTrailEnd=trailEndForBake;bakedStaticKey=staticKey;
     }
     const leftCss=`${bakedStripLeft}px`,widthCss=`${bakedStripCssW}px`,heightCss=`${height}px`;
     if(lastGpuLeftCss!==leftCss){gpuSurface!.style.left=leftCss;lastGpuLeftCss=leftCss;}
     if(lastGpuWidthCss!==widthCss){gpuSurface!.style.width=widthCss;lastGpuWidthCss=widthCss;}
     if(lastGpuHeightCss!==heightCss){gpuSurface!.style.height=heightCss;lastGpuHeightCss=heightCss;}
     trailEnd=drawAltimeter(context,{width,height,now,phase:reducedMotion?0:gridPhase(now),ticks,display,anchor,spacing,font,targetLabelBounds,ladderTravel,skipLadder:true,ticksOnly:true,cachedTrailEnd:bakedTrailEnd,breakEvenPrice:position?.breakEvenPrice,colors:frameColors,label:labelFor,labelWidth:labelWidthFor});
     const capped=Math.max(-motionBlurMaxLength,Math.min(motionBlurMaxLength,ladderTravel));
     const currentDeltaYDev=reuse?deltaYDev:0;
     if(!reuse||!layeredLast||currentDeltaYDev!==lastGpuDeltaY||capped!==lastGpuTravel||travelWeight!==lastGpuWeight||targetBoundsVersion!==lastGpuBoundsVersion){
      const tickPitch=ALTIMETER_TICK_PX*ratio;
      const rawOrigin=(height/2-((anchor-display)/spacing)*ALTIMETER_TICK_PX)*ratio;
      const tickOriginY=((rawOrigin%tickPitch)+tickPitch)%tickPitch;
      if(useShaderHide&&targetLabelBounds.length>0){
       if(gpuHideBandsVersion!==targetBoundsVersion||gpuHideBandsRatio!==ratio){
        gpuHideBands=targetLabelBounds.map(([top,bottom])=>[(top-9)*ratio,(bottom+9)*ratio] as const);
        gpuHideBandsVersion=targetBoundsVersion;gpuHideBandsRatio=ratio;
       }
      }else{
       gpuHideBands=undefined;
      }
      activeGpu.draw(ladderSurface,capped*ratio,travelWeight,!reuse,{
       viewHeight:h,
       offsetY:bakedMarginDev-currentDeltaYDev,
       tickPitch,
       tickOriginY,
       halfGlyph:11*ratio,
       labelMaxU:1.1,
       hideBands:gpuHideBands,
      });
      lastGpuDeltaY=currentDeltaYDev;lastGpuTravel=capped;lastGpuWeight=travelWeight;lastGpuBoundsVersion=targetBoundsVersion;
     }
     layeredLast=true;
    }else{
     trailEnd=drawAltimeter(context,{width,height,now,phase:reducedMotion?0:gridPhase(now),ticks,display,anchor,spacing,font,targetLabelBounds,ladderTravel:activeGpu?0:ladderTravel,breakEvenPrice:position?.breakEvenPrice,colors:frameColors,label:labelFor,labelWidth:labelWidthFor});
     if(layeredLast&&gpu){
      gpu.clear();layeredLast=false;lastGpuDeltaY=NaN;lastGpuWeight=0;lastGpuTravel=0;
     }
    }
   }
   if(pill.current&&trailEnd!==undefined){
    const left=`${trailEnd}px`;if(lastPillLeft!==left){pill.current.style.left=left;lastPillLeft=left;}
    if(shouldBurst&&hit&&effects.current){
     lastBurst=now;cancelBurst.current?.();
     const origin=pillMeasure&&pillMeasure.width>0&&pillMeasure.height>0?{width:pillMeasure.width,height:pillMeasure.height,x:trailEnd+pillMeasure.width/2,y:pillMeasure.top+pillMeasure.height/2}:undefined;
     cancelBurst.current=burstAtPill(pill.current,effects.current,hit.color??colors.action,display>previousDisplay?'up':'down',origin);
     onCross.current?.(hit,display>previousDisplay?'up':'down');
    }
   }
  };
  const frames=visibleFrames(container,step,initiallyPaused.current);
  pauseFrames.current=frames.setPaused;
  return ()=>{pauseFrames.current=undefined;frames.stop();observer?.disconnect();cancelBurst.current?.();gpu?.dispose();};
 },[height,controlled,controlled?undefined:feed]);
 return <figure {...props} style={{margin:0,inlineSize:'100%',minInlineSize:0,...style}}>
  <figcaption style={{marginBlockEnd:tokens.space.sm}}>{summary}</figcaption>
  <div ref={box} style={{position:'relative',height,overflow:'hidden',borderRadius:tokens.radius.xl,background:colors.background,fontFamily:monoFont,contain:'layout style paint'}}>
   {/* The ladder, smeared on the GPU while it moves; the chart's own canvas (grid and trail) draws over it. */}
   <canvas ref={gpuCanvas} aria-hidden data-hig-altimeter-ladder-gpu style={{position:'absolute',top:0,left:0,width:0,height:0,pointerEvents:'none'}}/>
   <canvas ref={canvas} aria-hidden style={{position:'absolute',inset:0,width:'100%',height:'100%'}}/>
   <div aria-hidden style={{position:'absolute',inset:0,pointerEvents:'none'}}>
    {formattedLevels.map(({level,formatted})=><React.Fragment key={level.id}>
     <div ref={rowRefFor(level.id)} data-hig-altimeter-target={level.id} style={{position:'absolute',top:0,left:0,right:0,visibility:'hidden',borderTop:'2px dotted currentColor',color:level.color??colors.action}}/>
     {level.label&&<span ref={labelRefFor(level.id)} data-hig-altimeter-target-label={level.id} dir='ltr' title={`${level.label} ${formatted}`} style={{position:'absolute',right:EDGE,top:0,visibility:'hidden',transform:'translateY(0px)',maxWidth:`calc(100% - ${EDGE*2}px)`,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',textAlign:'right',color:level.color??colors.action,fontSize:13,fontWeight:600,lineHeight:'18px',fontVariantNumeric:'tabular-nums',WebkitTextStroke:`2px ${colors.background}`,paintOrder:'stroke fill'}}><bdi style={{textTransform:'capitalize'}}>{level.label}</bdi>{' '}<bdi>{formatted}</bdi></span>}
    </React.Fragment>)}
   </div>
   {reading==null
    ?<p role='status' style={{position:'absolute',inset:0,margin:0,display:'grid',placeItems:'center',color:colors.muted,fontFamily:'var(--hig-font-sans, inherit)'}}>{stale?(messages.stale??en.stale):(messages.loadingChart??en.loadingChart)}</p>
    :<span ref={pill} data-hig-altimeter-price style={{position:'absolute',right:EDGE,top:height/2-18,height:36,minWidth:110,boxSizing:'border-box',display:'flex',alignItems:'center',justifyContent:'center',paddingInline:10,border:`1px solid ${capsuleColor}`,borderRadius:tokens.radius.pill,background:colors.background,color:capsuleColor,fontSize:16,fontWeight:600,lineHeight:1,fontVariantNumeric:'tabular-nums',whiteSpace:'nowrap',contain:'layout style'}}>{pillValue!=null&&Number.isFinite(pillValue)?<NumberFlow value={pillValue} options={pillOptions} motionBlur={motionBlur}/>:'—'}</span>}
   <div ref={effects} aria-hidden style={{position:'absolute',inset:0,pointerEvents:'none'}}/>
  </div>
  {formattedLevels.length>0&&<ul className='hig-sr-only'>{formattedLevels.map(({level,formatted})=><li key={level.id}>{level.label?`${level.label}: `:''}{formatted}</li>)}</ul>}
 </figure>;
}
