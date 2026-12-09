import type React from 'react';
import {SHEET_CLOSE,SHEET_THROW,SHEET_TRAVEL,backdropProgress,detentHeight,detentHeights,dragPosition,releaseTarget,type SheetSnapPoint} from '@bloxwap/hig/contracts/gesture-sheet';

/**
 * The drag and travel engine of the web GestureSheet. It moves the sheet with `transform` and the overlay with `opacity`
 * and nothing else, on CSS transitions, so a travel can be retargeted or caught where it is, and it takes every number and
 * every release decision from the shared model. The behaviour follows Vaul (https://github.com/emilkowalski/vaul).
 */
export type SheetDirection='bottom'|'top'|'left'|'right';
/** A detent as the host writes it: a number is a share of the viewport (`0.4` is 40%), a string is CSS pixels (`'320px'`) or a percentage (`'40%'`). */
export type SheetPoint=number|string;
type SheetPointer=React.PointerEvent<HTMLDivElement>;
export interface SheetEngineOptions {
 open:boolean;
 direction:SheetDirection;
 snapPoints?:readonly SheetPoint[];
 activeSnapPoint?:SheetPoint|null;
 fadeFromIndex?:number;
 snapToSequentialPoint:boolean;
 handleOnly:boolean;
 dismissible:boolean;
 closeThreshold:number;
 scrollLockTimeout:number;
 container?:HTMLElement|null;
 reducedMotion:boolean;
 shouldScaleBackground:boolean;
 setBackgroundColorOnScale:boolean;
 noBodyStyles:boolean;
 repositionInputs:boolean;
 fixed:boolean;
 preventScroll:boolean;
 preventScrollRestoration:boolean;
 onDrag?:(event:SheetPointer,percentageDragged:number)=>void;
 onRelease?:(event:SheetPointer,open:boolean)=>void;
 /** Ask the host to close. The sheet waits where it is until `open` answers. */
 requestClose:()=>void;
 /** A release settled on this detent. */
 selectSnapPoint:(point:SheetPoint)=>void;
 /** The sheet came to rest open, or finished closing. */
 onSettled:(open:boolean)=>void;
}
const digits=(value:number)=>String(value).replace(/^(-?)0\./,'$1.');
/** A number as CSS is written here, without a leading zero. */
export const cssNumber=digits;
export const cssCurve=(curve:readonly number[])=>`cubic-bezier(${curve.map(digits).join(',')})`;
const TRAVEL=`${SHEET_TRAVEL.duration}ms ${cssCurve(SHEET_TRAVEL.curve)}`;
// A travel whose transition never reports its end, in a hidden tab or on a hidden element, still comes to rest.
const TRAVEL_GRACE=250;
// A press becomes a drag past this many pixels (Vaul).
const SLOP_TOUCH=10,SLOP_MOUSE=2;
// The release velocity is read over this much of the end of the drag, in milliseconds.
const VELOCITY_WINDOW=100;
// The page behind a sheet that scales it: narrower by this many pixels, lowered and rounded (Vaul).
const BACKGROUND_INSET=26,BACKGROUND_SHIFT=14,BACKGROUND_RADIUS=8;
// A visual viewport this much shorter than the layout viewport has the software keyboard up, and a short sheet keeps this clear above it (Vaul).
const KEYBOARD=60,KEYBOARD_INSET=26,KEYBOARD_BUFFER=24;
const KEYLESS=new Set(['checkbox','radio','range','color','file','image','button','submit','reset']);
/** Focusing this element raises the software keyboard. */
const typed=(element:Element)=>element instanceof HTMLTextAreaElement||(element instanceof HTMLInputElement&&!KEYLESS.has(element.type))||(element instanceof HTMLElement&&element.isContentEditable===true);
/** A press here belongs to the control or to the host: text fields, selects, sliders and `data-hig-sheet-no-drag`. */
function guarded(target:Element,sheet:Element){
 for(let node:Element|null=target;node;node=node===sheet?null:node.parentElement){
  if(node.hasAttribute('data-hig-sheet-no-drag')||node.tagName==='SELECT'||typed(node)||(node instanceof HTMLInputElement&&node.type==='range'))return true;
 }
 return false;
}
/** Vaul's snap point forms in the shared model's. */
export function sharedPoint(point:SheetPoint):SheetSnapPoint{
 if(typeof point==='number')return `${point*100}%`;
 const text=point.trim();
 return text.endsWith('%')?text as SheetSnapPoint:parseFloat(text);
}
const safari=()=>typeof navigator!=='undefined'&&/safari/i.test(navigator.userAgent)&&!/chrome|android/i.test(navigator.userAgent);
const ios=()=>typeof navigator!=='undefined'&&(/^iP(hone|ad|od)/.test(navigator.platform)||(/^Mac/.test(navigator.platform)&&navigator.maxTouchPoints>1));
// Safari scrolls the page under a fixed sheet and moves its toolbar as it does. Pinning the body in place stops both;
// every open sheet shares one pin, and the last to close puts the page back where it was (Vaul's position-fixed workaround).
const PIN=['position','top','left','right','height'],PINNED=['position','fixed','important'] as const,HINT='will-change';
const WRAP=['transform','transition','transform-origin','border-radius','overflow'] as const;
type SavedStyle=readonly (readonly [string,string])[];
const saveStyle=(style:CSSStyleDeclaration,names:readonly string[]):SavedStyle=>names.map(name=>[style.getPropertyValue(name),style.getPropertyPriority(name)] as const);
const restoreStyle=(style:CSSStyleDeclaration,names:readonly string[],saved:SavedStyle)=>names.forEach((name,index)=>{const [value,priority]=saved[index];if(value)style.setProperty(name,value,priority);else style.removeProperty(name);});
const listen=(target:EventTarget|null|undefined,type:string,fn:EventListener,options?:AddEventListenerOptions|boolean)=>{
 target?.addEventListener(type,fn,options);
 return ()=>target?.removeEventListener(type,fn,options);
};
let pinned:{style:SavedStyle;x:number;y:number;href:string}|null=null,pins=0;
const wrapperRefs=new WeakMap<HTMLElement,{count:number;before:SavedStyle}>();
const bgRefs={count:0,value:''};
function pinBody(){
 if(pins++>0)return;
 const style=document.body.style,{scrollX:x,scrollY:y}=window;
 pinned={style:saveStyle(style,PIN),x,y,href:location.href};
 style.setProperty(...PINNED);style.top=`${-y}px`;style.left=`${-x}px`;style.right='0px';style.height='auto';
}
function unpinBody(keepScroll:boolean){
 if(!pinned||--pins>0)return;
 const {style,x,y,href}=pinned;pinned=null;
 restoreStyle(document.body.style,PIN,style);
 if(!keepScroll||href===location.href)window.scrollTo(x,y);
}
function acquireWrapper(wrapper:HTMLElement,origin:string,dark:boolean){
 let entry=wrapperRefs.get(wrapper);
 if(!entry){
  entry={count:0,before:saveStyle(wrapper.style,WRAP)};
  wrapperRefs.set(wrapper,entry);
  wrapper.style.borderRadius=`${BACKGROUND_RADIUS}px`;wrapper.style.overflow='hidden';
 }
 entry.count++;
 wrapper.style.transformOrigin=origin;
 if(dark&&bgRefs.count++===0){bgRefs.value=document.body.style.background;document.body.style.background='black';}
}
function releaseWrapper(wrapper:HTMLElement,dark:boolean){
 const entry=wrapperRefs.get(wrapper)!;
 if(--entry.count===0){wrapperRefs.delete(wrapper);restoreStyle(wrapper.style,WRAP,entry.before);}
 if(dark&&--bgRefs.count===0)document.body.style.background=bgRefs.value;
}
// iOS scrolls the page to a focused field even under a scroll lock. The field is focused while moved off screen, so the
// page has nowhere to go, and is then brought into view inside the sheet (the technique of React Aria's usePreventScroll, as in Vaul).
function guardFocus(sheet:HTMLElement,busy:()=>boolean){
 const {scrollX:x,scrollY:y}=window;
 const shifted=new Map<HTMLElement,{before:string;raf:number}>();
 let alive=true,revealRaf=0,pendingResize:(()=>void)|null=null;
 const away=(field:HTMLElement,then?:()=>void)=>{
  const existing=shifted.get(field);
  let before:string;
  if(existing){cancelAnimationFrame(existing.raf);before=existing.before;}
  else{before=field.style.transform;field.style.transform='translateY(-2000px)';}
  const raf=requestAnimationFrame(()=>{
   if(!alive)return;
   shifted.delete(field);field.style.transform=before;then?.();
  });
  shifted.set(field,{before,raf});
 };
 const reveal=(field:HTMLElement)=>{
  for(let node=field.parentElement;node&&node!==document.body;node=node.parentElement){
   if(!/auto|scroll/.test(getComputedStyle(node).overflowY))continue;
   const box=node.getBoundingClientRect(),rect=field.getBoundingClientRect();
   if(rect.bottom>box.bottom)node.scrollTop+=rect.bottom-box.bottom+KEYBOARD_BUFFER;
   else if(rect.top<box.top)node.scrollTop-=box.top-rect.top+KEYBOARD_BUFFER;
  }
 };
 const touched=(event:TouchEvent)=>{
  const field=event.target;
  if(busy()||!(field instanceof HTMLElement)||!sheet.contains(field)||!typed(field)||field===document.activeElement)return;
  event.preventDefault();away(field);field.focus();
 };
 const clearPendingResize=()=>{if(pendingResize){window.visualViewport?.removeEventListener('resize',pendingResize);pendingResize=null;}};
 const focused=(event:FocusEvent)=>{
  const field=event.target,view=window.visualViewport;
  if(!(field instanceof HTMLElement)||!sheet.contains(field)||!typed(field))return;
  clearPendingResize();
  away(field,()=>{
   if(!view)return;
   if(view.height<window.innerHeight){
    if(revealRaf)cancelAnimationFrame(revealRaf);
    revealRaf=requestAnimationFrame(()=>{revealRaf=0;if(alive)reveal(field);});
   }else{pendingResize=()=>{pendingResize=null;reveal(field);};view.addEventListener('resize',pendingResize,{once:true});}
  });
 };
 const off=[
  listen(document,'touchend',touched as EventListener,{capture:true,passive:false}),
  listen(document,'focus',focused as EventListener,true),
  listen(window,'scroll',()=>{if(window.scrollX!==x||window.scrollY!==y)window.scrollTo(x,y);},{passive:true}),
 ];
 return ()=>{
  alive=false;clearPendingResize();
  if(revealRaf)cancelAnimationFrame(revealRaf);
  for(const [field,{before,raf}] of shifted){cancelAnimationFrame(raf);field.style.transform=before;}
  shifted.clear();
  for(const stop of off)stop();
 };
}
type DragState={start:number;origin:number;scrolled:boolean;samples:{time:number;at:number}[]};
export class SheetEngine {
 /** The latest props, replaced on every render. */
 options!:SheetEngineOptions;
 /** The last press moved the sheet, so the click that ends it is not a tap. */
 dragged=false;
 attach:(sheet:HTMLElement|null)=>void;
 attachOverlay:(overlay:HTMLElement)=>void;
 /** Forget the sheet: its elements are gone. */
 release:()=>void;
 /** Follow `open`: present a sheet that should be open, dismiss one that should not, and keep an open one on its detent. */
 sync:()=>void;
 /**
  * Travel to the detent the host names when the sheet is anywhere else: a controlled detent change, a close the host
  * declined, or a detent it declined.
  */
 settle:()=>void;
 down:(event:SheetPointer)=>void;
 move:(event:SheetPointer)=>void;
 up:(event:SheetPointer)=>void;
 /** The browser took the pointer away, for a scroll or a system gesture: the sheet goes back to its detent. */
 cancel:(event?:SheetPointer)=>void;

 constructor(){
  let sheet:HTMLElement|null=null,overlay:HTMLElement|null=null,wrapper:HTMLElement|null=null,wrapperDark=false;
  let phase:'idle'|'open'|'closing'='idle';
  // Offsets along the closing axis: 0 is the sheet at its full height and `closed` is off its edge. `detents` follow the
  // host's snap points, `stops` are the same offsets from the tallest down, as the release rules read them.
  let position=0,index=0,closed=0,room=0,viewportWidth=1,flush=false;
  let detents=[0],stops=[0];
  let travel:{timer:ReturnType<typeof setTimeout>;animation:Animation}|null=null;
  let settled:(()=>void)|null=null;
  let press:{id:number;x:number;y:number;target:Element;touch:boolean;scrolled:boolean}|null=null;
  let drag:DragState|null=null;
  let scrolledAt=Number.NEGATIVE_INFINITY,overshoot=false;
  let lift:{height:string;bottom:string}|null=null;
  let lastMotion:boolean|null=null,lastSheetTransform='',lastOverlayOpacity='',lastWrapperTransform='';
  const early:(()=>void)[]=[],undo:(()=>void)[]=[];

  const vertical=()=>this.options.direction==='bottom'||this.options.direction==='top';
  const sign=()=>this.options.direction==='bottom'||this.options.direction==='right'?1:-1;
  const offset=(pos:number)=>{
   const distance=`${Math.round(pos*sign()*100)/100}px`;
   return vertical()?`translate3d(0,${distance},0)`:`translate3d(${distance},0,0)`;
  };
  /** The overlay's strength: full from the fade detent up, none at the detent below it, or at closed when it is the lowest. */
  const fade=(pos:number)=>{
   const {snapPoints,fadeFromIndex}=this.options;
   if(!snapPoints?.length)return backdropProgress(pos,0,closed);
   const i=Math.max(0,Math.min(snapPoints.length-1,fadeFromIndex??snapPoints.length-1));
   return backdropProgress(pos,detents[i],i>0?detents[i-1]:closed);
  };
  /** The page behind recedes while the sheet is at any detent and comes back as the sheet leaves its lowest one. */
  const recede=(pos:number)=>{
   const depth=backdropProgress(pos,stops[stops.length-1],closed);
   if(depth===0)return 'scale(1) translate3d(0,0,0)';
   const scale=Math.round((1-BACKGROUND_INSET/viewportWidth*depth)*1e4)/1e4;
   const shift=`calc((env(safe-area-inset-top) + ${BACKGROUND_SHIFT}px)*${Math.round(depth*1e4)/1e4})`;
   return vertical()?`scale(${scale}) translate3d(0,${shift},0)`:`scale(${scale}) translate3d(${shift},0,0)`;
  };
  const activeIndex=()=>{
   const {snapPoints,activeSnapPoint}=this.options;
   return snapPoints?.length?Math.max(0,snapPoints.indexOf(activeSnapPoint as SheetPoint)):0;
  };
  /** Where the sheet is drawn now: where it rests, or the point a travel has reached. */
  const visual=()=>{
   if(!travel||!sheet)return position;
   const value=getComputedStyle(sheet).transform,matrix=/^matrix(3d)?\((.+)\)$/.exec(value??'');
   if(!matrix)return position;
   const numbers=matrix[2].split(',').map(Number),moved=matrix[1]?numbers[vertical()?13:12]:numbers[vertical()?5:4];
   return Number.isFinite(moved)?moved*sign():position;
  };
  /** One layout read, taken when the sheet opens, closes, is picked up or the viewport changes: never while it moves. */
  const measure=(at=visual())=>{
   const {container,snapPoints}=this.options,v=vertical(),s=sign();
   viewportWidth=Math.max(window.innerWidth,1);
   const rect=sheet!.getBoundingClientRect(),box=container?.getBoundingClientRect();
   const origin=box?(v?box.top:box.left):0;
   room=box?(v?box.height:box.width):(v?window.innerHeight:viewportWidth);
   const edge=(s>0?(v?rect.bottom:rect.right):(v?rect.top:rect.left))-at*s;
   const gap=Math.max(0,s>0?origin+room-edge:edge-origin);
   flush=gap<.5;
   // Closed is the sheet's own extent plus the space a floating sheet keeps from its edge.
   closed=(v?rect.height:rect.width)+gap;
   if(!snapPoints?.length){detents=stops=[0];return;}
   const points=snapPoints.map(sharedPoint);
   detents=points.map(point=>Math.max(0,closed-detentHeight(point,room)));
   const next=[...new Set(detentHeights(points,room).map(height=>Math.max(0,closed-height)))].sort((a,b)=>a-b);
   stops=next.length?next:[0];
  };
  const resetCache=()=>{lastMotion=null;lastSheetTransform=lastOverlayOpacity=lastWrapperTransform='';};
  const draw=(pos:number,motion:boolean)=>{
   if(motion!==lastMotion){
    lastMotion=motion;
    const t=motion?`transform ${TRAVEL}`:'none';
    sheet!.style.transition=t;
    if(overlay)overlay.style.transition=motion?`opacity ${TRAVEL}`:'none';
    if(wrapper)wrapper.style.transition=t;
   }
   const transform=offset(pos);
   if(transform!==lastSheetTransform){lastSheetTransform=transform;sheet!.style.transform=transform;}
   if(overlay){const opacity=String(fade(pos));if(opacity!==lastOverlayOpacity){lastOverlayOpacity=opacity;overlay.style.opacity=opacity;}}
   if(wrapper){const next=recede(pos);if(next!==lastWrapperTransform){lastWrapperTransform=next;wrapper.style.transform=next;}}
  };
  const hint=(moving:boolean)=>{
   if(moving){sheet!.style.setProperty(HINT,'transform');overlay?.style.setProperty(HINT,'opacity');}
   else{sheet!.style.removeProperty(HINT);overlay?.style.removeProperty(HINT);}
  };
  const halt=()=>{
   if(!travel)return;
   clearTimeout(travel.timer);
   travel.animation.onfinish=travel.animation.oncancel=null;
   travel=null;
  };
  /** The sheet has arrived: drop the transition and the compositing hints, and report a finished open or close. */
  const rest=()=>{
   halt();hint(false);resetCache();
   sheet!.style.transition='';sheet!.style.transform=position===0?'':offset(position);
   if(overshoot&&position>=0){overshoot=false;sheet!.removeAttribute('data-hig-sheet-overshoot');}
   if(overlay){const f=fade(position);overlay.style.transition='';overlay.style.opacity=f===1?'':String(f);}
   if(wrapper)wrapper.style.transition='';
   const done=settled;settled=null;done?.();
  };
  /** Travel to a position from wherever the sheet is drawn. A travel under way is retargeted, not restarted. */
  const glide=(pos:number)=>{
   halt();position=pos;
   const motion=!this.options.reducedMotion&&typeof sheet!.getAnimations==='function';
   if(motion){
    // Commit where each layer is drawn, so the transition starts there and not from an earlier frame.
    for(const layer of [sheet,overlay,wrapper])if(layer)void getComputedStyle(layer).opacity;
    hint(true);
   }
   draw(pos,motion);
   const running=motion?sheet!.getAnimations().find(animation=>(animation as CSSTransition).transitionProperty==='transform'&&animation.playState!=='finished'):undefined;
   if(!running){rest();return;}
   travel={timer:setTimeout(rest,SHEET_TRAVEL.duration+TRAVEL_GRACE),animation:running};
   running.onfinish=running.oncancel=rest;
  };
  const unlift=()=>{
   if(!lift)return;
   sheet!.style.height=lift.height;sheet!.style.bottom=lift.bottom;lift=null;
  };
  const dropWrapper=()=>{
   if(!wrapper)return;
   releaseWrapper(wrapper,wrapperDark);
   wrapper=null;wrapperDark=false;lastWrapperTransform='';lastMotion=null;
  };
  const syncWrapper=()=>{
   const {shouldScaleBackground,setBackgroundColorOnScale,noBodyStyles}=this.options;
   const target=shouldScaleBackground?document.querySelector<HTMLElement>('[data-hig-sheet-wrapper]'):null;
   if(!target){dropWrapper();return;}
   const origin=vertical()?'top':'left';
   if(target!==wrapper){
    dropWrapper();
    const dark=setBackgroundColorOnScale&&!noBodyStyles;
    wrapper=target;wrapperDark=dark;
    acquireWrapper(target,origin,dark);
    lastWrapperTransform='';lastMotion=null;
   }else target.style.transformOrigin=origin;
  };
  const dropPress=(event:PointerEvent)=>{
   if(event.pointerId!==press!.id)return;
   if(drag)this.cancel();else clearPress();
  };
  const clearPress=()=>{
   if(!press)return;
   press=null;
   window.removeEventListener('pointerup',dropPress);
   window.removeEventListener('pointercancel',dropPress);
  };
  const hold=()=>{
   const {noBodyStyles,repositionInputs,preventScroll}=this.options;
   if(repositionInputs&&preventScroll&&ios())early.push(guardFocus(sheet!,()=>this.dragged||performance.now()-scrolledAt<this.options.scrollLockTimeout));
   if(!noBodyStyles&&safari()&&!window.matchMedia?.('(display-mode: standalone)')?.matches){pinBody();early.push(()=>unpinBody(this.options.preventScrollRestoration));}
  };
  const resize=()=>{
   if(phase!=='open'||drag||!sheet)return;
   measure();
   index=Math.min(index,detents.length-1);
   const target=detents[index];
   if(travel)glide(target);
   else if(target!==position){position=target;draw(target,false);rest();}
  };
  /** `repositionInputs`: keep a bottom sheet above the software keyboard while a field in it is focused. */
  const keyboard=()=>{
   const view=window.visualViewport,{repositionInputs,fixed,direction,snapPoints}=this.options;
   if(!sheet||!view||phase!=='open')return;
   if(!repositionInputs||direction!=='bottom'){unlift();return;}
   if((view.scale??1)>1.01)return;
   const cover=window.innerHeight-view.height,focused=document.activeElement;
   const raised=cover>KEYBOARD&&(!!lift||(!!focused&&sheet.contains(focused)&&typed(focused)));
   // Back to the resting layout before it is measured or left alone.
   if(lift){sheet.style.height=lift.height;sheet.style.bottom=lift.bottom;}
   if(!raised){lift=null;return;}
   lift??={height:sheet.style.height,bottom:sheet.style.bottom};
   const rect=sheet.getBoundingClientRect(),resting=parseFloat(getComputedStyle(sheet).bottom)||0;
   sheet.style.bottom=`${resting+cover}px`;
   if(snapPoints?.length)return;
   // `fixed` keeps the top edge where it is and shortens the sheet by the keyboard. Otherwise the sheet rides up, and is
   // shortened only when it would leave the screen: a tall sheet keeps its top edge, a short one keeps a small inset.
   const limit=fixed?rect.height-cover:view.height-(rect.height>window.innerHeight*.8?Math.max(rect.top,0):KEYBOARD_INSET);
   if(fixed||rect.height>limit)sheet.style.height=`${Math.max(0,limit)}px`;
  };
  /**
   * Scroll handoff, as in Vaul. The handle always drags, and so does a sheet below its tallest detent or caught on the way.
   * At the tallest detent the content comes first: a move toward open, selected text, content scrolled away from the edge
   * the sheet closes toward, and the moments after any of those leave the sheet where it is.
   */
  const allows=(target:Element,along:number,from:number)=>{
   const now=performance.now();
   if(!vertical()||target.closest('[data-hig-sheet-handle]'))return true;
   if(from>stops[0]+.5)return true;
   if(window.getSelection?.()?.toString())return false;
   if(now-scrolledAt<this.options.scrollLockTimeout||along<0){scrolledAt=now;return false;}
   for(let node:Element|null=target;node;node=node===sheet?null:node.parentElement){
    if(node.scrollHeight>node.clientHeight&&(sign()>0?node.scrollTop>0:node.scrollTop+node.clientHeight<node.scrollHeight-1)){scrolledAt=now;return false;}
   }
   return true;
  };
  /** Whether the press has become a drag of the sheet, deciding it once the pointer has left `slop`. */
  const begin=(x:number,y:number,time:number,slop:number)=>{
   const v=vertical(),along=(v?y-press!.y:x-press!.x)*sign(),across=Math.abs(v?x-press!.x:y-press!.y);
   if(Math.abs(along)<=slop&&across<=slop)return false;
   // A gesture across the sheet's axis belongs to the content.
   if(across>Math.abs(along)){clearPress();return false;}
   const from=visual();
   if(!allows(press!.target,along,from)){press!.scrolled=true;return false;}
   const at=v?y:x;
   // Pick the sheet up where it is drawn, in the middle of a travel or at rest.
   halt();measure(from);position=from;draw(from,false);hint(true);
   sheet!.toggleAttribute('data-hig-sheet-dragging',true);
   // The sheet keeps the pointer for the rest of the drag, outside its own box and the window too.
   try{sheet!.setPointerCapture?.(press!.id);}catch{/* The pointer is already gone. */}
   this.dragged=true;
   drag={start:from,origin:at,scrolled:press!.scrolled,samples:[{time,at}]};
   return true;
  };
  // A touch the sheet is dragged by must not also scroll: the decision is made by the first touch move, before the browser
  // starts a scroll it will not hand back.
  const touch=(event:TouchEvent)=>{
   const point=event.touches[0];
   if(!press?.touch||!event.cancelable)return;
   if(!drag&&point&&event.touches.length===1)begin(point.clientX,point.clientY,event.timeStamp,SLOP_MOUSE);
   if(drag)event.preventDefault();
  };
  const arm=()=>{
   syncWrapper();
   undo.push(
    listen(sheet,'touchmove',touch as EventListener,{passive:false}),
    listen(sheet,'scroll',()=>{scrolledAt=performance.now();},{capture:true,passive:true}),
    listen(window,'resize',resize),
    listen(window.visualViewport,'resize',keyboard),
    ()=>{unlift();dropWrapper();},
   );
  };
  const follow=(event:SheetPointer)=>{
   const at=vertical()?event.clientY:event.clientX;
   position=dragPosition(drag!.start+(at-drag!.origin)*sign(),stops[0],stops[stops.length-1],closed,this.options.dismissible);
   draw(position,false);
   // A flush sheet pulled past its full height trails its fill behind it.
   const nextOvershoot=position<0&&flush;
   if(nextOvershoot!==overshoot){overshoot=nextOvershoot;sheet!.toggleAttribute('data-hig-sheet-overshoot',nextOvershoot);}
   const {samples}=drag!,prev=samples[samples.length-1];
   if(event.timeStamp!==prev.time||at!==prev.at){
    samples.push({time:event.timeStamp,at});
    while(samples.length>2&&event.timeStamp-samples[1].time>VELOCITY_WINDOW)samples.shift();
   }
   this.options.onDrag?.(event,1-fade(position));
  };
  /** Pixels per second toward closed over the last of the drag, or none when the pointer rested before letting go. */
  const velocity=(active:DragState,time:number)=>{
   const {samples}=active,last=samples[samples.length-1];
   if(time<last.time||time-last.time>VELOCITY_WINDOW)return 0;
   let first=last;
   for(let i=samples.length-1;i>=0&&last.time-samples[i].time<=VELOCITY_WINDOW;i--)first=samples[i];
   const elapsed=last.time-first.time;
   return elapsed>0?(last.at-first.at)*sign()/elapsed*1000:0;
  };
  this.attach=next=>{
   if(next===sheet)return;
   if(sheet)this.release();
   sheet=next;this.sync();
  };
  this.attachOverlay=next=>{
   if(next===overlay)return;
   overlay=next;lastOverlayOpacity='';lastMotion=null;
   if(phase!=='idle'&&!travel)next.style.opacity=lastOverlayOpacity=String(fade(position));
  };
  this.release=()=>{
   halt();clearPress();drag=null;settled=null;resetCache();
   for(const stop of [...early.splice(0),...undo.splice(0)])stop();
   phase='idle';sheet=overlay=null;position=index=0;overshoot=false;
  };
  this.settle=()=>{
   if(phase!=='open'||drag||!sheet)return;
   measure();
   const next=activeIndex(),target=detents[next];
   if(next===index&&target===position)return;
   index=next;glide(target);
  };
  this.sync=()=>{
   if(!sheet)return;
   if(this.options.open){
    if(phase==='open'){
     if(this.options.direction!=='bottom')unlift();
     syncWrapper();this.settle();
     if(wrapper&&!travel)wrapper.style.transform=lastWrapperTransform=recede(position);
     return;
    }
    // A sheet reopened while it closes turns round where it is; a new one starts from closed.
    const fresh=phase==='idle';
    phase='open';measure();
    if(fresh){arm();position=closed;draw(closed,false);}
    hold();
    index=activeIndex();settled=()=>this.options.onSettled(true);
    glide(detents[index]);
   }else if(phase==='open'){
    phase='closing';clearPress();drag=null;sheet.removeAttribute('data-hig-sheet-dragging');
    // The page is let go as the close starts, the sheet's own listeners when it ends.
    for(const stop of early.splice(0))stop();
    measure();
    settled=()=>{phase='idle';for(const stop of undo.splice(0))stop();this.options.onSettled(false);};
    glide(closed);
   }else if(phase==='idle')this.options.onSettled(false);
  };
  this.down=event=>{
   const target=event.target;
   if(event.isPrimary===false||(event.pointerType==='mouse'&&event.button!==0))return;
   // A new primary press ends one whose release never arrived.
   if(press)this.cancel();
   this.dragged=false;
   if(!sheet||phase!=='open'||!(target instanceof Element)||!sheet.contains(target))return;
   if(this.options.handleOnly&&!target.closest('[data-hig-sheet-handle]'))return;
   if(guarded(target,sheet))return;
   press={id:event.pointerId,x:event.clientX,y:event.clientY,target,touch:event.pointerType==='touch',scrolled:false};
   window.addEventListener('pointerup',dropPress);window.addEventListener('pointercancel',dropPress);
  };
  this.move=event=>{
   if(!press||event.pointerId!==press.id)return;
   if(!drag&&!begin(event.clientX,event.clientY,event.timeStamp,press.touch?SLOP_TOUCH:SLOP_MOUSE))return;
   follow(event);
  };
  this.up=event=>{
   const active=drag;
   if(!press||event.pointerId!==press.id)return;
   clearPress();drag=null;
   if(!active||!sheet)return;
   sheet.removeAttribute('data-hig-sheet-dragging');
   const lowest=stops[stops.length-1],{snapPoints,closeThreshold,snapToSequentialPoint,dismissible}=this.options;
   const {samples}=active,last=samples[samples.length-1],upAt=vertical()?event.clientY:event.clientX;
   if(event.timeStamp>last.time&&upAt!==last.at)samples.push({time:event.timeStamp,at:upAt});
   let speed=velocity(active,event.timeStamp);
   // Sequential detents: a throw is read as a flick, so it steps one detent and never skips to the end.
   if(snapToSequentialPoint)speed=Math.max(1-SHEET_THROW,Math.min(SHEET_THROW-1,speed));
   // The shared rule closes past SHEET_CLOSE of the way from the lowest detent to closed; `closeThreshold` moves that line.
   const line=lowest+(closed-lowest)*closeThreshold/SHEET_CLOSE;
   const stop=releaseTarget(position,speed,stops,line,dismissible,active.start,active.scrolled,room);
   this.options.onRelease?.(event,stop!==-1);
   // A closing release leaves the sheet where it was let go: an accepted close travels on from there, a declined one returns.
   if(stop===-1){this.options.requestClose();return;}
   index=Math.max(0,detents.indexOf(stops[stop]));
   glide(stops[stop]);
   if(snapPoints?.length)this.options.selectSnapPoint(snapPoints[index]);
  };
  this.cancel=event=>{
   const active=drag;
   if(event&&press&&event.pointerId!==press.id)return;
   clearPress();drag=null;
   if(!active||!sheet)return;
   sheet.removeAttribute('data-hig-sheet-dragging');
   index=activeIndex();glide(detents[index]);
  };
 }
}
