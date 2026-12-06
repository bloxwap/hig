// @vitest-environment jsdom
import React,{StrictMode,useState} from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {GestureSheet,GestureSheetView,type GestureSheetProps} from '../packages/hig/react/src/gesture-sheet';
import {SheetEngine,sharedPoint,type SheetEngineOptions} from '../packages/hig/react/src/gesture-sheet-engine';
import {HIGProvider} from '../packages/hig/react/src/provider';

type Travel={transitionProperty:string;playState:string;onfinish:(()=>void)|null};
const VIEWPORT=800,WIDTH=390;
const BASE_COMPUTED=window.getComputedStyle.bind(window);
const restore:(()=>void)[]=[];

function setProp(target:object,key:PropertyKey,value:unknown){
 const had=Object.prototype.hasOwnProperty.call(target,key);
 const desc=Object.getOwnPropertyDescriptor(target,key);
 Object.defineProperty(target,key,{configurable:true,writable:true,value});
 restore.push(()=>{
  if(had&&desc)Object.defineProperty(target,key,desc);
  else delete (target as Record<PropertyKey,unknown>)[key];
 });
}

function stage({height=400,width=300,direction='bottom',motion=true,matrix}:{height?:number;width?:number;direction?:'bottom'|'top'|'left'|'right';motion?:boolean;matrix?:()=>string|undefined}={}){
 const env={
  flight:null as number|null,
  height,
  width,
  travels:new Map<Element,Travel>(),
  arrive:(element:Element)=>act(()=>{env.travels.get(element)?.onfinish?.();}),
 };
 setProp(window,'innerHeight',VIEWPORT);
 setProp(window,'innerWidth',WIDTH);
 vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
  if(this.hasAttribute('data-container'))return {x:10,y:20,top:20,left:10,right:310,bottom:520,width:300,height:500,toJSON:()=>({})} as DOMRect;
  if(this.hasAttribute('data-empty-container'))return {x:0,y:0,top:0,left:0,right:0,bottom:0,width:0,height:0,toJSON:()=>({})} as DOMRect;
  if(!this.hasAttribute('data-hig-sheet'))return {x:0,y:0,top:0,left:0,right:0,bottom:0,width:0,height:0,toJSON:()=>({})} as DOMRect;
  const shift=env.flight??0;
  if(direction==='bottom'){const top=VIEWPORT-env.height+shift;return {x:0,y:top,top,left:0,right:WIDTH,bottom:top+env.height,width:WIDTH,height:env.height,toJSON:()=>({})} as DOMRect;}
  if(direction==='top'){const top=-shift;return {x:0,y:top,top,left:0,right:WIDTH,bottom:top+env.height,width:WIDTH,height:env.height,toJSON:()=>({})} as DOMRect;}
  if(direction==='right'){const left=WIDTH-env.width+shift;return {x:left,y:0,top:0,left,right:left+env.width,bottom:VIEWPORT,width:env.width,height:VIEWPORT,toJSON:()=>({})} as DOMRect;}
  const left=-shift;return {x:left,y:0,top:0,left,right:left+env.width,bottom:VIEWPORT,width:env.width,height:VIEWPORT,toJSON:()=>({})} as DOMRect;
 });
 vi.spyOn(window,'getComputedStyle').mockImplementation((element:Element,pseudo?:string|null)=>{
  const style=BASE_COMPUTED(element,pseudo);
  if(!(element instanceof HTMLElement)||!element.hasAttribute('data-hig-sheet'))return style;
  return new Proxy(style,{get:(target,key)=>{
   if(key==='transform'&&matrix)return matrix();
   const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
  }});
 });
 if(motion){
  setProp(HTMLElement.prototype,'getAnimations',function(this:HTMLElement){
   const [property]=this.style.transition.split(' ');
   if(!property||property==='none')return [];
   const running:Travel={transitionProperty:property,playState:'running',onfinish:null};
   env.travels.set(this,running);
   return [running];
  });
 }
 return env;
}

function pointer(type:'pointerdown'|'pointermove'|'pointerup'|'pointercancel',target:Element,x:number,y:number,time:number,init:{pointerId?:number;pointerType?:string;button?:number;isPrimary?:boolean}={}){
 const event=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:init.button??0});
 Object.defineProperties(event,{
  pointerId:{value:init.pointerId??1},
  pointerType:{value:init.pointerType??'mouse'},
  isPrimary:{value:init.isPrimary??true},
  timeStamp:{value:time},
 });
 fireEvent(target,event);
}

afterEach(()=>{
 cleanup();
 for(const undo of restore.splice(0).reverse())undo();
 document.body.removeAttribute('style');
 window.history.replaceState({},'','/');
 vi.unstubAllGlobals();
 vi.restoreAllMocks();
});

describe('SheetEngine direct and platform coverage',()=>{
 it('parses percentage, pixel and numeric snap points via sharedPoint',()=>{
  expect(sharedPoint(0.5)).toBe('50%');
  expect(sharedPoint(' 40% ')).toBe('40%');
  expect(sharedPoint('320px')).toBe(320);
 });

 it('pins and restores body styles on Safari, handles nested sheets, standalone mode and preventScrollRestoration',()=>{
  setProp(navigator,'userAgent','Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15');
  setProp(window,'scrollX',12);
  setProp(window,'scrollY',80);
  const scrollTo=vi.fn();
  setProp(window,'scrollTo',scrollTo);
  let standalone=false;
  setProp(window,'matchMedia',()=>({matches:standalone,media:'',addEventListener(){},removeEventListener(){}}));
  stage({motion:false});

  document.body.style.top='10px';
  const a=render(<GestureSheet open onOpenChange={()=>{}} title='A'>A</GestureSheet>);
  expect(document.body.style.position).toBe('fixed');
  // Second concurrent sheet increments pins without re-pinning.
  const b=render(<GestureSheet open onOpenChange={()=>{}} title='B'>B</GestureSheet>);
  b.rerender(<GestureSheet open={false} onOpenChange={()=>{}} title='B'>B</GestureSheet>);
  // First sheet still holds the pin.
  expect(document.body.style.position).toBe('fixed');
  a.rerender(<GestureSheet open={false} onOpenChange={()=>{}} title='A'>A</GestureSheet>);
  expect(document.body.style.top).toBe('10px');
  expect(document.body.style.left).toBe('');
  expect(scrollTo).toHaveBeenCalledWith(12,80);
  a.unmount();b.unmount();

  // preventScrollRestoration: unchanged URL restores scroll, changed URL skips scroll restoration.
  scrollTo.mockClear();
  const c=render(<GestureSheet open onOpenChange={()=>{}} title='C' backendProps={{preventScrollRestoration:true}}>C</GestureSheet>);
  c.rerender(<GestureSheet open={false} onOpenChange={()=>{}} title='C' backendProps={{preventScrollRestoration:true}}>C</GestureSheet>);
  expect(scrollTo).toHaveBeenCalledWith(12,80);
  c.unmount();

  scrollTo.mockClear();
  const d=render(<GestureSheet open onOpenChange={()=>{}} title='D' backendProps={{preventScrollRestoration:true}}>D</GestureSheet>);
  window.history.pushState({},'','/changed');
  d.rerender(<GestureSheet open={false} onOpenChange={()=>{}} title='D' backendProps={{preventScrollRestoration:true}}>D</GestureSheet>);
  expect(scrollTo).not.toHaveBeenCalled();
  d.unmount();

  // Standalone display mode skips pinning.
  standalone=true;
  const e=render(<GestureSheet open onOpenChange={()=>{}} title='E'>E</GestureSheet>);
  expect(document.body.style.position).toBe('');
  e.unmount();
 });

 it('runs iOS focus guard for touch, focus, reveal above/below scroll container, pending viewport resize and scroll lock',async()=>{
  setProp(navigator,'platform','MacIntel');
  setProp(navigator,'maxTouchPoints',5);
  setProp(window,'scrollX',0);
  setProp(window,'scrollY',50);
  const scrollTo=vi.fn();
  setProp(window,'scrollTo',scrollTo);
  const rafs:FrameRequestCallback[]=[];
  vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>{rafs.push(cb);return rafs.length;});
  const flushRaf=()=>{for(const cb of rafs.splice(0))cb(0);};

  const view=Object.assign(new EventTarget(),{height:VIEWPORT});
  vi.stubGlobal('visualViewport',view);
  stage({motion:false});

  let fieldTop=500,fieldBottom=540;
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
   if(this.hasAttribute('data-scroller'))return {x:0,y:100,top:100,left:0,right:300,bottom:400,width:300,height:300,toJSON:()=>({})} as DOMRect;
   if(this.hasAttribute('data-field'))return {x:0,y:fieldTop,top:fieldTop,left:0,right:200,bottom:fieldBottom,width:200,height:40,toJSON:()=>({})} as DOMRect;
   if(this.hasAttribute('data-hig-sheet'))return {x:0,y:400,top:400,left:0,right:WIDTH,bottom:VIEWPORT,width:WIDTH,height:400,toJSON:()=>({})} as DOMRect;
   return {x:0,y:0,top:0,left:0,right:0,bottom:0,width:0,height:0,toJSON:()=>({})} as DOMRect;
  });

  const mounted=render(
   <GestureSheet open onOpenChange={()=>{}} title='iOS'>
    <div data-scroller='' style={{overflowY:'auto'}}>
     <div style={{overflowY:'visible'}}>
      <input data-field='' aria-label='Name'/>
      <input data-field='' aria-label='Email'/>
      <button type='button'>Plain</button>
     </div>
    </div>
   </GestureSheet>,
  );

  const scroller=document.querySelector<HTMLElement>('[data-scroller]')!;
  Object.defineProperty(scroller,'scrollTop',{configurable:true,writable:true,value:100});
  const name=screen.getByLabelText('Name');
  const email=screen.getByLabelText('Email');
  const btn=screen.getByRole('button',{name:'Plain'});

  // touchend on non-typed button and non-HTMLElement target -> ignored.
  const touchBtn=new Event('touchend',{bubbles:true,cancelable:true});
  fireEvent(btn,touchBtn);
  expect(touchBtn.defaultPrevented).toBe(false);
  const touchDoc=new Event('touchend',{bubbles:true,cancelable:true});
  document.dispatchEvent(touchDoc);

  // touchend on unfocused input -> prevented, translated away, focused; second touchend on already focused input -> ignored.
  const touchName=new Event('touchend',{bubbles:true,cancelable:true});
  fireEvent(name,touchName);
  expect(touchName.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(name);
  const touchAgain=new Event('touchend',{bubbles:true,cancelable:true});
  fireEvent(name,touchAgain);
  expect(touchAgain.defaultPrevented).toBe(false);
  flushRaf();
  expect(name.style.transform).toBe('');

  // Focus on non-typed element ignored.
  fireEvent.focus(btn);
  document.dispatchEvent(new FocusEvent('focus'));

  // Focus when visualViewport is full height -> registers pendingResize; resize triggers reveal (below box).
  fieldTop=450;fieldBottom=490;
  fireEvent.focus(name);
  flushRaf();
  view.dispatchEvent(new Event('resize'));
  const afterBelow=scroller.scrollTop;
  expect(afterBelow).toBeGreaterThan(100);

  // Focus again when full height -> registers pendingResize, then focus email clears previous pendingResize.
  fireEvent.focus(name);
  flushRaf();
  // Shrink viewport height -> immediate reveal branch (field above box).
  view.height=500;
  fieldTop=20;fieldBottom=60;
  fireEvent.focus(email);
  flushRaf();
  flushRaf();
  expect(scroller.scrollTop).toBeLessThan(afterBelow);

  // Field already inside box -> no scroll change.
  const before=scroller.scrollTop;
  fieldTop=150;fieldBottom=190;
  fireEvent.focus(name);
  flushRaf();
  flushRaf();
  expect(scroller.scrollTop).toBe(before);

  // No visualViewport -> returns cleanly in away callback.
  vi.stubGlobal('visualViewport',undefined);
  fireEvent.focus(email);
  flushRaf();

  // Window scroll event restores locked position only when moved.
  window.dispatchEvent(new Event('scroll'));
  expect(scrollTo).not.toHaveBeenCalled();
  setProp(window,'scrollY',99);
  window.dispatchEvent(new Event('scroll'));
  expect(scrollTo).toHaveBeenCalledWith(0,50);

  // After dragging, touchend sees dragged() === true and bails.
  const sheet=screen.getByRole('dialog');
  pointer('pointerdown',sheet,100,500,100);
  pointer('pointermove',sheet,100,520,110);
  pointer('pointerup',sheet,100,520,120);
  const afterDragTouch=new Event('touchend',{bubbles:true,cancelable:true});
  fireEvent(name,afterDragTouch);
  expect(afterDragTouch.defaultPrevented).toBe(false);

  mounted.unmount();
 });

 it('supports horizontal directions (left/right), top direction scroll handoff, container bounds, zero room, matrix3d and invalid matrix',()=>{
  const container=document.createElement('div');
  container.setAttribute('data-container','');
  document.body.append(container);
  restore.push(()=>container.remove());

  const page=document.createElement('div');
  page.setAttribute('data-hig-sheet-wrapper','');
  document.body.append(page);
  restore.push(()=>page.remove());

  // Right direction with shouldScaleBackground + setBackgroundColorOnScale=false + container + matrix3d.
  let matrixText:string|undefined='matrix3d(1,0,0,0, 0,1,0,0, 0,0,1,0, 40,0,0,1)';
  const envRight=stage({direction:'right',matrix:()=>matrixText});
  const right=render(
   <GestureSheet open onOpenChange={()=>{}} title='Right' backendProps={{direction:'right',container,shouldScaleBackground:true,setBackgroundColorOnScale:false,snapPoints:['40%','80%']}}>
    <p data-testid='r-body'>R</p>
   </GestureSheet>,
  );
  const rSheet=screen.getByRole('dialog');
  expect(page.style.transformOrigin).toBe('left');
  expect(document.body.style.background).toBe('');
  // Catch mid-flight via matrix3d on horizontal axis, then invalid matrix, then undefined transform.
  pointer('pointerdown',rSheet,100,200,100);
  pointer('pointermove',rSheet,140,200,100); // same timestamp -> velocity elapsed === 0
  pointer('pointerup',rSheet,140,200,100);
  matrixText='matrix(1, 0, 0, 1, NaN, NaN)';
  pointer('pointerdown',rSheet,100,200,200);
  pointer('pointermove',rSheet,120,200,220);
  pointer('pointerup',rSheet,120,200,240);
  matrixText=undefined;
  // Pointer move while travel active with undefined transform covers `value ?? ''` in visual().
  pointer('pointerdown',rSheet,100,200,300);
  pointer('pointermove',rSheet,120,200,320);
  pointer('pointerup',rSheet,120,200,340);
  envRight.arrive(rSheet);
  right.unmount();

  // Left direction (horizontal negative sign) + matrix 2D.
  matrixText='matrix(1, 0, 0, 1, -30, 0)';
  const envLeft=stage({direction:'left',matrix:()=>matrixText});
  const left=render(
   <GestureSheet open onOpenChange={()=>{}} title='Left' backendProps={{direction:'left',container,snapPoints:[0.5],fadeFromIndex:0}}>
    <p>L</p>
   </GestureSheet>,
  );
  const lSheet=screen.getByRole('dialog');
  pointer('pointerdown',lSheet,200,200,100);
  pointer('pointermove',lSheet,150,200,120);
  pointer('pointerup',lSheet,150,200,140);
  envLeft.arrive(lSheet);
  left.unmount();

  // Top direction with scrollable content away from bottom edge (sign < 0 branch of allows) + vertical matrix3d.
  matrixText='matrix3d(1,0,0,0, 0,1,0,0, 0,0,1,0, 0,-25,0,1)';
  const envTop=stage({direction:'top',matrix:()=>matrixText});
  const topView=render(
   <GestureSheet open onOpenChange={()=>{}} title='Top' contentMode='custom' backendProps={{direction:'top',container,scrollLockTimeout:0}}>
    <div data-testid='top-scroll' style={{overflow:'auto'}}><p data-testid='top-row'>Row</p></div>
   </GestureSheet>,
  );
  const topScroller=screen.getByTestId('top-scroll');
  Object.defineProperties(topScroller,{scrollHeight:{configurable:true,value:1000},clientHeight:{configurable:true,value:300},scrollTop:{configurable:true,writable:true,value:100}});
  envTop.arrive(screen.getByRole('dialog'));
  const topRow=screen.getByTestId('top-row');
  pointer('pointerdown',topRow,100,200,100);
  pointer('pointermove',topRow,100,160,120);
  pointer('pointerup',topRow,100,160,140);
  // Also catch mid-flight with matrix3d vertical.
  topView.rerender(<GestureSheet open={false} onOpenChange={()=>{}} title='Top' contentMode='custom' backendProps={{direction:'top',container,scrollLockTimeout:0}}><div data-testid='top-scroll'/></GestureSheet>);
  topView.rerender(<GestureSheet open onOpenChange={()=>{}} title='Top' contentMode='custom' backendProps={{direction:'top',container,scrollLockTimeout:0}}><div data-testid='top-scroll'/></GestureSheet>);
  topView.unmount();

  // Zero-height container with snapPoints -> detentHeights returns [] -> stops falls back to [0].
  const empty=document.createElement('div');
  empty.setAttribute('data-empty-container','');
  document.body.append(empty);
  restore.push(()=>empty.remove());
  stage({direction:'bottom',motion:false});
  const zero=render(<GestureSheet open onOpenChange={()=>{}} title='Zero' backendProps={{container:empty,snapPoints:[0.5]}}>Z</GestureSheet>);
  expect(screen.getByRole('dialog')).toBeTruthy();
  zero.unmount();
 });

 it('covers resize while travelling, dragging, resting changed/unchanged, keyboard short sheet and snapPoints, pointer edge cases and direct SheetEngine guards',()=>{
  const env=stage({height:300});
  const view=Object.assign(new EventTarget(),{height:VIEWPORT});
  vi.stubGlobal('visualViewport',view);

  const mounted=render(
   <GestureSheet open onOpenChange={()=>{}} title='Resize'>
    <input aria-label='Field'/>
   </GestureSheet>,
  );
  const sheet=screen.getByRole('dialog');

  // Resize while travelling -> glides to updated target.
  window.dispatchEvent(new Event('resize'));
  env.arrive(sheet);

  // Resize while at rest with unchanged target -> no-op.
  window.dispatchEvent(new Event('resize'));

  // Resize while at rest with snapPoints and changed height -> snaps immediately.
  mounted.rerender(
   <GestureSheet open onOpenChange={()=>{}} title='Resize' backendProps={{snapPoints:[0.5]}}>
    <input aria-label='Field'/>
   </GestureSheet>,
  );
  env.arrive(sheet);
  env.height=500;
  window.dispatchEvent(new Event('resize'));

  // Keyboard with snapPoints returns early after raising bottom.
  screen.getByLabelText('Field').focus();
  act(()=>{view.height=500;view.dispatchEvent(new Event('resize'));});
  expect(sheet.style.bottom).toBe('300px');
  act(()=>{view.height=VIEWPORT;view.dispatchEvent(new Event('resize'));});

  // Short sheet (height <= 0.8 * innerHeight) without snapPoints uses KEYBOARD_INSET.
  mounted.rerender(<GestureSheet open onOpenChange={()=>{}} title='Resize'><input aria-label='Field'/></GestureSheet>);
  env.arrive(sheet);
  env.height=300;
  screen.getByLabelText('Field').focus();
  act(()=>{view.height=500;view.dispatchEvent(new Event('resize'));});
  expect(sheet.style.bottom).toBe('300px');
  act(()=>{view.height=VIEWPORT;view.dispatchEvent(new Event('resize'));});

  // Pointer edge cases: non-primary, right button, non-cancelable touchmove, second press cancelling first,
  // wrong pointerId cancel, cancel before drag, resize while dragging, pointerdown while closing.
  pointer('pointerdown',sheet,100,500,100,{isPrimary:false});
  pointer('pointerdown',sheet,100,500,100,{button:2});
  const nonCancelTouch=new Event('touchmove',{bubbles:true,cancelable:false});
  Object.defineProperty(nonCancelTouch,'touches',{value:[]});
  fireEvent(sheet,nonCancelTouch);

  // First press without drag, then cancel with wrong pointerId (ignored), then cancel with right pointerId (!drag early return).
  pointer('pointerdown',sheet,100,500,200,{pointerId:1});
  pointer('pointercancel',sheet,100,500,205,{pointerId:2});
  pointer('pointercancel',sheet,100,500,210,{pointerId:1});

  // Start drag, fire window resize while dragging (early return), then new pointerdown cancels prior press.
  pointer('pointerdown',sheet,100,500,300,{pointerId:1});
  pointer('pointermove',sheet,100,540,310,{pointerId:1});
  window.dispatchEvent(new Event('resize'));
  pointer('pointerdown',sheet,100,540,320,{pointerId:2});
  pointer('pointerup',sheet,100,540,330,{pointerId:2});

  // Start closing -> pointerdown during closing is ignored, and syncing again while closing covers `phase === 'closing'` else branch.
  mounted.rerender(<GestureSheet open={false} onOpenChange={()=>{}} title='Resize'><input aria-label='Field'/></GestureSheet>);
  mounted.rerender(<GestureSheet open={false} onOpenChange={()=>{}} title='Resize' backendProps={{snapPoints:[1],fadeFromIndex:0}}><input aria-label='Field'/></GestureSheet>);
  pointer('pointerdown',sheet,100,500,400);
  env.arrive(sheet);
  mounted.unmount();

  // Direct SheetEngine API guards: attach same element, swap elements, attachOverlay at rest, sync while idle & closed, no overlay,
  // and resize when snapPoints shrank below this.index (covers `this.detents[this.index] ?? 0`).
  const settled=vi.fn();
  const baseOptions:SheetEngineOptions={
   open:false,direction:'bottom',snapToSequentialPoint:false,handleOnly:false,dismissible:true,
   closeThreshold:0.25,scrollLockTimeout:100,reducedMotion:true,shouldScaleBackground:false,
   setBackgroundColorOnScale:false,noBodyStyles:true,repositionInputs:false,fixed:false,
   preventScroll:false,preventScrollRestoration:false,requestClose:vi.fn(),selectSnapPoint:vi.fn(),onSettled:settled,
  };
  const engine=new SheetEngine();
  engine.options=baseOptions;
  const el1=document.createElement('div'),el2=document.createElement('div'),ov=document.createElement('div');
  el1.setAttribute('data-hig-sheet','');el2.setAttribute('data-hig-sheet','');
  document.body.append(el1,el2,ov);
  restore.push(()=>{el1.remove();el2.remove();ov.remove();});

  // Closed idle sync calls onSettled(false).
  engine.attach(el1);
  expect(settled).toHaveBeenCalledWith(false);
  // Same element attach returns early.
  engine.attach(el1);
  // Open without overlay (covers !overlay branches in draw/rest) on snap point index 1, then shrink snapPoints before resize.
  engine.options={...baseOptions,open:true,snapPoints:[0.25,0.75],activeSnapPoint:0.75};
  engine.sync();
  engine.options={...baseOptions,open:true,snapPoints:[0.5],activeSnapPoint:0.5};
  window.dispatchEvent(new Event('resize'));
  // Attaching overlay while open & not travelling syncs opacity immediately.
  engine.attachOverlay(ov);
  expect(ov.style.opacity).toBe('1');
  // Swapping to a new sheet element releases previous first.
  engine.attach(el2);
  engine.release();
 });
});

describe('GestureSheet and GestureSheetView remaining branches',()=>{
 it('handles dynamic sizing shrink, null progress, MutationObserver height override & absence, StrictMode, ref swapping, handle close, pointer/context cancel and view swaps',()=>{
  stage({motion:false});

  // 1. Dynamic sizing with ResizeObserver + MutationObserver + card.animate.
  let roCb:ResizeObserverCallback|null=null;
  class FakeRO{
   constructor(cb:ResizeObserverCallback){roCb=cb;}
   observe(){}
   unobserve(){}
   disconnect(){}
  }
  vi.stubGlobal('ResizeObserver',FakeRO);

  const anims:{cancel:ReturnType<typeof vi.fn>;onfinish:(()=>void)|null;oncancel:(()=>void)|null;effect:{getComputedTiming:()=>{progress:number|null}}}[]=[];
  const origAnimate=HTMLElement.prototype.animate;
  setProp(HTMLElement.prototype,'animate',function(){
   const anim={cancel:vi.fn(),onfinish:null as (()=>void)|null,oncancel:null as (()=>void)|null,effect:{getComputedTiming:()=>({progress:null as number|null})}};
   anims.push(anim);
   return anim as unknown as Animation;
  });
  restore.push(()=>{if(origAnimate)HTMLElement.prototype.animate=origAnimate;});

  const moCbs:MutationCallback[]=[];
  const OrigMO=window.MutationObserver;
  class FakeMO{
   constructor(cb:MutationCallback){moCbs.push(cb);}
   observe(){}
   disconnect(){}
  }
  vi.stubGlobal('MutationObserver',FakeMO);

  const dyn=render(
   <GestureSheet open onOpenChange={()=>{}} title='Dyn' enableDynamicSizing>
    <p>Content</p>
   </GestureSheet>,
  );
  const content=document.querySelector<HTMLElement>('.hig-gesture-dynamic')!;
  const card=content.parentElement!;

  // Initial measurement -> grow to 300 -> finish -> shrink to 150 (sets minHeight='300px') -> interrupt with progress: null.
  act(()=>{roCb?.([{target:content,borderBoxSize:[{blockSize:300}]} as unknown as ResizeObserverEntry],{} as ResizeObserver);});
  act(()=>{anims.at(-1)!.onfinish?.();});
  act(()=>{roCb?.([{target:content,borderBoxSize:[{blockSize:150}]} as unknown as ResizeObserverEntry],{} as ResizeObserver);});
  expect(card.style.minHeight).toBe('300px');
  act(()=>{roCb?.([{target:content,borderBoxSize:[{blockSize:220}]} as unknown as ResizeObserverEntry],{} as ResizeObserver);});
  // MutationObserver fires without style.height (no cancel), then with style.height (cancels).
  const savedFinish=anims.at(-1)!.onfinish!;
  act(()=>{for(const cb of moCbs)cb([],{} as MutationObserver);});
  expect(anims.at(-1)!.cancel).not.toHaveBeenCalled();
  card.style.height='200px';
  act(()=>{for(const cb of moCbs)cb([],{} as MutationObserver);});
  expect(anims.at(-1)!.cancel).toHaveBeenCalled();
  card.style.height='';
  // Stale onfinish callback captured before cancel hits `running?.animation === animation` false branch.
  act(()=>{savedFinish();});
  dyn.unmount();
  vi.stubGlobal('MutationObserver',OrigMO);

  // 2. StrictMode re-attaches seen.current, contentRef swap (callback without cleanup -> ref2 -> undefined),
  // handle click on last snap point closes sheet, closing from 2nd snap point resets to 1st, lostpointercapture & contextmenu cancel.
  const refCalls:(HTMLDivElement|null)[]=[];
  const refA=(el:HTMLDivElement|null)=>{refCalls.push(el);};
  const refB=React.createRef<HTMLDivElement>();
  const onOpen=vi.fn(),setSnap=vi.fn(),onLost=vi.fn(),onCtx=vi.fn();
  const baseProps=(extra:Partial<GestureSheetProps>={}):GestureSheetProps=>({
   open:true,
   onOpenChange:onOpen,
   title:'Snap',
   children:<button type='button'>Child</button>,
   contentRef:refA,
   contentProps:{onLostPointerCapture:onLost,onContextMenu:onCtx},
   backendProps:{snapPoints:[0.25,0.75],activeSnapPoint:0.75,setActiveSnapPoint:setSnap},
   ...extra,
  } as GestureSheetProps);
  const strict=render(<StrictMode><GestureSheet {...baseProps()}><button type='button'>Child</button></GestureSheet></StrictMode>);
  const sheet=screen.getByRole('dialog');
  const handle=document.querySelector<HTMLElement>('[data-hig-sheet-handle]')!;

  // Swap contentRef from callback refA to object refB, then to undefined.
  strict.rerender(<StrictMode><GestureSheet {...baseProps({contentRef:refB})}><button type='button'>Child</button></GestureSheet></StrictMode>);
  expect(refCalls).toContain(null);
  expect(refB.current).toBe(sheet);
  strict.rerender(<StrictMode><GestureSheet {...baseProps({contentRef:undefined})}><button type='button'>Child</button></GestureSheet></StrictMode>);
  expect(refB.current).toBeNull();

  // lostpointercapture on child (target !== currentTarget) vs on sheet (target === currentTarget) and contextmenu.
  fireEvent(screen.getByRole('button',{name:'Child'}),new Event('lostpointercapture',{bubbles:true}));
  fireEvent(sheet,new Event('lostpointercapture',{bubbles:true}));
  fireEvent.contextMenu(sheet);
  expect(onLost).toHaveBeenCalledTimes(2);
  expect(onCtx).toHaveBeenCalledTimes(1);

  // Tap handle at tallest detent -> requests close.
  fireEvent.click(handle);
  expect(onOpen).toHaveBeenCalledWith(false);

  // Close sheet while on 2nd snap point -> onSettled(false) resets snap to points[0].
  strict.rerender(<StrictMode><GestureSheet {...baseProps({open:false,contentRef:undefined})}><button type='button'>Child</button></GestureSheet></StrictMode>);
  expect(setSnap).toHaveBeenCalledWith(0.25);
  strict.unmount();

  // 3. GestureSheetView rapid a -> b -> a swap so stale out.onfinish sees leaving.key === viewKey.
  function SwapDemo(){
   const [step,setStep]=useState<'a'|'b'>('a');
   return <>
    <button type='button' onClick={()=>setStep(s=>s==='a'?'b':'a')}>Toggle</button>
    <GestureSheetView viewKey={step}><span>{step}</span></GestureSheetView>
   </>;
  }
  anims.length=0;
  const swap=render(<HIGProvider><SwapDemo/></HIGProvider>);
  fireEvent.click(screen.getByRole('button',{name:'Toggle'}));
  // Swap back to 'a' so leaving becomes 'b' while viewKey is 'a', then fire done when leaving is already cleared.
  fireEvent.click(screen.getByRole('button',{name:'Toggle'}));
  const outFromB=anims.at(-1)!;
  const doneB=outFromB.onfinish!;
  act(()=>{doneB();});
  // Calling captured done callback again when leaving is already null hits `: current` branch.
  act(()=>{doneB();});
  swap.unmount();
 });
});
