import {expect,it,vi} from 'vitest';
import {localizeDecimal,decimal,decimalCompare,decimalMultiply,decimalDivide,numericRange,paginationValue,progressValue} from '../packages/hig/contracts/src/index';
import {createConfettiBurst,confettiPose,confettiTravel,confettiOpacity} from '../packages/hig/contracts/src/confetti';
import {backdropProgress,dragPosition,releaseTarget} from '../packages/hig/contracts/src/gesture-sheet';
import {feedFrame} from '../packages/hig/contracts/src/live-stream';
it('performs decimal arithmetic without losing transaction digits',()=>{
 expect(decimal('9007199254740993.123456789')).toBe('9007199254740993.123456789');
 expect(decimalDivide('1','1000000000')).toBe('0.000000001');
 expect(decimalMultiply('0.1','0.2')).toBe('0.02');
 expect(decimalCompare('9007199254740993','9007199254740992')).toBe(1);
 expect(decimal('1e-9')).toBe('0.000000001');expect(decimal('.25')).toBe('0.25');
 // Reject expanded outputs past 1000 chars upfront so every valid decimal() output round-trips safely.
 expect(()=>decimal('1'+'0'.repeat(994)+'e100')).toThrow(RangeError);
 const maxBound=decimal('1'+'0'.repeat(899)+'e100');
 expect(maxBound).toHaveLength(1000);
 expect(decimal(maxBound)).toBe(maxBound);
 expect(decimalCompare(maxBound,'1')).toBe(1);
 // Multiply and divide format BigInt results directly without crashing past 1000 output digits.
 const bigProd=decimalMultiply('9'.repeat(600),'9'.repeat(600));
 expect(bigProd).toHaveLength(1200);
 expect(bigProd.endsWith('000001')).toBe(true);
 expect(()=>decimalMultiply('2','3',-1)).toThrow(RangeError);
 expect(()=>decimalDivide('1','0',-5)).toThrow(RangeError);
 const bigQuot=decimalDivide('1'+'0'.repeat(950),'1e-100',18);
 expect(bigQuot).toBe('1'+'0'.repeat(1050));
});
it('validates ranges and normalizes progress and pagination consistently',()=>{
 expect(()=>numericRange(0,10,0)).toThrow(RangeError);
 expect(()=>numericRange(10,0,1)).toThrow(RangeError);
 expect(numericRange(0,10).clamp(NaN)).toBe(0);
 expect(progressValue(20,10)).toEqual({value:10,max:10});
 expect(progressValue(NaN,0)).toEqual({value:undefined,max:100});
 expect(paginationValue(99.5,4.9)).toEqual({page:4,total:4});
 expect(paginationValue(NaN,0)).toEqual({page:1,total:1});
});
it('bounds a burst before allocating its particles and guards non-finite physics and gesture inputs',()=>{
 expect(createConfettiBurst({particleCount:Number.MAX_SAFE_INTEGER},['red']).particles).toHaveLength(500);
 const outOfRange=createConfettiBurst({particleCount:4},['red'],()=>-0.5);
 expect(outOfRange.particles.every(p=>typeof p.shape==='string')).toBe(true);
 expect(confettiTravel({gravity:3,decay:0,drift:0,size:10,flat:false,ticks:100},-1)).toBe(0);
 expect(confettiOpacity({gravity:3,decay:0.9,drift:0,size:10,flat:false,ticks:100},Number.NaN)).toBe(0);
 const pose=confettiPose(outOfRange.particles[0],outOfRange.physics,Number.NaN);
 expect(Object.values(pose).every(Number.isFinite)).toBe(true);
 expect(dragPosition(Number.NaN,0,300,800,true)).toBe(0);
 expect(backdropProgress(Number.NaN,300,800)).toBe(0);
 expect(releaseTarget(Number.NaN,Number.POSITIVE_INFINITY,[0,300],800,true,0)).toBe(0);
 const seen=new Map<string,number>();
 expect(feedFrame([{id:'1'}],seen,Number.NaN)).toEqual({lines:[],next:undefined});
 expect(seen.size).toBe(0);
});

it('prepares decimal glyphs once per locale while preserving raw digits and trailing separators',()=>{
 const probe=vi.spyOn(Intl.NumberFormat.prototype,'formatToParts');
 try{
  expect(localizeDecimal('9007199254740993.00','bn-BD')).toBe('৯০০৭১৯৯২৫৪৭৪০৯৯৩.০০');
  expect(localizeDecimal('0.','bn-BD')).toBe('০.');
  expect(localizeDecimal('001.','de-DE')).toBe('001,');
  expect(localizeDecimal('001.00','de-DE')).toBe('001,00');
  expect(probe).toHaveBeenCalledTimes(2);
 }finally{probe.mockRestore();}
});
