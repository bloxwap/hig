/**
 * Motion blur, shared by every HIG renderer that moves content fast enough to strobe: NumberFlow's rolling digits and the
 * altimeter's price ladder, on web, iOS and Android. A camera's shutter stays open for part of a frame, so what moves is drawn
 * smeared along the path it took while the shutter was open, and sharp where it ends. HIG draws that smear as a few faded
 * copies trailing behind the content, between where it was one shutter ago and where it is now. Content at rest, or moving
 * less than `motionBlurThreshold` pixels in a shutter, is drawn once and sharp, so a figure that settles is crisp and a slow
 * drift never looks soft. Every renderer works out how far its content travels in one shutter and asks `motionBlurCopies` where
 * to draw the copies, so the smear is the same length and weight wherever it is drawn. Reduced motion draws no copies; the
 * renderer checks that, since it already knows.
 */

/** How long the shutter stays open, in milliseconds: three quarters of a 60 Hz frame. */
export const motionBlurShutterMs=12.5;
/** Travel in one shutter, in pixels, below which nothing is smeared. */
export const motionBlurThreshold=1.5;
/** Travel past the threshold, in pixels, over which the smear fades in to full weight, so it never pops on. */
export const motionBlurRamp=6;
/** The longest smear, in pixels: a jump further than this in one shutter is drawn as this long, not as a streak across the chart. */
export const motionBlurMaxLength=28;
/** Opacity of the copy nearest the content at full weight. Each copy further back is fainter. */
export const motionBlurOpacity=.42;
/** One trailing copy: how far from the content it is drawn, in pixels along the motion (always behind it), and how opaque. */
export interface MotionBlurCopy {offset:number;opacity:number}

/** How far content moves in one shutter, in pixels, from how far it moved (`displacement`) in `elapsedMs`. Zero for no time or a stall of more than 100 ms. */
export function motionBlurTravel(displacement:number,elapsedMs:number):number{
 'worklet';
 if(!(elapsedMs>0)||elapsedMs>100||!Number.isFinite(displacement))return 0;
 const travel=displacement/elapsedMs*motionBlurShutterMs;
 return Number.isFinite(travel)?travel:0;
}
/** How strongly a travel of `travel` pixels in one shutter is smeared, from 0 (sharp) to 1 (full weight). */
export function motionBlurWeight(travel:number):number{
 'worklet';
 const over=Math.abs(travel)-motionBlurThreshold;
 return Number.isFinite(over)&&over>0?Math.min(1,over/motionBlurRamp):0;
}
const noCopy:MotionBlurCopy={offset:0,opacity:0};
/**
 * Where to draw the trailing copy number `index` (1 is nearest the content) of `count`, for content that moves `travel`
 * pixels in one shutter (signed along the axis it moves on). Its offset is behind the content, so it has the opposite sign to
 * `travel`; its opacity is zero when the content is too slow to smear.
 */
export function motionBlurCopy(travel:number,index:number,count:number):MotionBlurCopy{
 'worklet';
 const weight=motionBlurWeight(travel);
 if(!weight||!Number.isFinite(count)||!Number.isFinite(index)||count<1||index<1||index>count)return noCopy;
 const length=Math.min(Math.abs(travel),motionBlurMaxLength);
 return {offset:-Math.sign(travel)*length*index/count,opacity:motionBlurOpacity*weight*(count+1-index)/count};
}
/** Every trailing copy for content that moves `travel` pixels in one shutter, nearest first. Empty when it is too slow to smear. */
export function motionBlurCopies(travel:number,count=2):MotionBlurCopy[]{
 if(!motionBlurWeight(travel)||!Number.isFinite(count)||count<1)return [];
 const safeCount=Math.min(64,Math.floor(count));
 return Array.from({length:safeCount},(_,index)=>motionBlurCopy(travel,index+1,safeCount));
}
/**
 * The travel in one shutter, through a movement that follows `samples` (progress at equal steps of time, first 0 and last 1)
 * over `distance` pixels in `durationMs`: one value per sample, for a renderer that hands keyframes to its animation engine
 * rather than drawing each frame.
 */
export function motionBlurTravels(samples:readonly number[],distance:number,durationMs:number):number[]{
 const length=samples.length,steps=length-1,out=new Array<number>(length);
 if(steps<1||!Number.isFinite(durationMs)||!(durationMs>0)||!Number.isFinite(distance))return out.fill(0);
 const stepMs=durationMs/steps;
 if(!(stepMs>0))return out.fill(0);
 for(let index=0;index<length;index++){
  const first=index>0?index-1:0,last=index<steps?index+1:steps;
  const value=(samples[last]-samples[first])*distance/((last-first)*stepMs)*motionBlurShutterMs;
  out[index]=Number.isFinite(value)?value:0;
 }
 return out;
}
