import {it,expect} from 'vitest';
import {motionBlurCopies,motionBlurCopy,motionBlurMaxLength,motionBlurOpacity,motionBlurShutterMs,motionBlurThreshold,motionBlurTravel,motionBlurTravels,motionBlurWeight} from '../packages/hig/contracts/src/motion-blur';
import {numberFlowCurve} from '../packages/hig/contracts/src/number-flow';
import {numberFlowBlurFrames} from '../packages/hig/react/src/animated-number-flow';

it('measures travel over one shutter, and none across a stall or no time',()=>{
 // 4px in a 60 Hz frame is 3px in a 12.5 ms shutter; the same speed at 120 Hz travels the same in a shutter.
 expect(motionBlurTravel(4,1000/60)).toBeCloseTo(4/(1000/60)*motionBlurShutterMs);
 expect(motionBlurTravel(2,1000/120)).toBeCloseTo(motionBlurTravel(4,1000/60));
 expect(motionBlurTravel(-4,1000/60)).toBeLessThan(0);
 expect(motionBlurTravel(4,0)).toBe(0);
 expect(motionBlurTravel(4,250)).toBe(0);
 expect(motionBlurTravel(Number.NaN,16)).toBe(0);
});

it('draws slow content sharp and fades the smear in past the threshold',()=>{
 expect(motionBlurWeight(0)).toBe(0);
 expect(motionBlurWeight(motionBlurThreshold)).toBe(0);
 expect(motionBlurWeight(-motionBlurThreshold-3)).toBeCloseTo(.5);
 expect(motionBlurWeight(100)).toBe(1);
 expect(motionBlurCopies(1)).toEqual([]);
});

it('trails copies behind the motion, nearest strongest, no longer than the cap',()=>{
 // Moving down 10px a shutter: copies are drawn above, at 5 and 10px.
 const [near,far]=motionBlurCopies(10);
 expect(near.offset).toBeCloseTo(-5);expect(far.offset).toBeCloseTo(-10);
 expect(near.opacity).toBeCloseTo(motionBlurOpacity);expect(far.opacity).toBeCloseTo(motionBlurOpacity/2);
 // Moving up, they trail below.
 expect(motionBlurCopy(-10,1,1).offset).toBeCloseTo(10);
 // A jump is capped rather than streaked across the chart.
 expect(motionBlurCopy(400,1,1).offset).toBe(-motionBlurMaxLength);
 expect(motionBlurCopy(10,0,2)).toEqual({offset:0,opacity:0});
});

it('reads travel through a curve, fastest early for a settle and still at its end',()=>{
 const travels=motionBlurTravels(numberFlowCurve,100,500);
 expect(travels).toHaveLength(numberFlowCurve.length);
 const fastest=travels.indexOf(Math.max(...travels));
 expect(fastest).toBeLessThan(travels.length/3);
 expect(Math.abs(travels.at(-1)!)).toBeLessThan(motionBlurThreshold);
 expect(motionBlurTravels([0,1],10,0)).toEqual([0,0]);
 expect(motionBlurTravels([0],10,500)).toEqual([0]);
 expect(motionBlurTravels([0,1],Number.NaN,500)).toEqual([0,0]);
 // Coarse sampled curves with step intervals longer than the real-time stall guard still report their velocity.
 expect(motionBlurTravels([0,1],100,500)).toEqual([2.5,2.5]);
});

it('keyframes a NumberFlow roll as trailing text shadows, and leaves a slow roll alone',()=>{
 const timing={duration:500,easing:'linear',fallback:'linear',samples:numberFlowCurve};
 // A turn of three glyphs at 20px type rolls about 78px: fast enough to smear at the start, sharp when it lands.
 const frames=numberFlowBlurFrames(3,20*1.3,timing)!;
 expect(frames).toHaveLength(numberFlowCurve.length);
 // Every copy is offset on y only, with no shadow blur (it would spread sideways): the smear is vertical.
 expect(frames[0]).toMatch(/^0px [\d.]+px 0px color-mix\(in srgb, currentColor [\d.]+%, transparent\), 0px [\d.]+px 0px color-mix/);
 expect(frames.every(frame=>frame.match(/(?:^|, )0px -?[\d.]+px 0px color-mix/g)?.length===6)).toBe(true);
 expect(frames.at(-1)).toContain('currentColor 0.0%');
 // A positive turn moves the strip up, so its copies trail below (positive offsets).
 expect(Number(frames[5].split(' ')[1].replace('px',''))).toBeGreaterThan(0);
 expect(numberFlowBlurFrames(1,2,timing)).toBeNull();
 expect(numberFlowBlurFrames(3,26,{...timing,samples:undefined})).toBeNull();
});

it('bounds copy count and guards extreme durations and displacements against OOM or non-finite outputs',()=>{
 expect(motionBlurCopies(10,Number.POSITIVE_INFINITY)).toEqual([]);
 expect(motionBlurCopies(10,1e9)).toHaveLength(64);
 expect(motionBlurCopy(10,1,Number.POSITIVE_INFINITY)).toEqual({offset:0,opacity:0});
 expect(motionBlurTravel(-1e308,1)).toBe(0);
 expect(motionBlurTravels([0,1],100,1e-320)).toEqual([0,0]);
});
