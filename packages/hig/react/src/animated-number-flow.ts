import {numberFlowEasingCSS,numberFlowEasingSamples,numberFlowGlyph,sampleNumberFlowEasing,type NumberFlowTimings} from '@bloxwap/hig/contracts/number-flow';
import {motionBlurCopy,motionBlurTravels,motionBlurWeight} from '@bloxwap/hig/contracts/motion-blur';
import {numberFlowAnchorSide} from './animated-number-model.js';

/** One timing as the Web Animations API takes it. `fallback` is the curve for a browser without `linear()`; `samples` is the curve's progress at equal steps of time, for the motion blur. */
export interface NumberFlowWebTiming {duration:number;easing:string;fallback:string;samples?:readonly number[];monotonic?:boolean}
export interface NumberFlowWebMotion {spin:NumberFlowWebTiming;transform:NumberFlowWebTiming;opacity:NumberFlowWebTiming}
/** One place's turn: how many glyphs, around a reel of what length, starting from which digit when the place is not already turning. */
export interface NumberFlowSpin {delta:number;length:number;from:number}
export function numberFlowWebMotion(timings:NumberFlowTimings):NumberFlowWebMotion{
 const web=({duration,easing}:NumberFlowTimings['spin']):NumberFlowWebTiming=>{
  const samples=numberFlowEasingSamples(easing);
  return {duration,easing:numberFlowEasingCSS(easing),fallback:numberFlowEasingCSS(easing,false),samples,monotonic:samples.every((value,index)=>!index||value>=samples[index-1])};
 };
 return {spin:web(timings.spin),transform:web(timings.transform),opacity:web(timings.opacity)};
}

interface Before {element:HTMLElement;left:number;top:number;opacity:number;text:string}
interface Extent {left:number;right:number}
type DomRefs=[HTMLElement[],HTMLElement|null,Map<string,HTMLElement>];
type Stable=[HTMLElement[],HTMLElement|null,DOMRect|undefined,number[],HTMLElement[]?];
/**
 * A movement in flight on one element: a strip's turn or a part's slide. `frames` are its keyframes as an additive animation;
 * `alone` is one that runs with nothing else on its element, as a plain animation between two positions.
 */
interface Turn {delta:number;frames:[string,string];key:string;animation:Animation;timing:NumberFlowWebTiming;alone:boolean;landed:()=>void}
interface Reel {frame:HTMLElement;strip:HTMLElement;origin:number;target:number;length:number;glyphs:readonly string[];active:Turn[];before?:HTMLElement;dest?:HTMLElement;after?:HTMLElement;blur?:Animation|null}
/** Height of a reel's row in ems: the line plus the fading edge above and below it (`--hig-number-flow-mask-height`, 0.15em by default). */
const ROW_EMS=1.3;
/**
 * Six trailing copies close together, so they read as one smear rather than a stack of digits. They are not softened: a
 * shadow's blur spreads in every direction, and the smear must stay vertical, along the roll.
 */
const BLUR_COPIES=6;
const shadow=(offset:number,opacity:number)=>`0px ${offset.toFixed(2)}px 0px color-mix(in srgb, currentColor ${(opacity*100).toFixed(1)}%, transparent)`;
/**
 * The motion blur of one turn as `text-shadow` keyframes on its strip, which every glyph inherits: faded copies of the glyphs
 * trailing behind the roll, as long as the distance the strip covers in one shutter at each moment of the turn (see
 * `@bloxwap/hig/contracts/motion-blur`). Null when the turn is never fast enough to smear.
 */
export function numberFlowBlurFrames(delta:number,rowPx:number,timing:NumberFlowWebTiming):string[]|null{
 const samples=timing.samples;if(!samples||!delta||!(rowPx>0))return null;
 // A ticker board turns the same few deltas at one type size over and over: the frames of a turn are worked out once.
 let turns=blurFrames.get(samples);if(!turns){turns=new Map();blurFrames.set(samples,turns);}
 const key=`${delta}|${rowPx}|${timing.duration}`;
 if(turns.has(key))return turns.get(key)!;
 // The strip moves up for a positive turn: its offset starts a row per glyph below where it rests and comes back to zero.
 const travels=motionBlurTravels(samples,-delta*rowPx,timing.duration);
 let last=-1;for(let index=0;index<travels.length;index++)if(motionBlurWeight(travels[index])>0)last=index;
 const frames=last<0?null:travels.map(travel=>Array.from({length:BLUR_COPIES},(_,index)=>{const copy=motionBlurCopy(travel,index+1,BLUR_COPIES);return shadow(copy.offset,copy.opacity);}).join(', '));
 if(frames)blurEnds.set(frames,Math.min(frames.length-1,last+1));
 if(turns.size>=BLUR_TURNS)turns.delete(turns.keys().next().value!);
 turns.set(key,frames);
 return frames;
}
/**
 * The first frame from which a turn's blur shows nothing until it ends. Past it the strip is too slow to smear, but a
 * `text-shadow` animation still restyles and repaints its strip every frame, so the blur is played only up to that frame,
 * over the same share of the turn: it looks the same and stops costing anything once the smear has gone.
 */
const blurEnds=new WeakMap<string[],number>();
/** The frames of the turns last worked out, by the curve they sample: a turn is its delta, its row height and its duration. */
const blurFrames=new WeakMap<readonly number[],Map<string,string[]|null>>(),BLUR_TURNS=128;
/**
 * Parsed `KeyframeEffect`s with no target, copied onto elements via `new KeyframeEffect(source)` to skip repeated keyframe
 * parsing across spins, slides, fades, blur and slide readouts. Reset whenever `KeyframeEffect` changes (test doubles).
 */
const effects=new Map<string,KeyframeEffect>(),EFFECT_CAP=128;
let effectsFor:unknown;
// Copying needs the effect constructor and an animation that takes one: a browser from before 2020, or a test double for
// `animate`, plays with `animate` instead. An element in another document (an iframe) does too, since the source was
// parsed in this one.
const copyable=(element:HTMLElement)=>typeof KeyframeEffect==='function'&&typeof Animation==='function'&&typeof document!=='undefined'&&element.ownerDocument===document;
function getEffect(key:string,keyframes:PropertyIndexedKeyframes|Keyframe[],options:KeyframeAnimationOptions){
 if(effectsFor!==KeyframeEffect){effects.clear();effectsFor=KeyframeEffect;}
 let source=effects.get(key);
 if(!source){
  source=new KeyframeEffect(null,keyframes,options);
  if(effects.size>=EFFECT_CAP)effects.delete(effects.keys().next().value!);
  effects.set(key,source);
 }
 return source;
}
function launchEffect(source:KeyframeEffect,element:HTMLElement):Animation{
 const effect=new KeyframeEffect(source);effect.target=element;
 const animation=new Animation(effect,document.timeline);animation.play();
 return animation;
}
function withEasing<T>(timing:NumberFlowWebTiming,run:(easing:string)=>T):T|null{
 try{return run(sampledEasing?timing.easing:timing.fallback);}
 catch{if(!sampledEasing||timing.easing===timing.fallback)return null;sampledEasing=false;try{return run(timing.fallback);}catch{return null;}}
}
/** Plays a cached slide readout effect on `element`, falling back to `element.animate` where effects cannot be copied. */
export function playSlideEffect(element:HTMLElement,key:string,keyframes:Keyframe[],options:KeyframeAnimationOptions):Animation|null{
 return copyable(element)?launchEffect(getEffect(key,keyframes,options),element):element.animate?.(keyframes,options)??null;
}
const box=(element:Element)=>element.getBoundingClientRect();
const moved=(delta:number)=>Math.abs(delta)>0.01;
const span=(className:string)=>{const element=document.createElement('span');element.className=className;return element;};
/** Updates one persistent slot `<span>` inside a reel strip, creating it when needed and removing it when its range empties. */
function put(strip:HTMLElement,slot:HTMLElement|undefined,from:number,to:number,origin:number,glyphs:readonly string[],length:number){
 if(from>to){slot?.remove();return undefined;}
 if(!slot)strip.appendChild(slot=span('hig-number-flow-glyph'));
 let text=glyphs[numberFlowGlyph(from,length)]??'';
 for(let position=from+1;position<=to;position++)text+='\n'+(glyphs[numberFlowGlyph(position,length)]??'');
 slot.textContent=text;slot.style.transform=`translateY(${(from-origin)*100}%)`;
 return slot;
}
const part='[data-hig-flow-key]',digitsSel='.hig-number-flow-digits';
function buildRefs(elements:Iterable<HTMLElement>,core:HTMLElement|null):DomRefs{
 const parts:HTMLElement[]=[],digits=new Map<string,HTMLElement>();
 for(const element of elements){
  const key=element.dataset.higFlowKey as string;
  if(key.startsWith('ghost:'))continue;
  parts.push(element);
  if(element.hasAttribute('data-hig-flow-digit'))digits.set(key,element);
 }
 return [parts,core,digits];
}
const readRefs=(root:HTMLElement)=>buildRefs(root.querySelectorAll<HTMLElement>(part),root.querySelector<HTMLElement>(digitsSel));
// A browser without `linear()` throws on the first animation that asks for it; from then on every animation takes the fallback.
let sampledEasing=true;
// Rolls and slides are added to a transform that already holds the resting position. A browser from before 2023 ignores
// `composite: 'add'` and would replace that transform, rolling the wrong glyphs through the window, so there nothing moves and
// every value is drawn at once. (No `KeyframeEffect` at all is a test double for `animate`, which is taken at its word.)
const additive=()=>typeof KeyframeEffect==='undefined'||'composite' in KeyframeEffect.prototype;
// A turn or a slide that is alone on its element does not need to be added to anything: it is the same motion written as a
// plain animation from where the element is to where it rests. That matters in Chromium, which keeps additive animations on
// the main thread (a style recalculation every frame) and hands plain ones to the compositor, where a busy page cannot make
// them stutter. When a second movement joins it, the first is swapped for its additive twin on the same clock, which takes a
// start time that can be set; where an animation has none (a test double), every movement is additive from the start.
const retimable=()=>typeof Animation!=='undefined'&&'startTime' in Animation.prototype;
// One commit can change many figures, and each reads where its parts are before it moves them. Taken figure by figure, every
// read that follows another figure's writes lays the page out again: forty figures, forty layouts. So a figure that is about to
// change says so before the commit (`expect`), what it would write is held, and when the last of them has read (`done`)
// everything held is written in the order it was asked for: one layout for the commit, however many figures changed. A figure
// that never reports back costs only the wait, since a microtask (still before the next paint) writes what is held.
let expected=0,scheduled=false,held:(()=>void)[]=[];
function release(){expected=0;const writes=held;held=[];for(const write of writes)write();}
const flush=()=>{scheduled=false;release();};
export const numberFlowCommit={
 /** A figure will read and write in the commit that is starting. */
 expect(){expected++;if(!scheduled){scheduled=true;void Promise.resolve().then(flush);}},
 /** That figure has read all it needs: the last one to say so writes for all of them. */
 done(){if(expected>0&&--expected===0)release();}};

/**
 * NumberFlow's motion over elements React drew. React owns the final text of every part; this adds what moves, and removes it
 * when it lands, so nothing here survives into a render:
 * - a window over a turning place and, inside it, a strip of glyphs that rolls through every digit between the old and the new;
 * - a sideways slide for each part whose position changed (first, last, invert, play), so a figure that gains or loses a
 *   place closes up instead of jumping;
 * - a fade for parts that arrive, and a fading copy of each part that left;
 * - a clip on the digits (first digit to last, with the separators between) that travels from their old edges to their new
 *   ones, so a place arriving or leaving passes under the edge rather than over the sign or the text beside it.
 * A roll or a slide that joins another in flight on the same element is an additive animation on `transform`, so a new value
 * joins the motion instead of restarting it. After the commit that starts it there is no script and no layout per frame.
 * Chromium does not hand an additive animation to its compositor, though: it runs on the main thread, one style recalculation
 * a frame for the parts that move (55 for one 900 ms roll against 6 for a plain one), so a movement that is alone on its
 * element, which is most of them, is written as a plain animation instead (see `retimable`). Fades animate `opacity`, and
 * the clip animates `clip-path` only while the figure changes width.
 */
export class NumberFlowEngine {
 private root:HTMLElement|null=null;private refs:DomRefs|null=null;private before:Map<string,Before>|null=null;private extent:Extent|null=null;private clip:Animation|null=null;
 private stable:Stable|null=null;
 private readonly reels=new Map<HTMLElement,Reel>();private readonly slides=new Map<HTMLElement,Turn[]>();private readonly running=new Set<Animation>();private readonly fades=new Map<Element,Animation>();private ghosts=0;private epoch=0;
 /** The element holding the parts. Fading copies are drawn in the empty layers React left in it: one inside the digits, clipped with them, and one for the signs and affixes around them. */
 attach(root:HTMLElement|null){if(this.root!==root){this.root=root;this.refs=null;}}
 /** Whether anything is still moving. */
 get busy(){return this.running.size>0||this.reels.size>0;}
 /** First: where every part is now, read before the commit that changes them. */
 measure(sameParts=false,changedKeys?:readonly string[]){
  this.stable=null;this.before=null;this.extent=null;
  const root=this.root;if(!root)return;
  // React keeps the keyed elements. Only horizontal positions and clip edges can move.
  if(sameParts){
   const [parts,core,digits]=this.refs?.[0][0]?.isConnected?this.refs:this.refs=readRefs(root);
   const changed=changedKeys?.length&&!this.slides.size&&core?changedKeys.map(key=>digits.get(key)):undefined;
   if(changed?.every(Boolean)){
    const els=changed as HTMLElement[];
    this.stable=[parts,core!,box(core!),els.slice(0,-1).map(el=>box(el).width),els];
    return;
   }
   this.stable=[parts,core,core?box(core):undefined,parts.map(el=>box(el).left)];
   return;
  }
  this.refs=null;
  const before=new Map<string,Before>(),coreEl=root.querySelector<HTMLElement>(digitsSel),core=coreEl?box(coreEl):undefined;this.extent=core?{left:core.left,right:core.right}:null;
  for(const element of root.querySelectorAll<HTMLElement>(part)){const rect=box(element),shown=element.firstElementChild??element;
   before.set(element.dataset.higFlowKey as string,{element,left:rect.left,top:rect.top,opacity:this.fades.has(element)?Number(getComputedStyle(element).opacity)||0:1,text:shown.textContent??''});}
  this.before=before;
 }
 /** Last, invert, play: slide every part from where it was, fade in what arrived and fade out a copy of what left. Does nothing without a `measure` since the last call. */
 flip(motion:NumberFlowWebMotion){
  if(this.stable){
   const [parts,core,prior,saved,changed]=this.stable;this.stable=null;
   if(!additive())return;
   const edges=core?box(core):undefined;
   let shifts:number[];
   if(changed){
    const dLeft=edges!.left-prior!.left,dRight=edges!.right-prior!.right;
    const deltas=saved.map((width,index)=>box(changed[index]).width-width);
    if(!moved(dLeft)&&!moved(dRight)&&!deltas.some(moved))return;
    let sum=0,shift=dLeft,ci=0;
    for(const delta of deltas)sum+=delta;
    deltas.push(dRight-dLeft-sum);
    shifts=parts.map(element=>{const dx=-shift;if(element===changed[ci])shift+=deltas[ci++];return dx;});
   }else{
    shifts=parts.map((element,index)=>saved[index]-box(element).left);
    if(!shifts.some(moved)&&!(edges&&prior&&(moved(edges.left-prior.left)||moved(edges.right-prior.right))))return;
   }
   this.write(()=>{shifts.forEach((dx,index)=>this.slide(parts[index],dx,motion.transform));this.clipEdges(core,edges,prior??null,motion.transform);});
   return;
  }
  const root=this.root,before=this.before,extent=this.extent;this.before=null;this.extent=null;if(!root||!before||!additive())return;
  const core=root.querySelector<HTMLElement>(digitsSel);
  // Read everything first, then write, so the commit costs one layout.
  const now=Array.from(root.querySelectorAll<HTMLElement>(part)),keys=now.map(element=>element.dataset.higFlowKey as string),present=new Set(keys),rects=now.map(box),edges=core?box(core):undefined;
  this.refs=buildRefs(now,core);
  const layers:{digits?:HTMLElement|null;around?:HTMLElement|null}={},origins:{digits?:DOMRect;around?:DOMRect}={};
  for(const [key,prior] of before){
   if(present.has(key)||key.startsWith('ghost:')||!prior.text)continue;
   const kind=/^(?:digit|sep):/.test(key)?'digits':'around';
   if(layers[kind]===undefined){
    layers[kind]=(kind==='digits'?core:root)?.querySelector<HTMLElement>(':scope > .hig-number-flow-ghosts')??null;
    origins[kind]=layers[kind]?box(layers[kind]!):undefined;
   }
  }
  const shift=new Map<string,number>();
  now.forEach((_,index)=>{const prior=before.get(keys[index]);if(prior&&!keys[index].startsWith('ghost:'))shift.set(keys[index],prior.left-rects[index].left);});
  // Everything from here on writes.
  this.write(()=>{
  // A part with no place of its own in both readings travels with its nearest neighbour that has one, on the side it is anchored to.
  const travel=(order:readonly string[],index:number,side:-1|1)=>{for(const direction of [side,-side])for(let at=index+direction;at>=0&&at<order.length;at+=direction){const dx=shift.get(order[at]);if(dx!==undefined)return dx;}return 0;};
  now.forEach((element,index)=>{const key=keys[index],prior=before.get(key);
   if(prior){this.slide(element,prior.left-rects[index].left,motion.transform);return;}
   this.slide(element,travel(keys,index,numberFlowAnchorSide(key)),motion.transform);
   const fade=this.play(element,{opacity:[0,1]},motion.opacity,{},()=>this.fades.delete(element),'f|0|1|');if(fade)this.fades.set(element,fade);
  });
  const order=Array.from(before.keys());
  order.forEach((key,index)=>{const prior=before.get(key) as Before;if(present.has(key))return;
   const reel=this.reels.get(prior.element);if(reel)this.settle(prior.element,reel);
   const fade=this.fades.get(prior.element);if(fade){this.stop(fade);this.fades.delete(prior.element);}
   this.stopSlides(prior.element);
   const kind=/^(?:digit|sep):/.test(key)?'digits':'around',layer=layers[kind],origin=origins[kind];
   if(key.startsWith('ghost:')||!prior.text||!layer||!origin)return;
   const dx=travel(order,index,numberFlowAnchorSide(key)),ghost=span(`${prior.element.className} hig-number-flow-ghost`);
   ghost.dataset.higFlowKey=`ghost:${++this.ghosts}`;ghost.textContent=prior.text;
   ghost.style.left=`${prior.left-origin.left-dx}px`;ghost.style.top=`${prior.top-origin.top}px`;layer.appendChild(ghost);
   const out=this.play(ghost,{opacity:[prior.opacity,0]},motion.opacity,{fill:'forwards'},()=>{this.stopSlides(ghost);ghost.remove();},`f|${prior.opacity}|0|forwards`);
   if(!out){ghost.remove();return;}
   this.slide(ghost,dx,motion.transform);
  });
  // The digits' clip starts at their old edges and travels to their new ones with the parts.
  this.clipEdges(core,edges,extent,motion.transform);
  });
 }
 private slide(element:HTMLElement,dx:number,timing:NumberFlowWebTiming){if(!moved(dx))return;
   const frames:[string,string]=[`translateX(${dx}px)`,'translateX(0px)'],flight=this.join(element,this.slides.get(element)??[]),alone=!flight.length&&retimable();
   const move:Omit<Turn,'animation'>&{animation:Animation|null}={delta:dx,frames,key:`x|1|${dx}`,animation:null,timing,alone,landed:()=>{const rest=(this.slides.get(element)??[]).filter(other=>other!==move);if(rest.length)this.slides.set(element,rest);else this.slides.delete(element);}};
   // A part rests where the layout puts it, so alone its slide is these same keyframes without the addition.
   move.animation=this.play(element,{transform:frames},timing,alone?{}:{composite:'add'},move.landed,`x|${alone?0:1}|${dx}`);
   if(move.animation)flight.push(move as Turn);
   if(flight.length)this.slides.set(element,flight);else this.slides.delete(element);
 }

 private clipEdges(core:HTMLElement|null,edges:DOMRect|undefined,extent:Extent|null,timing:NumberFlowWebTiming){
  if(core&&edges&&extent){const left=extent.left-edges.left,right=edges.right-extent.right;
   if(moved(left)||moved(right)){if(this.clip)this.stop(this.clip);this.clip=this.play(core,{clipPath:[`inset(-1em ${right}px -1em ${left}px)`,'inset(-1em 0px -1em 0px)']},timing,{},()=>{this.clip=null;});}}
 }
 /** Turn the places whose digits changed. `glyphs` are the ten digits of the reading's numbering system, zero first. */
 spin(spins:ReadonlyMap<string,NumberFlowSpin>,glyphs:readonly string[],timing:NumberFlowWebTiming,pruneDetached=false,blur=false){
  const root=this.root;if(!root||(!spins.size&&!pruneDetached)||!additive())return;
  // The blur is measured in pixels: read the figure's type size now, with the other reads, before anything is written.
  const rowPx=blur&&spins.size?(Number.parseFloat(getComputedStyle(root).fontSize)||0)*ROW_EMS:0;
  this.write(()=>{
   // With only digit rolls enabled there is no layout snapshot to retire places that left.
   if(pruneDetached)for(const [place,reel] of this.reels)if(!root.contains(place))this.settle(place,reel);
   if(!spins.size)return;
   let digits=this.refs?.[2];
   for(const [key,spin] of spins){
    if(!spin.delta)continue;
    let place=digits?.get(key);
    if(!place||!place.isConnected){digits=(this.refs=readRefs(root))[2];place=digits.get(key);if(!place)continue;}
    let reel=this.reels.get(place);
    if(reel&&(reel.length!==spin.length||reel.glyphs!==glyphs)){this.settle(place,reel);reel=undefined;}
    const firstRoll=!reel;
    if(!reel){const frame=span('hig-number-flow-window'),strip=span('hig-number-flow-strip');frame.appendChild(strip);reel={frame,strip,origin:spin.from,target:spin.from,length:spin.length,glyphs,active:[]};this.reels.set(place,reel);}
    const turning=reel,target=turning.target+spin.delta;
    // A glyph is put on its row with a transform, the unit the strip travels in: WebKit resolves a transform's percentages against
    // the box snapped to device pixels and `top` against the unsnapped one, so rows placed with `top` drift from the strip's
    // travel by up to half a device pixel a glyph, and the digit would jump by that much when the reel is taken away.
    // The strip holds the glyphs between wherever the place can be drawn right now (its target less what is still in flight) and
    // its new target. A place that keeps turning the same way faster than it settles would grow without bound, so past four
    // turns of the reel the turns in flight land at once and this one starts from the last target.
    let posRem=0,negRem=0;
    for(const turn of turning.active){
     const elapsed=turn.animation.currentTime;
     const rem=turn.timing.monotonic&&typeof elapsed==='number'&&elapsed>0?turn.delta*(1-sampleNumberFlowEasing(turn.timing.samples!,Math.min(1,elapsed/turn.timing.duration))):turn.delta;
     if(rem>0)posRem+=rem;else negRem+=rem;
    }
    let low=Math.min(Math.floor(turning.target-posRem),target),high=Math.max(Math.ceil(turning.target-negRem),target);
    if(high-low>turning.length*4){
     for(const turn of turning.active)this.stop(turn.animation);
     turning.active=[];turning.origin=turning.target;
     low=Math.min(turning.target,target);high=Math.max(turning.target,target);
    }
    // Persistent 2–3 node slot strip: endpoints stay on independently transformed single-line/line-0 rows so start and landing
    // align pixel-exact with the underlying digit while intermediate glyphs share multiline spans reused across turns.
    const down=firstRoll&&spin.delta<0;
    turning.before=put(turning.strip,turning.before,low,down?turning.origin-1:target-1,turning.origin,glyphs,turning.length);
    turning.dest=put(turning.strip,turning.dest,down?turning.origin:target,down?turning.origin:target,turning.origin,glyphs,turning.length);
    turning.after=put(turning.strip,turning.after,down?1:target+1,down?0:high,turning.origin,glyphs,turning.length);
    turning.target=target;turning.strip.style.transform=`translateY(${-(target-turning.origin)*100}%)`;
    if(firstRoll){place.appendChild(turning.frame);place.dataset.spinning='';}
    turning.active=this.join(turning.strip,turning.active);
    const rest=-(target-turning.origin)*100,from=rest+spin.delta*100,frames:[string,string]=[`translateY(${spin.delta*100}%)`,'translateY(0%)'],alone=!turning.active.length&&retimable(),addKey=`sa|${spin.delta}`;
    const turn:Omit<Turn,'animation'>&{animation:Animation|null}={delta:spin.delta,frames,key:addKey,animation:null,timing,alone,landed:()=>{turning.active=turning.active.filter(other=>other!==turn);if(!turning.active.length&&this.reels.get(place)===turning)this.settle(place,turning);}};
    // Alone, the turn is written from where the strip is to where it rests; in company it is added to the strip's resting place.
    turn.animation=alone?this.play(turning.strip,{transform:[`translateY(${from}%)`,`translateY(${rest}%)`]},timing,{},turn.landed,`sp|${from}|${rest}`):this.play(turning.strip,{transform:frames},timing,{composite:'add'},turn.landed,addKey);
    if(turn.animation)turning.active.push(turn as Turn);else if(!turning.active.length)this.settle(place,turning);
    // A turn that joins one in flight takes over its blur: the newest turn sets how fast the strip is moving.
    if(turn.animation&&rowPx>0){
     if(turning.blur)this.stop(turning.blur);
     const blurF=numberFlowBlurFrames(spin.delta,rowPx,timing),end=blurF?blurEnds.get(blurF)!:0;
     turning.blur=blurF?this.play(turning.strip,{textShadow:blurF.slice(0,end+1)},{duration:timing.duration*end/(blurF.length-1),easing:'linear',fallback:'linear'},{},()=>{turning.blur=null;},`b|${spin.delta}|${rowPx}|${timing.easing}`):null;
    }
   }
  });
 }
 /** Stop everything where it is going: the parts are left exactly as React drew them. */
 cancel(){
  this.stable=null;this.before=null;this.extent=null;this.clip=null;this.epoch++;
  if(!this.busy)return;
  this.slides.clear();
  for(const [place,reel] of Array.from(this.reels))this.settle(place,reel);
  for(const animation of Array.from(this.running))this.stop(animation);
  this.fades.clear();for(const layer of this.root?.querySelectorAll('.hig-number-flow-ghosts')??[])layer.replaceChildren();
 }
 /** Writes now, or with the rest of the commit when other figures are still to read. A `cancel` in between drops it. */
 private write(change:()=>void){
  if(expected<=0){change();return;}
  const epoch=this.epoch;held.push(()=>{if(this.epoch===epoch)change();});
 }
 /** Makes room on an element for another movement: one in flight alone becomes its additive twin, where it is and on the same clock. Returns what is still in flight. */
 private join(element:HTMLElement,flight:Turn[]):Turn[]{
  return flight.filter(first=>{
   if(!first.alone)return true;
   const twin=this.play(element,{transform:first.frames},first.timing,{composite:'add'},first.landed,first.key);
   if(twin){const started=first.animation.startTime,elapsed=first.animation.currentTime;if(started!==null)twin.startTime=started;else if(elapsed!==null)twin.currentTime=elapsed;}
   this.stop(first.animation);first.alone=false;if(twin)first.animation=twin;
   return !!twin;
  });
 }
 private stop(animation:Animation){this.running.delete(animation);animation.onfinish=null;animation.cancel();}
 private stopSlides(element:HTMLElement){const slides=this.slides.get(element);if(!slides)return;for(const move of slides)this.stop(move.animation);this.slides.delete(element);}
 private settle(place:HTMLElement,reel:Reel){if(reel.blur){this.stop(reel.blur);reel.blur=null;}for(const turn of reel.active)this.stop(turn.animation);reel.active=[];reel.frame.remove();delete place.dataset.spinning;this.reels.delete(place);}
 private play(element:HTMLElement,keyframes:PropertyIndexedKeyframes,timing:NumberFlowWebTiming,options:KeyframeAnimationOptions,done:()=>void,cacheKey?:string):Animation|null{
  // No duration is no motion: the part is simply where it ends.
  if(timing.duration<=0)return null;
  const copy=!!cacheKey&&copyable(element);
  if(!copy&&typeof element.animate!=='function')return null;
  const animation=withEasing(timing,easing=>{
   const opts={...options,duration:timing.duration,easing};
   return copy?launchEffect(getEffect(`${cacheKey}|${timing.duration}|${easing}`,keyframes,opts),element):element.animate(keyframes,opts);
  });
  if(!animation)return null;
  this.running.add(animation);animation.onfinish=()=>{this.running.delete(animation);done();};
  return animation;
 }
}
