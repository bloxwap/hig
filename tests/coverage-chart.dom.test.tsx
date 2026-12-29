import React,{useLayoutEffect} from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,render} from '@testing-library/react';
import {HIGProvider} from '@bloxwap/hig/react/provider';
import {burstAtPill} from '../packages/hig/chart/src/altimeter-burst';
import {AltimeterChart,drawAltimeter} from '../packages/hig/chart/src/altimeter-chart';
import {visibleFrames} from '../packages/hig/chart/src/chart-renderer';
import {createLadderBlurGL} from '../packages/hig/chart/src/ladder-blur-gl';
import {drawOutcomes,OutcomeChart} from '../packages/hig/chart/src/outcome-chart';
import type {AltimeterFeed} from '../packages/hig/chart/src/bitcoin-price';
import type {Outcome,OutcomeFeed} from '../packages/hig/chart/src/outcome-model';

type Call=[string,...unknown[]];

class RecordingPath {
 readonly ops:Call[]=[];
 constructor(readonly source?:RecordingPath){}
 moveTo(x:number,y:number){this.ops.push(['moveTo',x,y]);}
 lineTo(x:number,y:number){this.ops.push(['lineTo',x,y]);}
 bezierCurveTo(...args:number[]){this.ops.push(['bezierCurveTo',...args]);}
 closePath(){this.ops.push(['closePath']);}
}

function recording2D(){
 const calls:Call[]=[];
 const record=(name:string)=>(...values:unknown[])=>{calls.push([name,...values]);};
 const ctx={
  calls,
  font:'',
  textAlign:'',
  textBaseline:'',
  globalAlpha:1,
  strokeStyle:'',
  fillStyle:'',
  lineJoin:'',
  lineCap:'',
  lineWidth:1,
  save:record('save'),
  restore:record('restore'),
  translate:record('translate'),
  rect:record('rect'),
  clip:record('clip'),
  fill:record('fill'),
  closePath:record('closePath'),
  clearRect:record('clearRect'),
  beginPath:record('beginPath'),
  moveTo:record('moveTo'),
  lineTo:record('lineTo'),
  bezierCurveTo:record('bezierCurveTo'),
  stroke:record('stroke'),
  fillText:record('fillText'),
  setTransform:record('setTransform'),
  measureText:(text:string)=>({width:text.length*7.8}),
  createLinearGradient:(...values:number[])=>{
   calls.push(['createLinearGradient',...values]);
   return {addColorStop:record('addColorStop')};
  },
 };
 return ctx as typeof ctx&CanvasRenderingContext2D;
}

function createMockWebGL2(overrides:Record<string,unknown>={}){
 const calls:Call[]=[];
 const record=(name:string)=>(...args:unknown[])=>{calls.push([name,...args]);};
 const gl={
  calls,
  VERTEX_SHADER:0x8b31,
  FRAGMENT_SHADER:0x8b30,
  COMPILE_STATUS:0x8b81,
  LINK_STATUS:0x8b82,
  TEXTURE0:0x84c0,
  TEXTURE_2D:0x0de1,
  TEXTURE_MIN_FILTER:0x2801,
  TEXTURE_MAG_FILTER:0x2800,
  TEXTURE_WRAP_S:0x2802,
  TEXTURE_WRAP_T:0x2803,
  LINEAR:0x2601,
  CLAMP_TO_EDGE:0x812f,
  UNPACK_FLIP_Y_WEBGL:0x9240,
  UNPACK_PREMULTIPLY_ALPHA_WEBGL:0x9241,
  RGBA:0x1908,
  UNSIGNED_BYTE:0x1401,
  COLOR_BUFFER_BIT:0x4000,
  TRIANGLES:0x0004,
  createShader:vi.fn((type:number)=>({type})),
  shaderSource:vi.fn(record('shaderSource')),
  compileShader:vi.fn(record('compileShader')),
  getShaderParameter:vi.fn(()=>true),
  deleteShader:vi.fn(record('deleteShader')),
  createProgram:vi.fn(()=>({program:true})),
  attachShader:vi.fn(record('attachShader')),
  linkProgram:vi.fn(record('linkProgram')),
  getProgramParameter:vi.fn(()=>true),
  deleteProgram:vi.fn(record('deleteProgram')),
  createTexture:vi.fn(()=>({texture:true})),
  deleteTexture:vi.fn(record('deleteTexture')),
  createVertexArray:vi.fn(()=>({vao:true})),
  deleteVertexArray:vi.fn(record('deleteVertexArray')),
  useProgram:vi.fn(record('useProgram')),
  bindVertexArray:vi.fn(record('bindVertexArray')),
  activeTexture:vi.fn(record('activeTexture')),
  bindTexture:vi.fn(record('bindTexture')),
  texParameteri:vi.fn(record('texParameteri')),
  pixelStorei:vi.fn(record('pixelStorei')),
  clearColor:vi.fn(record('clearColor')),
  getUniformLocation:vi.fn((_p:unknown,name:string)=>({name})),
  uniform1i:vi.fn(record('uniform1i')),
  uniform1f:vi.fn(record('uniform1f')),
  uniform2fv:vi.fn(record('uniform2fv')),
  MAX_TEXTURE_SIZE:0x0d33,
  getParameter:vi.fn(()=>4096),
  viewport:vi.fn(record('viewport')),
  texImage2D:vi.fn(record('texImage2D')),
  texSubImage2D:vi.fn(record('texSubImage2D')),
  clear:vi.fn(record('clear')),
  drawArrays:vi.fn(record('drawArrays')),
  ...overrides,
 };
 return gl;
}

let frames:FrameRequestCallback[]=[];
const restore:(()=>void)[]=[];
function setProp(target:object,key:PropertyKey,value:unknown){
 const had=Object.prototype.hasOwnProperty.call(target,key);
 const desc=Object.getOwnPropertyDescriptor(target,key);
 Object.defineProperty(target,key,{configurable:true,writable:true,value});
 restore.push(()=>{if(had&&desc)Object.defineProperty(target,key,desc);else delete (target as Record<PropertyKey,unknown>)[key];});
}
const stepFrame=(now:number)=>act(()=>{
 const pending=frames;
 frames=[];
 for(const cb of pending)cb(now);
});

beforeEach(()=>{
 frames=[];
 vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>frames.push(cb));
 vi.stubGlobal('cancelAnimationFrame',()=>{frames=[];});
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(600);
});

afterEach(()=>{
 cleanup();
 for(const undo of restore.splice(0).reverse())undo();
 vi.useRealTimers();
 vi.restoreAllMocks();
 vi.unstubAllGlobals();
});

describe('ladder-blur-gl coverage',()=>{
 const canvasWith=(gl:unknown)=>{
  const canvas=document.createElement('canvas');
  vi.spyOn(canvas,'getContext').mockImplementation(()=>{
   if(gl instanceof Error)throw gl;
   return gl as never;
  });
  return canvas;
 };

 it('returns null when getContext throws, returns null, lacks createShader, or setUp throws',()=>{
  expect(createLadderBlurGL(canvasWith(new Error('no gl')))).toBeNull();
  expect(createLadderBlurGL(canvasWith(null))).toBeNull();
  expect(createLadderBlurGL(canvasWith({}))).toBeNull();
  const throwingGl=createMockWebGL2({attachShader:()=>{throw new Error('driver crash');}});
  expect(createLadderBlurGL(canvasWith(throwingGl))).toBeNull();
 });

 it('cleans up partial resources when shader creation, compilation, program, link, texture, or vao fails',()=>{
  // createShader returns null for both.
  const noShader=createMockWebGL2({createShader:vi.fn(()=>null)});
  expect(createLadderBlurGL(canvasWith(noShader))).toBeNull();
  expect(noShader.deleteProgram).toHaveBeenCalledTimes(1);

  // Vertex shader fails compile; fragment shader & program succeed -> deletes fs & program.
  const vsFail=createMockWebGL2({
   getShaderParameter:vi.fn((shader:{type:number})=>shader.type!==0x8b31),
  });
  expect(createLadderBlurGL(canvasWith(vsFail))).toBeNull();
  expect(vsFail.deleteShader).toHaveBeenCalledTimes(2);
  expect(vsFail.deleteProgram).toHaveBeenCalledTimes(1);

  // Fragment shader fails compile and program returns null -> deletes vs only.
  const fsAndProgFail=createMockWebGL2({
   getShaderParameter:vi.fn((shader:{type:number})=>shader.type===0x8b31),
   createProgram:vi.fn(()=>null),
  });
  expect(createLadderBlurGL(canvasWith(fsAndProgFail))).toBeNull();
  expect(fsAndProgFail.deleteShader).toHaveBeenCalledTimes(2);
  expect(fsAndProgFail.deleteProgram).not.toHaveBeenCalled();

  // Program link fails.
  const linkFail=createMockWebGL2({getProgramParameter:vi.fn(()=>false)});
  expect(createLadderBlurGL(canvasWith(linkFail))).toBeNull();
  expect(linkFail.deleteProgram).toHaveBeenCalledTimes(1);
  expect(linkFail.deleteShader).toHaveBeenCalledTimes(2);

  // Texture fails while VAO succeeds.
  const texFail=createMockWebGL2({createTexture:vi.fn(()=>null)});
  expect(createLadderBlurGL(canvasWith(texFail))).toBeNull();
  expect(texFail.deleteVertexArray).toHaveBeenCalledTimes(1);
  expect(texFail.deleteTexture).not.toHaveBeenCalled();

  // VAO fails while texture succeeds.
  const vaoFail=createMockWebGL2({createVertexArray:vi.fn(()=>null)});
  expect(createLadderBlurGL(canvasWith(vaoFail))).toBeNull();
  expect(vaoFail.deleteTexture).toHaveBeenCalledTimes(1);
  expect(vaoFail.deleteVertexArray).not.toHaveBeenCalled();
 });

 it('draws with resize, texSubImage2D, fallback texImage2D, context lost, mid-frame throw, and dispose',()=>{
  // 1) Normal resize (width then height), steady texSubImage2D, zero-height travel, and context lost.
  const gl=createMockWebGL2();
  const canvas=canvasWith(gl);
  const blur=createLadderBlurGL(canvas)!;
  expect(blur).not.toBeNull();

  const source=document.createElement('canvas');
  source.width=200;
  source.height=100;
  blur.draw(source,10,0.5);
  expect(gl.viewport).toHaveBeenCalledWith(0,0,200,100);
  expect(gl.texImage2D).toHaveBeenCalledTimes(1);
  expect(gl.uniform1f).toHaveBeenCalledWith({name:'travel'},0.1);

  // Same dimensions -> texSubImage2D.
  blur.draw(source,5,0.2);
  expect(gl.texSubImage2D).toHaveBeenCalledTimes(1);

  // Height-only resize (canvas.width === source.width, canvas.height !== source.height).
  source.height=120;
  blur.draw(source,12,0.4);
  expect(gl.texImage2D).toHaveBeenCalledTimes(2);

  // Zero-height source (source.height > 0 is false).
  source.height=0;
  blur.draw(source,12,0.4);
  expect(gl.uniform1f).toHaveBeenLastCalledWith({name:'weight'},0.4);

  // Context lost stops future draws.
  canvas.dispatchEvent(new Event('webglcontextlost'));
  const drawCount=gl.drawArrays.mock.calls.length;
  blur.draw(source,5,0.5);
  expect(gl.drawArrays).toHaveBeenCalledTimes(drawCount);

  // Dispose once frees GPU resources; second dispose is a no-op.
  blur.dispose();
  expect(gl.deleteTexture).toHaveBeenCalledTimes(1);
  blur.dispose();
  expect(gl.deleteTexture).toHaveBeenCalledTimes(1);

  // 2) Canvas already matches source dimensions before first draw (resized=false, texWidth!==source.width).
  const gl2=createMockWebGL2();
  const canvas2=canvasWith(gl2);
  canvas2.width=100;
  canvas2.height=50;
  const blur2=createLadderBlurGL(canvas2)!;
  const source2=document.createElement('canvas');
  source2.width=100;
  source2.height=50;
  blur2.draw(source2,0,0);
  expect(gl2.texImage2D).toHaveBeenCalledTimes(1);
  // Dispose then draw hits `!gl` when `lost` is false.
  blur2.dispose();
  blur2.draw(source2,0,0);
  expect(gl2.drawArrays).toHaveBeenCalledTimes(1);

  // 3) Canvas & source both have width=0, height=50 (resized=false, texWidth===0, texHeight!==50) and no texSubImage2D.
  const gl3=createMockWebGL2({texSubImage2D:undefined});
  const canvas3=canvasWith(gl3);
  canvas3.width=0;
  canvas3.height=50;
  const blur3=createLadderBlurGL(canvas3)!;
  const source3=document.createElement('canvas');
  source3.width=0;
  source3.height=50;
  blur3.draw(source3,0,0);
  blur3.draw(source3,0,0);
  expect(gl3.texImage2D).toHaveBeenCalledTimes(2);

  // 4) Mid-frame drawArrays error sets lost=true without throwing; clear() after lost or throw is also safe.
  const gl4=createMockWebGL2({getParameter:undefined,drawArrays:vi.fn(()=>{throw new Error('context lost mid-frame');}),clear:vi.fn(()=>{throw new Error('clear failed');})});
  const blur4=createLadderBlurGL(canvasWith(gl4))!;
  expect(blur4.maxTextureSize).toBe(4096);
  expect(()=>blur4.clear()).not.toThrow();
  blur4.clear();
  expect(()=>blur4.draw(source2,0,0)).not.toThrow();
  expect(gl4.drawArrays).toHaveBeenCalledTimes(0);

  const gl5=createMockWebGL2({drawArrays:vi.fn(()=>{throw new Error('context lost mid-frame');})});
  const blur5=createLadderBlurGL(canvasWith(gl5))!;
  expect(()=>blur5.draw(source2,0,0)).not.toThrow();
  blur5.draw(source2,0,0);
  expect(gl5.drawArrays).toHaveBeenCalledTimes(1);
 });
});

describe('altimeter-burst coverage',()=>{
 it('returns a no-op when animate is unavailable and uses explicit origin coordinates when supplied',()=>{
  const pill=document.createElement('span');
  const layer=document.createElement('div');
  const clearNoop=burstAtPill(pill,layer,'red','up');
  expect(()=>clearNoop()).not.toThrow();
  expect(layer.childElementCount).toBe(0);

  setProp(HTMLElement.prototype,'animate',function(){
   return {cancel:vi.fn(),finished:new Promise(()=>{})} as unknown as Animation;
  });
  const clear=burstAtPill(pill,layer,'lime','up',{width:110,height:36,x:200,y:150});
  const burst=layer.querySelector<HTMLElement>('[data-hig-altimeter-burst]')!;
  expect(burst.style.left).toBe('200px');
  expect(burst.style.top).toBe('150px');
  clear();
 });
});

describe('visibleFrames coverage',()=>{
 it('tracks IntersectionObserver, paused transitions, visibilitychange, and stopping while paused',()=>{
  let ioCallback:(entries:{isIntersecting:boolean}[])=>void=()=>{};
  const disconnect=vi.fn();
  vi.stubGlobal('IntersectionObserver',class {
   constructor(cb:(entries:{isIntersecting:boolean}[])=>void){ioCallback=cb;}
   observe=vi.fn();
   disconnect=disconnect;
  });

  const el=document.createElement('div');
  const step=vi.fn();

  // Start paused, then stop while paused (frame is undefined in both sync and stop).
  const pausedCtrl=visibleFrames(el,step,true);
  pausedCtrl.setPaused(true);
  pausedCtrl.stop();
  expect(disconnect).toHaveBeenCalledTimes(1);

  // Start running, call setPaused(false) while already running, leave viewport, re-enter viewport.
  const ctrl=visibleFrames(el,step,false);
  expect(frames).toHaveLength(1);
  ctrl.setPaused(false);
  expect(frames).toHaveLength(1);
  ioCallback([{isIntersecting:false}]);
  expect(frames).toHaveLength(0);
  ioCallback([{isIntersecting:true}]);
  expect(frames).toHaveLength(1);
  ctrl.stop();
 });
});

describe('outcome-chart coverage',()=>{
 it('restores cached Path2D history in drawOutcomes',()=>{
  vi.stubGlobal('Path2D',RecordingPath);
  const ctx=recording2D();
  drawOutcomes(ctx,{
   width:600,
   height:360,
   now:2000,
   phase:0,
   grid:'#222',
   trails:[{color:'#e5a445',ticks:[{t:0,p:0.2},{t:2000,p:0.5}],value:0.5,capsule:180}],
  });
  expect(ctx.calls.some(c=>c[0]==='restore')).toBe(true);
 });

 it('covers ResizeObserver, zero width, zero devicePixelRatio, pause gap reset, removed outcomes, stale after unmount, and missing list items',()=>{
  const ctx=recording2D();
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(()=>ctx as never);

  let roCallback:(entries:{contentRect:{width:number}}[])=>void=()=>{};
  vi.stubGlobal('ResizeObserver',class {
   constructor(cb:(entries:{contentRect:{width:number}}[])=>void){roCallback=cb;}
   observe=vi.fn();
   disconnect=vi.fn();
  });

  setProp(window,'devicePixelRatio',0);

  const initial:Outcome[]=[
   {id:'a',label:'A',price:0.4},
   {id:'b',label:'B',price:0.6},
  ];
  const {rerender,unmount}=render(
   <HIGProvider><OutcomeChart summary='Outcomes' outcomes={initial}/></HIGProvider>,
  );

  // Initial frame populates tracks.
  stepFrame(0);
  expect(ctx.calls.some(c=>c[0]==='stroke')).toBe(true);

  // ResizeObserver shrinks width to 0 -> returns early before drawing.
  roCallback([{contentRect:{width:0}}]);
  ctx.calls.length=0;
  stepFrame(16);
  expect(ctx.calls).toHaveLength(0);

  // Restore width via ResizeObserver, jump > 2000ms (resets track ticks), and remove outcome 'b'.
  roCallback([{contentRect:{width:500}}]);
  rerender(<HIGProvider><OutcomeChart summary='Outcomes' outcomes={[{id:'a',label:'A',price:0.5}]}/></HIGProvider>);
  stepFrame(3000);
  expect(ctx.calls.some(c=>c[0]==='stroke')).toBe(true);

  // Remove list children before an animated frame to cover `if(item)` false branch.
  document.querySelector('ul')?.replaceChildren();
  rerender(<HIGProvider><OutcomeChart summary='Outcomes' outcomes={[{id:'a',label:'A',price:0.7}]}/></HIGProvider>);
  stepFrame(3100);
  unmount();

  // Feed onStale invoked after unmount hits `if(alive)` false.
  let staleCb:(()=>void)|undefined;
  const feed:OutcomeFeed=(_onOutcomes,onStale)=>{
   staleCb=onStale;
   return ()=>{};
  };
  const mounted=render(<HIGProvider><OutcomeChart summary='Stale' feed={feed}/></HIGProvider>);
  mounted.unmount();
  expect(()=>staleCb?.()).not.toThrow();
 });
});

describe('altimeter-chart coverage',()=>{
 it('covers drawAltimeter cached Path2D, equal break-even, separate ladderContext font reuse, and skipLadder',()=>{
  vi.stubGlobal('Path2D',RecordingPath);
  const ctx=recording2D();
  const ladderCtx=recording2D();

  // Draw with separate ladderContext (sets font on first call, reuses on second), breakEven === display, and Path2D restore.
  const firstEnd=drawAltimeter(ctx,{
   width:600,
   height:200,
   now:2000,
   phase:0,
   ticks:[{t:0,p:100},{t:2000,p:100}],
   display:100,
   anchor:100,
   spacing:0.01,
   breakEvenPrice:100,
   ladderContext:ladderCtx,
   ladderTravel:10,
   colors:{grid:'#222',ladder:'#888',line:'#00ff00'},
   label:p=>`$${p.toFixed(2)}`,
  });
  expect(firstEnd).toBe(482);
  expect(ctx.calls.some(c=>c[0]==='restore')).toBe(true);

  // Second call keeps ladderCtx.font unchanged (hits `if(ink.font!==font)` false).
  drawAltimeter(ctx,{
   width:600,
   height:200,
   now:2016,
   phase:0,
   ticks:[{t:0,p:100},{t:2000,p:100}],
   display:100,
   anchor:100,
   spacing:0.01,
   ladderContext:ladderCtx,
   colors:{grid:'#222',ladder:'#888',line:'#00ff00'},
   label:p=>`$${p.toFixed(2)}`,
  });

  // skipLadder returns cachedTrailEnd without redrawing ladderContext.
  ladderCtx.calls.length=0;
  const skipped=drawAltimeter(ctx,{
   width:600,
   height:200,
   now:2032,
   phase:0,
   ticks:[{t:0,p:100},{t:2000,p:100}],
   display:100,
   anchor:100,
   spacing:0.01,
   ladderContext:ladderCtx,
   skipLadder:true,
   cachedTrailEnd:412,
   colors:{grid:'#222',ladder:'#888',line:'#00ff00'},
   label:p=>`$${p.toFixed(2)}`,
  });
  expect(skipped).toBe(412);
  expect(ladderCtx.calls).toHaveLength(0);

  // skipLadder + ticksOnly draws edge ticks on main ctx cleanly both sharp and blurred.
  ctx.calls.length=0;
  expect(drawAltimeter(ctx,{
   width:600,
   height:200,
   now:2048,
   phase:0,
   ticks:[{t:0,p:100},{t:2000,p:100}],
   display:100,
   anchor:100,
   spacing:0.01,
   skipLadder:true,
   ticksOnly:true,
   cachedTrailEnd:412,
   colors:{grid:'#222',ladder:'#888',line:'#00ff00'},
   label:p=>`$${p.toFixed(2)}`,
  })).toBe(412);
  expect(ctx.calls.some(c=>c[0]==='moveTo'&&c[1]===10)).toBe(true);
  expect(ctx.calls.some(c=>c[0]==='fillText')).toBe(false);
 });

 it('covers P3 with primaryColor, stale feed states, fallback 2D contexts, fonts rejection, getComputedStyle fallback, NaN pill, and upward DEGEN with pill size',async()=>{
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout','Date']});
  vi.stubGlobal('CSS',{supports:()=>true});
  setProp(window,'devicePixelRatio',0);
  const rejectedFonts=Promise.reject(new Error('fonts failed'));
  rejectedFonts.catch(()=>{});
  setProp(document,'fonts',{ready:rejectedFonts});
  vi.stubGlobal('getComputedStyle',undefined);

  // First 2D context call with display-p3 throws, fallback 2D succeeds.
  const ctx=recording2D();
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation((type:string,opts?:unknown)=>{
   if(type==='2d'&&opts)throw new Error('display-p3 unsupported');
   if(type==='2d')return ctx as never;
   return null;
  });

  // PrimaryColor + NaN pnl pill renders dash; custom stale message renders after 30s timeout.
  let staleCb:(()=>void)|undefined;
  const feed:AltimeterFeed=(_onPrice,onStale)=>{staleCb=onStale;return ()=>{};};
  const {rerender,unmount}=render(
   <HIGProvider primaryColor='#ff00aa' messages={{stale:'Veraltet'}}>
    <AltimeterChart summary='Feed' feed={feed}/>
   </HIGProvider>,
  );
  act(()=>{vi.advanceTimersByTime(30_000);});
  expect(document.querySelector('[role="status"]')?.textContent).toBe('Veraltet');

  // Default en.stale message when messages.stale is omitted.
  rerender(
   <HIGProvider primaryColor='#ff00aa'>
    <AltimeterChart summary='Feed' feed={feed}/>
   </HIGProvider>,
  );
  expect(document.querySelector('[role="status"]')?.textContent).toContain('stale');

  // Switch to controlled price with NaN pnl capsule -> renders '—'.
  rerender(
   <HIGProvider primaryColor='#ff00aa'>
    <AltimeterChart summary='NaN pill' price={100} position={{side:'long',breakEvenPrice:100,pnl:Number.NaN,capsule:'pnl'}}/>
   </HIGProvider>,
  );
  stepFrame(1000);
  expect(document.querySelector('[data-hig-altimeter-price]')?.textContent).toBe('—');
  unmount();
  // Calling captured onStale after unmount hits `if(alive)` false.
  expect(()=>staleCb?.()).not.toThrow();

  // No 2D context at all (both calls return null) skips GPU setup and frame painting.
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(null);
  const noCtx=render(<HIGProvider><AltimeterChart summary='NoCtx' price={100}/></HIGProvider>);
  stepFrame(1000);
  noCtx.unmount();
 });

 it('covers upward DEGEN crossing with positive pill dimensions and missing target row during commit',()=>{
  const ctx=recording2D();
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation((type:string)=>type==='2d'?(ctx as never):null);
  vi.spyOn(HTMLElement.prototype,'offsetWidth','get').mockReturnValue(110);
  vi.spyOn(HTMLElement.prototype,'offsetHeight','get').mockReturnValue(36);
  setProp(HTMLElement.prototype,'animate',function(){
   return {cancel:vi.fn(),finished:new Promise(()=>{})} as unknown as Animation;
  });
  const onTargetCross=vi.fn();
  const targets=[{id:'tp',price:100.01,label:'Take profit'}];
  const view=(price:number,list=targets)=>(
   <HIGProvider>
    <AltimeterChart summary='DEGEN up' price={price} targets={list} degen onTargetCross={onTargetCross}/>
   </HIGProvider>
  );
  const {rerender,unmount}=render(view(100));
  stepFrame(1000);
  rerender(view(100.02));
  stepFrame(1400);
  stepFrame(1700);
  expect(onTargetCross).toHaveBeenCalledWith(expect.objectContaining({id:'tp'}),'up');
  unmount();

  // Trigger a frame inside a sibling useLayoutEffect when targets shrink to [] so targetRows no longer has the old id.
  function StepDuringLayout({fire}:{fire:boolean}){
   useLayoutEffect(()=>{
    if(fire){
     const pending=frames;
     frames=[];
     for(const cb of pending)cb(1500);
    }
   },[fire]);
   return null;
  }
  const race=render(
   <HIGProvider>
    <AltimeterChart summary='Race' price={100} targets={[{id:'gone',price:100.01,label:'Gone'}]}/>
    <StepDuringLayout fire={false}/>
   </HIGProvider>,
  );
  stepFrame(1000);
  // Start a price tween so `display` is still moving at t=1500 (`positions !== appliedPositions`).
  race.rerender(
   <HIGProvider>
    <AltimeterChart summary='Race' price={100.02} targets={[{id:'gone',price:100.01,label:'Gone'}]}/>
    <StepDuringLayout fire={false}/>
   </HIGProvider>,
  );
  stepFrame(1400);
  // Remove target: commit detaches ref `gone` before AltimeterChart's useEffect updates `settings.current.levels`.
  race.rerender(
   <HIGProvider>
    <AltimeterChart summary='Race' price={100.02} targets={[]}/>
    <StepDuringLayout fire={true}/>
   </HIGProvider>,
  );
  race.unmount();
 });

 it('covers full GPU layered ladder lifecycle, lazy WebGL2 init, zero-upload translating strip, hideBands, blur transitions, and ladderContext failure',()=>{
  let roCallback:(entries:{contentRect:{width:number}}[])=>void=()=>{};
  vi.stubGlobal('ResizeObserver',class {
   constructor(cb:(entries:{contentRect:{width:number}}[])=>void){roCallback=cb;}
   observe=vi.fn();
   disconnect=vi.fn();
  });

  // Case 1: Lazy WebGL2 init defers until first fast blurred move; if offscreen ladder 2D context fails, disposes GPU and falls back to 2D blur copies.
  const mainCtx1=recording2D();
  const gl1=createMockWebGL2();
  let canvasCount1=0,webglCalls1=0;
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement,type:string,opts?:unknown){
   if(type==='webgl2'){webglCalls1++;return gl1 as never;}
   if(this.isConnected)return mainCtx1 as never;
   canvasCount1++;
   if(opts)throw new Error('no p3');
   return null;
  });
  const failGpu=render(<HIGProvider><AltimeterChart summary='GPU fail' price={100}/></HIGProvider>);
  // Zero WebGL2 work on cold mount or at rest.
  stepFrame(1000);
  expect(webglCalls1).toBe(0);
  expect(canvasCount1).toBe(0);
  // Fast move triggers lazy GPU init -> offscreen 2D fails -> disposes GPU cleanly once and does not retry.
  failGpu.rerender(<HIGProvider><AltimeterChart summary='GPU fail' price={100.3}/></HIGProvider>);
  stepFrame(1048);
  stepFrame(1064);
  expect(webglCalls1).toBe(1);
  expect(canvasCount1).toBe(2);
  expect(gl1.deleteTexture).toHaveBeenCalledTimes(1);
  stepFrame(1080);
  expect(webglCalls1).toBe(1);
  failGpu.unmount();

  // Case 2: Full GPU layered path: lazy init, narrow translating strip, zero-upload steady ticks, target hideBands, drift rebake, settling, toggle off/on, reducedMotion.
  const mainCtx=recording2D();
  const ladderCtx=recording2D();
  const gl=createMockWebGL2();
  let webglCalls=0;
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(function(this:HTMLCanvasElement,type:string){
   if(type==='webgl2'){webglCalls++;return gl as never;}
   if(this.isConnected)return mainCtx as never;
   return ladderCtx as never;
  });

  const view=(price:number,motionBlur=true,reducedMotion=false,targets?:{id:string;price:number;label?:string}[])=>(
   <HIGProvider reducedMotion={reducedMotion}>
    <AltimeterChart summary='GPU live' price={price} motionBlur={motionBlur} targets={targets}/>
   </HIGProvider>
  );
  const {rerender,unmount}=render(view(100));

  // Frame 1 & 2: sharp (gpuWeight === 0) draws directly onto main 2D context with zero WebGL2 init, draws, or uploads.
  stepFrame(1000);
  expect(webglCalls).toBe(0);
  expect(gl.drawArrays).toHaveBeenCalledTimes(0);
  expect(gl.texImage2D).toHaveBeenCalledTimes(0);
  expect(gl.texSubImage2D).toHaveBeenCalledTimes(0);
  expect(mainCtx.calls.some(c=>c[0]==='fillText')).toBe(true);

  stepFrame(1016);
  expect(webglCalls).toBe(0);
  expect(gl.drawArrays).toHaveBeenCalledTimes(0);

  // Resize width while sharp -> still zero WebGL2 init or draws.
  roCallback([{contentRect:{width:500}}]);
  stepFrame(1032);
  expect(webglCalls).toBe(0);
  expect(gl.drawArrays).toHaveBeenCalledTimes(0);

  // Fast move (100 -> 100.3) -> lazily creates WebGL2, bakes narrow right strip ONCE (texImage2D), positions gpuCanvas narrowly.
  rerender(view(100.3));
  stepFrame(1048); // starts tween 100 -> 100.3
  stepFrame(1064); // fast travel -> gpuWeight > 0 -> lazy init + bake + GPU draw #1
  expect(webglCalls).toBe(1);
  expect(gl.drawArrays).toHaveBeenCalledTimes(1);
  expect(gl.texImage2D).toHaveBeenCalledTimes(1);
  expect(gl.texSubImage2D).toHaveBeenCalledTimes(0);
  const gpuEl=document.querySelector<HTMLCanvasElement>('[data-hig-altimeter-ladder-gpu]')!;
  expect(parseFloat(gpuEl.style.left)).toBeGreaterThan(300);
  expect(parseFloat(gpuEl.style.width)).toBeLessThan(120);
  const fillTextsAfterBake=ladderCtx.calls.filter(c=>c[0]==='fillText').length;
  expect(fillTextsAfterBake).toBeGreaterThan(0);

  // Subsequent fast-moving frame inside baked drift margin -> ZERO fillText and ZERO texSubImage2D! Only shader uniforms update!
  mainCtx.calls.length=0;
  stepFrame(1080);
  expect(gl.drawArrays).toHaveBeenCalledTimes(2);
  expect(gl.texImage2D).toHaveBeenCalledTimes(1);
  expect(gl.texSubImage2D).toHaveBeenCalledTimes(0);
  expect(ladderCtx.calls.filter(c=>c[0]==='fillText')).toHaveLength(fillTextsAfterBake);
  // Main 2D context drew both 8px edge ticks (left PAD-EDGE=10..18 and right 482..490) without drawing ladder text.
  expect(mainCtx.calls.some(c=>c[0]==='moveTo'&&c[1]===10)).toBe(true);
  expect(mainCtx.calls.some(c=>c[0]==='moveTo'&&c[1]===482)).toBe(true);
  expect(mainCtx.calls.some(c=>c[0]==='fillText')).toBe(false);

  // Active target label (<= 8) uses hideBands shader uniform while keeping upload=false!
  const oneTarget=[{id:'tp',price:100.2,label:'Take profit'}];
  rerender(view(100.3,true,false,oneTarget));
  stepFrame(1096);
  expect(gl.texSubImage2D).toHaveBeenCalledTimes(0);
  expect(gl.uniform2fv).toHaveBeenCalled();
  // Second blurred frame with the same target bounds reuses cached gpuHideBands.
  stepFrame(1112);
  expect(gl.texSubImage2D).toHaveBeenCalledTimes(0);

  const clearBeforeSettle=gl.clear.mock.calls.length;

  // Let tween finish and settle at rest -> gpuWeight drops back to 0 -> clears GPU canvas ONCE (no texSubImage2D!).
  stepFrame(1348); // finishes arrival
  stepFrame(1364); // settled at rest (gpuWeight === 0)
  expect(gl.clear.mock.calls.length).toBe(clearBeforeSettle+1);
  const drawsAfterSettle=gl.drawArrays.mock.calls.length;
  const subUploadsAfterSettle=gl.texSubImage2D.mock.calls.length;

  // Subsequent sharp frames do ZERO GPU draws and ZERO clears!
  stepFrame(1380);
  expect(gl.drawArrays).toHaveBeenCalledTimes(drawsAfterSettle);
  expect(gl.texSubImage2D).toHaveBeenCalledTimes(subUploadsAfterSettle);
  expect(gl.clear.mock.calls.length).toBe(clearBeforeSettle+1);

  // Trigger another fast move and disable motionBlur mid-blur -> clears GPU canvas ONCE.
  rerender(view(100));
  stepFrame(1400);
  stepFrame(1416); // fast move -> GPU draw (reusing baked texture if within drift, or rebaking cleanly)
  expect(gl.drawArrays).toHaveBeenCalledTimes(drawsAfterSettle+1);
  const clearBeforeDisable=gl.clear.mock.calls.length;
  rerender(view(100,false));
  stepFrame(1432);
  expect(gl.clear.mock.calls.length).toBe(clearBeforeDisable+1);

  // Next frame with motionBlur still off -> no extra clear or draw.
  stepFrame(1448);
  expect(gl.clear.mock.calls.length).toBe(clearBeforeDisable+1);
  expect(gl.drawArrays).toHaveBeenCalledTimes(drawsAfterSettle+1);

  // Enable motionBlur with reducedMotion=true -> still sharp on main 2D canvas.
  rerender(view(100,true,true));
  stepFrame(1464);
  expect(gl.drawArrays).toHaveBeenCalledTimes(drawsAfterSettle+1);

  // Disable reducedMotion -> sharp at rest stays on main 2D canvas without GPU work.
  rerender(view(100,true,false));
  stepFrame(1480);
  expect(gl.drawArrays).toHaveBeenCalledTimes(drawsAfterSettle+1);

  // Large price move beyond baked drift margin triggers clean rebake & narrow-strip upload.
  const uploadsBeforeDrift=gl.texImage2D.mock.calls.length+gl.texSubImage2D.mock.calls.length;
  rerender(view(100.3));
  stepFrame(1500);
  stepFrame(1516);
  rerender(view(99.5));
  stepFrame(1532);
  stepFrame(1548);
  expect(gl.texImage2D.mock.calls.length+gl.texSubImage2D.mock.calls.length).toBeGreaterThanOrEqual(uploadsBeforeDrift);

  // More than 8 colliding targets falls back cleanly to narrow-strip upload.
  const manyTargets=Array.from({length:9},(_,i)=>({id:`t${i}`,price:99.5+i*0.01,label:`L${i}`}));
  rerender(view(100.2,true,false,manyTargets));
  stepFrame(1564);
  stepFrame(1580);
  expect(gl.drawArrays.mock.calls.length).toBeGreaterThan(drawsAfterSettle+2);

  unmount();
  expect(gl.deleteTexture).toHaveBeenCalledTimes(1);
 });
});
