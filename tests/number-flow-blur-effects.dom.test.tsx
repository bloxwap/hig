// @vitest-environment jsdom
// NumberFlow's motion blur parses each turn's text-shadow keyframes once and copies the parsed effect onto every strip that
// makes that turn, and plays a blur only until its smear has gone. jsdom has neither KeyframeEffect nor Animation, so they are
// stood in for here with the parts of the Web Animations API the engine uses.
import React from 'react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {act,cleanup,render} from '@testing-library/react';
import {NumberFlow} from '../packages/hig/react/src/animated-number';
import {numberFlowBlurFrames,numberFlowWebMotion} from '../packages/hig/react/src/animated-number-flow';
import {resolveNumberFlowTimings} from '@bloxwap/hig/contracts/number-flow';

interface Effect {target:Element|null;keyframes:PropertyIndexedKeyframes;timing:{duration:number;easing:string};source?:Effect}
const parsed:Effect[]=[],copies:Effect[]=[],played:FakeAnimation[]=[],animated:{target:HTMLElement;keyframes:PropertyIndexedKeyframes;options:KeyframeAnimationOptions}[]=[];
class FakeEffect {
 target:Element|null=null;keyframes!:PropertyIndexedKeyframes;timing!:{duration:number;easing:string};source?:Effect;
 constructor(target:Element|null|FakeEffect,keyframes?:PropertyIndexedKeyframes,timing?:{duration:number;easing:string}){
  // The copy constructor: the source's keyframes and timing, parsed already.
  if(target instanceof FakeEffect){this.keyframes=target.keyframes;this.timing=target.timing;this.source=target;copies.push(this);return;}
  this.target=target;this.keyframes=keyframes!;this.timing=timing!;parsed.push(this);
 }
}
// The engine adds a roll to a transform it already holds only where effects can be composited.
(FakeEffect.prototype as unknown as {composite:string}).composite='replace';
class FakeAnimation {
 startTime:number|null=null;currentTime:number|null=null;onfinish:(()=>void)|null=null;
 play=vi.fn();cancel=vi.fn();
 constructor(public effect:FakeEffect,public timeline:unknown){played.push(this);}
}
const getComputedStyle=window.getComputedStyle.bind(window);
beforeEach(()=>{
 parsed.length=copies.length=played.length=animated.length=0;
 vi.stubGlobal('KeyframeEffect',FakeEffect);vi.stubGlobal('Animation',FakeAnimation);
 // The blur is measured against the figure's type size, which jsdom does not lay out.
 vi.spyOn(window,'getComputedStyle').mockImplementation((element:Element,pseudo?:string|null)=>{
  const style=getComputedStyle(element,pseudo);
  return new Proxy(style,{get:(target,key)=>key==='fontSize'?'24px':typeof Reflect.get(target,key,target)==='function'?(Reflect.get(target,key,target) as (...args:unknown[])=>unknown).bind(target):Reflect.get(target,key,target)});
 });
 HTMLElement.prototype.animate=function(this:HTMLElement,keyframes:Keyframe[]|PropertyIndexedKeyframes|null,options?:number|KeyframeAnimationOptions){
  animated.push({target:this,keyframes:keyframes as PropertyIndexedKeyframes,options:options as KeyframeAnimationOptions});
  return new FakeAnimation(new FakeEffect(null,{},{duration:0,easing:'linear'}),null) as unknown as Animation;
 };
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();delete (HTMLElement.prototype as Partial<HTMLElement>).animate;});

const blurs=()=>played.filter(animation=>animation.effect.source&&'textShadow' in animation.effect.keyframes);

it('parses a turn\'s blur once and copies it onto every strip that makes the same turn',()=>{
 const view=render(<><NumberFlow value={1}/><NumberFlow value={1}/></>);
 view.rerender(<><NumberFlow value={7}/><NumberFlow value={7}/></>);
 // Both figures turned 1 to 7 at the same size: one parse, two copies, each on its own strip and playing.
 const sources=parsed.filter(effect=>'textShadow' in effect.keyframes);
 expect(sources).toHaveLength(1);
 expect(blurs()).toHaveLength(2);
 expect(new Set(blurs().map(animation=>animation.effect.target)).size).toBe(2);
 for(const animation of blurs()){expect(animation.effect.target).toBeInstanceOf(HTMLElement);expect(animation.play).toHaveBeenCalled();expect(animation.timeline).toBe(document.timeline);}
 // Nothing went through animate for the blur.
 expect(animated.some(call=>'textShadow' in call.keyframes)).toBe(false);
 // A finished blur lets its strip go.
 act(()=>{for(const animation of blurs())animation.onfinish?.();});
});

it('plays a blur only until its smear has gone, over the same share of the turn',()=>{
 const motion=numberFlowWebMotion(resolveNumberFlowTimings({}));
 // A turn of seven, which no other test makes, so its effect is parsed here (parsed effects are kept for the session).
 const frames=numberFlowBlurFrames(7,24*1.3,motion.spin)!;
 // The same turn at the same size is the same frames, not a new copy of them.
 expect(numberFlowBlurFrames(7,24*1.3,motion.spin)).toBe(frames);
 const view=render(<NumberFlow value={2}/>);
 view.rerender(<NumberFlow value={9}/>);
 const [source]=parsed.filter(effect=>'textShadow' in effect.keyframes);
 const kept=source.keyframes.textShadow as string[];
 // The last frame played is the first that shows nothing; the ones after it, which show nothing too, are not played.
 expect(kept.length).toBeLessThan(frames.length);
 expect(kept.at(-1)).toBe(frames[kept.length-1]);
 expect(kept.at(-1)).not.toMatch(/currentColor (?!0\.0%)[\d.]+%/);
 expect(kept.at(-2)).toMatch(/currentColor (?!0\.0%)[\d.]+%/);
 expect(source.timing.duration).toBeCloseTo(motion.spin.duration*(kept.length-1)/(frames.length-1),6);
 expect(source.timing.easing).toBe('linear');
});

it('falls back to animate, with the same shortened blur, for a figure in another document',()=>{
 const other=document.implementation.createHTMLDocument('frame'),host=other.createElement('div');other.body.appendChild(host);
 const view=render(<NumberFlow value={1}/>,{container:host});
 view.rerender(<NumberFlow value={7}/>);
 expect(blurs()).toHaveLength(0);
 const call=animated.find(entry=>'textShadow' in entry.keyframes)!;
 expect(call.target.ownerDocument).toBe(other);
 const motion=numberFlowWebMotion(resolveNumberFlowTimings({})),frames=numberFlowBlurFrames(6,24*1.3,motion.spin)!;
 expect((call.keyframes.textShadow as string[]).length).toBeLessThan(frames.length);
 expect(call.options.duration).toBeLessThan(motion.spin.duration);
});

it('keeps the frames of the last 128 turns of a curve, and works out an older one again',()=>{
 const motion=numberFlowWebMotion(resolveNumberFlowTimings({}));
 const first=numberFlowBlurFrames(3,40,motion.spin)!;
 expect(numberFlowBlurFrames(3,40,motion.spin)).toBe(first);
 for(let size=41;size<41+128;size++)numberFlowBlurFrames(3,size,motion.spin);
 const again=numberFlowBlurFrames(3,40,motion.spin)!;
 expect(again).not.toBe(first);
 expect(again).toEqual(first);
});

it('reuses running spin and blur animations in place on rapid interrupts when KeyframeEffect.setKeyframes is available',()=>{
 const setKeyframes=vi.fn();
 class LiveEffect extends FakeEffect {
  setKeyframes(kf:PropertyIndexedKeyframes){this.keyframes=kf;setKeyframes(kf);}
 }
 class LiveAnimation {
  private _start:number|null=null;
  currentTime:number|null=null;onfinish:(()=>void)|null=null;playState='running';
  play=vi.fn();cancel=vi.fn();
  constructor(public effect:FakeEffect,public timeline:unknown){played.push(this as unknown as FakeAnimation);}
  get startTime(){return this._start;}
  set startTime(v:number|null){this._start=v;}
 }
 vi.stubGlobal('KeyframeEffect',LiveEffect);
 vi.stubGlobal('Animation',LiveAnimation);
 const view=render(<NumberFlow value={1}/>);
 // First turn: 1 -> 5 (delta +4) creates 1 spin Animation + 1 blur Animation.
 view.rerender(<NumberFlow value={5}/>);
 const liveSpins=()=>played.filter(a=>!('textShadow' in a.effect.keyframes));
 const liveBlurs=()=>played.filter(a=>'textShadow' in a.effect.keyframes);
 expect(liveSpins()).toHaveLength(1);
 expect(liveBlurs()).toHaveLength(1);
 const spinAnim=liveSpins()[0]!,blurAnim=liveBlurs()[0]!;
 spinAnim.currentTime=150;blurAnim.currentTime=100;
 // Interrupt with the SAME delta (+4: 5 -> 9): reuses spin via setKeyframes and restarts blur via currentTime=0 with zero new Animations!
 view.rerender(<NumberFlow value={9}/>);
 expect(liveSpins()).toHaveLength(1);
 expect(liveBlurs()).toHaveLength(1);
 expect(setKeyframes).toHaveBeenCalledTimes(1);
 expect(spinAnim.currentTime).toBe(0);
 expect(blurAnim.currentTime).toBe(0);
 // Interrupt with a DIFFERENT delta (-6: 9 -> 3): reuses spin via setKeyframes and swaps blur.effect in place!
 spinAnim.currentTime=120;blurAnim.currentTime=80;
 const prevBlurEffect=blurAnim.effect;
 view.rerender(<NumberFlow value={3}/>);
 expect(liveSpins()).toHaveLength(1);
 expect(liveBlurs()).toHaveLength(1);
 expect(blurAnim.effect).not.toBe(prevBlurEffect);
 expect(blurAnim.currentTime).toBe(0);
 // Interrupt with a slow linear turn (travel < threshold -> blurF=null, new timing -> template KeyframeEffect): cancels active blur cleanly.
 spinAnim.currentTime=50;
 view.rerender(<NumberFlow value={4} spinTiming={{duration:500,easing:'linear'}}/>);
 expect(blurAnim.cancel).toHaveBeenCalled();
});
