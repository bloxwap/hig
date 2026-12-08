import {numberFlowEasingCSS,numberFlowEasingSamples,numberFlowGlyph,type NumberFlowTimings} from '@bloxwap/hig/contracts/number-flow';
import {motionBlurCopy,motionBlurTravels,motionBlurWeight} from '@bloxwap/hig/contracts/motion-blur';
import {numberFlowAnchorSide} from './animated-number-model.js';

/** One timing as the Web Animations API takes it. `fallback` is the curve for a browser without `linear()`; `samples` is the curve's progress at equal steps of time, for the motion blur. */
export interface NumberFlowWebTiming {duration:number;easing:string;fallback:string;samples?:readonly number[]}
export interface NumberFlowWebMotion {spin:NumberFlowWebTiming;transform:NumberFlowWebTiming;opacity:NumberFlowWebTiming}
/** One place's turn: how many glyphs, around a reel of what length, starting from which digit when the place is not already turning. */
export interface NumberFlowSpin {delta:number;length:number;from:number}
export function numberFlowWebMotion(timings:NumberFlowTimings):NumberFlowWebMotion{
 const web=({duration,easing}:NumberFlowTimings['spin']):NumberFlowWebTiming=>({duration,easing:numberFlowEasingCSS(easing),fallback:numberFlowEasingCSS(easing,false),samples:numberFlowEasingSamples(easing)});
 return {spin:web(timings.spin),transform:web(timings.transform),opacity:web(timings.opacity)};
}

interface Before {element:HTMLElement;left:number;top:number;opacity:number;text:string}
interface Extent {left:number;right:number}
/**
 * A movement in flight on one element: a strip's turn or a part's slide. `frames` are its keyframes as an additive animation;
 * `alone` is one that runs with nothing else on its element, as a plain animation between two positions.
 */
interface Turn {delta:number;frames:[string,string];animation:Animation;timing:NumberFlowWebTiming;alone:boolean;landed:()=>void}
interface Reel {frame:HTMLElement;strip:HTMLElement;origin:number;target:number;length:number;glyphs:Map<number,HTMLElement>;active:Turn[];column?:{element:HTMLElement;low:number;high:number};blur?:Animation|null}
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
/** The frames a blur plays, up to the frame its smear has gone by, and how long that takes of `duration`. */
function blurSpan(frames:string[],duration:number):{frames:string[];duration:number}{
 const end=blurEnds.get(frames)!;
 return {frames:frames.slice(0,end+1),duration:duration*end/(frames.length-1)};
}
/** The frames of the turns last worked out, by the curve they sample: a turn is its delta, its row height and its duration. */
const blurFrames=new WeakMap<readonly number[],Map<string,string[]|null>>(),BLUR_TURNS=128;
/**
 * Each turn's blur keyframes parsed once, as an effect with no target. Parsing sixty-one keyframes of six `color-mix()`
 * shadows is most of what a roll costs the main thread (forty figures a tick in a ticker board), and copying a parsed effect
 * onto a strip (`new KeyframeEffect(source)`) costs a twentieth of that. Keyed by the frames, which live in `blurFrames`.
 */
const blurEffects=new WeakMap<string[],KeyframeEffect>();
// Copying needs the effect constructor and an animation that takes one: a browser from before 2020, or a test double for
// `animate`, plays the blur with `animate` instead. An element in another document (an iframe) does too, since the source was
// parsed in this one.
const copyable=(element:HTMLElement)=>typeof KeyframeEffect==='function'&&typeof Animation==='function'&&typeof document!=='undefined'&&element.ownerDocument===document;
const part='[data-hig-flow-key]';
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
function release(){expected=0;scheduled=false;const writes=held;held=[];for(const write of writes)write();}
export const numberFlowCommit={
 /** A figure will read and write in the commit that is starting. */
 expect(){expected++;},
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
 private root:HTMLElement|null=null;private before:Map<string,Before>|null=null;private extent:Extent|null=null;private clip:Animation|null=null;
 private stable:{parts:NodeListOf<HTMLElement>;left:number[];core:HTMLElement|null;edges:DOMRect|undefined}|null=null;
 private readonly reels=new Map<HTMLElement,Reel>();private readonly slides=new Map<HTMLElement,Turn[]>();private readonly running=new Set<Animation>();private readonly fades=new Map<Element,Animation>();private ghosts=0;private epoch=0;
 /** The element holding the parts. Fading copies are drawn in the empty layers React left in it: one inside the digits, clipped with them, and one for the signs and affixes around them. */
 attach(root:HTMLElement|null){this.root=root;}
 /** Whether anything is still moving. */
 get busy(){return this.running.size>0||this.reels.size>0;}
 /** First: where every part is now, read before the commit that changes them. */
 measure(sameParts=false){
  this.stable=null;this.before=null;this.extent=null;
  const root=this.root;if(!root)return;
  // React keeps the keyed elements. Only horizontal positions and clip edges can move.
  if(sameParts){
   const parts=root.querySelectorAll<HTMLElement>(part),core=root.querySelector<HTMLElement>('.hig-number-flow-digits');
   this.stable={parts,left:Array.from(parts,element=>element.getBoundingClientRect().left),core,edges:core?.getBoundingClientRect()};
   return;
  }
  const before=new Map<string,Before>(),core=root.querySelector<HTMLElement>('.hig-number-flow-digits')?.getBoundingClientRect();this.extent=core?{left:core.left,right:core.right}:null;
  for(const element of root.querySelectorAll<HTMLElement>(part)){const rect=element.getBoundingClientRect(),shown=element.firstElementChild??element;
   before.set(element.dataset.higFlowKey as string,{element,left:rect.left,top:rect.top,opacity:this.fades.has(element)?Number(getComputedStyle(element).opacity)||0:1,text:shown.textContent??''});}
  this.before=before;
 }
 /** Last, invert, play: slide every part from where it was, fade in what arrived and fade out a copy of what left. Does nothing without a `measure` since the last call. */
 flip(motion:NumberFlowWebMotion){
  if(this.stable){
   const {parts,left,core,edges:prior}=this.stable;this.stable=null;
   if(!additive())return;
   const shifts=Array.from(parts,(element,index)=>left[index]-element.getBoundingClientRect().left);
   const edges=core?.getBoundingClientRect();
   if(shifts.some(dx=>Math.abs(dx)>0.01)||edges&&prior&&(Math.abs(edges.left-prior.left)>0.01||Math.abs(edges.right-prior.right)>0.01)){
    this.write(()=>{shifts.forEach((dx,index)=>this.slide(parts[index],dx,motion.transform));this.clipEdges(core,edges,prior??null,motion.transform);});
   }
   return;
  }
  const root=this.root,before=this.before,extent=this.extent;this.before=null;this.extent=null;if(!root||!before||!additive())return;
  const core=root.querySelector<HTMLElement>('.hig-number-flow-digits');
  // Read everything first, then write, so the commit costs one layout.
  const now=Array.from(root.querySelectorAll<HTMLElement>(part)),keys=now.map(element=>element.dataset.higFlowKey as string),present=new Set(keys),rects=now.map(element=>element.getBoundingClientRect()),edges=core?.getBoundingClientRect();
  const layers:{digits?:HTMLElement|null;around?:HTMLElement|null}={},origins:{digits?:DOMRect;around?:DOMRect}={};
  for(const [key,prior] of before){
   if(present.has(key)||key.startsWith('ghost:')||!prior.text)continue;
   const kind=/^(?:digit|sep):/.test(key)?'digits':'around';
   if(layers[kind]===undefined){
    layers[kind]=(kind==='digits'?core:root)?.querySelector<HTMLElement>(':scope > .hig-number-flow-ghosts')??null;
    origins[kind]=layers[kind]?.getBoundingClientRect();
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
   const fade=this.play(element,{opacity:[0,1]},motion.opacity,{},()=>this.fades.delete(element));if(fade)this.fades.set(element,fade);
  });
  const order=Array.from(before.keys());
  order.forEach((key,index)=>{const prior=before.get(key) as Before;if(present.has(key))return;
   const reel=this.reels.get(prior.element);if(reel)this.settle(prior.element,reel);
   const kind=/^(?:digit|sep):/.test(key)?'digits':'around',layer=layers[kind],origin=origins[kind];
   if(key.startsWith('ghost:')||!prior.text||!layer||!origin)return;
   const dx=travel(order,index,numberFlowAnchorSide(key)),ghost=document.createElement('span');
   ghost.className=`${prior.element.className} hig-number-flow-ghost`;ghost.dataset.higFlowKey=`ghost:${++this.ghosts}`;ghost.textContent=prior.text;
   ghost.style.left=`${prior.left-origin.left-dx}px`;ghost.style.top=`${prior.top-origin.top}px`;layer.appendChild(ghost);
   this.slide(ghost,dx,motion.transform);
   if(!this.play(ghost,{opacity:[prior.opacity,0]},motion.opacity,{fill:'forwards'},()=>ghost.remove()))ghost.remove();
  });
  // The digits' clip starts at their old edges and travels to their new ones with the parts.
  this.clipEdges(core,edges,extent,motion.transform);
  });
 }
 private slide(element:HTMLElement,dx:number,timing:NumberFlowWebTiming){if(Math.abs(dx)<=0.01)return;
   const frames:[string,string]=[`translateX(${dx}px)`,'translateX(0px)'],flight=this.join(element,this.slides.get(element)??[]),alone=!flight.length&&retimable();
   const move:Omit<Turn,'animation'>&{animation:Animation|null}={delta:dx,frames,animation:null,timing,alone,landed:()=>{const rest=(this.slides.get(element)??[]).filter(other=>other!==move);if(rest.length)this.slides.set(element,rest);else this.slides.delete(element);}};
   // A part rests where the layout puts it, so alone its slide is these same keyframes without the addition.
   move.animation=this.play(element,{transform:frames},timing,alone?{}:{composite:'add'},move.landed);
   if(move.animation)flight.push(move as Turn);
   if(flight.length)this.slides.set(element,flight);else this.slides.delete(element);
 }

 private clipEdges(core:HTMLElement|null,edges:DOMRect|undefined,extent:Extent|null,timing:NumberFlowWebTiming){
  if(core&&edges&&extent){const left=extent.left-edges.left,right=edges.right-extent.right;
   if(Math.abs(left)>0.01||Math.abs(right)>0.01){if(this.clip)this.stop(this.clip);this.clip=this.play(core,{clipPath:[`inset(-1em ${right}px -1em ${left}px)`,'inset(-1em 0px -1em 0px)']},timing,{},()=>{this.clip=null;});}}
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
   for(const place of root.querySelectorAll<HTMLElement>('[data-hig-flow-digit]')){
    const spin=spins.get(place.dataset.higFlowKey as string);if(!spin||!spin.delta)continue;
    let reel=this.reels.get(place);
    if(reel&&reel.length!==spin.length){this.settle(place,reel);reel=undefined;}
    const firstRoll=!reel;
    if(!reel){const frame=document.createElement('span'),strip=document.createElement('span');frame.className='hig-number-flow-window';strip.className='hig-number-flow-strip';frame.appendChild(strip);reel={frame,strip,origin:spin.from,target:spin.from,length:spin.length,glyphs:new Map(),active:[]};this.reels.set(place,reel);}
    const turning=reel,target=turning.target+spin.delta;
    // A glyph is put on its row with a transform, the unit the strip travels in: WebKit resolves a transform's percentages against
    // the box snapped to device pixels and `top` against the unsnapped one, so rows placed with `top` drift from the strip's
    // travel by up to half a device pixel a glyph, and the digit would jump by that much when the reel is taken away.
    // The strip holds the glyphs between wherever the place can be drawn right now (its target less what is still in flight) and
    // its new target. A place that keeps turning the same way faster than it settles would grow without bound, so past four
    // turns of the reel the turns in flight land at once and this one starts from the last target.
    let low=turning.target,high=turning.target;for(const turn of turning.active){if(turn.delta>0)low-=turn.delta;else high-=turn.delta;}
    low=Math.min(low,target);high=Math.max(high,target);
    if(high-low>turning.length*4){for(const turn of turning.active)this.stop(turn.animation);turning.active=[];low=Math.min(turning.target,target);high=Math.max(turning.target,target);}
    const priorColumn=turning.column;
    // Expand a partial column or a destination inside it back to individually aligned rows.
    if(priorColumn&&(low>priorColumn.low||high<priorColumn.high||(target>priorColumn.low&&target<=priorColumn.high))){
     priorColumn.element.remove();turning.column=undefined;
    }
    // Position the first and last rows independently, keeping both ends aligned even when multiline spacing rounds.
    if(firstRoll&&high-low>=4){
     const column=document.createElement('span');column.className='hig-number-flow-glyph';
     column.style.transform=`translateY(${(low-turning.origin)*100}%)`;
     let text=glyphs[numberFlowGlyph(low,turning.length)];
     for(let position=low+1;position<high;position++)text+='\n'+glyphs[numberFlowGlyph(position,turning.length)];
     column.textContent=text;
     turning.strip.appendChild(column);turning.column={element:column,low,high:high-1};
    }
    let spare:HTMLElement[]|undefined;
    for(const [position,glyph] of turning.glyphs)if(position<low||position>high){
     (spare??=[]).push(glyph);
     turning.glyphs.delete(position);
    }
    for(let position=low;position<=high;position++){
     if(turning.column&&position===turning.column.low){position=turning.column.high;continue;}
     if(turning.glyphs.has(position))continue;
     const reused=spare?.pop(),glyph=reused??document.createElement('span');
     glyph.textContent=glyphs[numberFlowGlyph(position,turning.length)]??'';
     glyph.style.transform=`translateY(${(position-turning.origin)*100}%)`;
     if(!reused){glyph.className='hig-number-flow-glyph';turning.strip.appendChild(glyph);}
     turning.glyphs.set(position,glyph);
    }
    if(spare)for(const unused of spare)unused.remove();
    turning.target=target;turning.strip.style.transform=`translateY(${-(target-turning.origin)*100}%)`;
    if(firstRoll){place.appendChild(turning.frame);place.dataset.spinning='';}
    turning.active=this.join(turning.strip,turning.active);
    const rest=-(target-turning.origin)*100,frames:[string,string]=[`translateY(${spin.delta*100}%)`,'translateY(0%)'],alone=!turning.active.length&&retimable();
    const turn:Omit<Turn,'animation'>&{animation:Animation|null}={delta:spin.delta,frames,animation:null,timing,alone,landed:()=>{turning.active=turning.active.filter(other=>other!==turn);if(!turning.active.length&&this.reels.get(place)===turning)this.settle(place,turning);}};
    // Alone, the turn is written from where the strip is to where it rests; in company it is added to the strip's resting place.
    turn.animation=alone?this.play(turning.strip,{transform:[`translateY(${rest+spin.delta*100}%)`,`translateY(${rest}%)`]},timing,{},turn.landed):this.play(turning.strip,{transform:frames},timing,{composite:'add'},turn.landed);
    if(turn.animation)turning.active.push(turn as Turn);else if(!turning.active.length)this.settle(place,turning);
    // A turn that joins one in flight takes over its blur: the newest turn sets how fast the strip is moving.
    if(turn.animation&&rowPx>0){
     if(turning.blur)this.stop(turning.blur);
     const frames=numberFlowBlurFrames(spin.delta,rowPx,timing);
     turning.blur=frames?this.blur(turning.strip,frames,timing.duration,()=>{turning.blur=null;}):null;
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
  if(!scheduled){scheduled=true;void Promise.resolve().then(release);}
 }
 /** Makes room on an element for another movement: one in flight alone becomes its additive twin, where it is and on the same clock. Returns what is still in flight. */
 private join(element:HTMLElement,flight:Turn[]):Turn[]{
  return flight.filter(first=>{
   if(!first.alone)return true;
   const twin=this.play(element,{transform:first.frames},first.timing,{composite:'add'},first.landed);
   if(twin){const started=first.animation.startTime,elapsed=first.animation.currentTime;if(started!==null)twin.startTime=started;else if(elapsed!==null)twin.currentTime=elapsed;}
   this.stop(first.animation);first.alone=false;if(twin)first.animation=twin;
   return !!twin;
  });
 }
 private stop(animation:Animation){this.running.delete(animation);animation.onfinish=null;animation.cancel();}
 private settle(place:HTMLElement,reel:Reel){if(reel.blur){this.stop(reel.blur);reel.blur=null;}for(const turn of reel.active)this.stop(turn.animation);reel.active=[];reel.frame.remove();delete place.dataset.spinning;this.reels.delete(place);}
 /** A turn's motion blur on its strip: a copy of the turn's parsed effect where the browser can copy one, else `animate`. */
 private blur(element:HTMLElement,frames:string[],duration:number,done:()=>void):Animation|null{
  if(!copyable(element)){const span=blurSpan(frames,duration);return this.play(element,{textShadow:span.frames},{duration:span.duration,easing:'linear',fallback:'linear'},{},done);}
  let source=blurEffects.get(frames);
  if(!source){const span=blurSpan(frames,duration);source=new KeyframeEffect(null,{textShadow:span.frames},{duration:span.duration,easing:'linear'});blurEffects.set(frames,source);}
  const effect=new KeyframeEffect(source);effect.target=element;
  const animation=new Animation(effect,document.timeline);animation.play();
  this.running.add(animation);animation.onfinish=()=>{this.running.delete(animation);done();};
  return animation;
 }
 private play(element:HTMLElement,keyframes:PropertyIndexedKeyframes,timing:NumberFlowWebTiming,options:KeyframeAnimationOptions,done?:()=>void):Animation|null{
  // No duration is no motion: the part is simply where it ends.
  if(timing.duration<=0||typeof element.animate!=='function')return null;
  let animation:Animation;
  try{animation=element.animate(keyframes,{...options,duration:timing.duration,easing:sampledEasing?timing.easing:timing.fallback});}
  catch{if(!sampledEasing)return null;sampledEasing=false;try{animation=element.animate(keyframes,{...options,duration:timing.duration,easing:timing.fallback});}catch{return null;}}
  this.running.add(animation);animation.onfinish=()=>{this.running.delete(animation);done?.();};
  return animation;
 }
}
