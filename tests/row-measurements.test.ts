import {expect,it} from 'vitest';
import {rowMeasurements} from '../packages/hig/react/src/row-measurements';

it('locates variable-height rows across exact boundaries and repeated measurements',()=>{
 for(const count of [0,1,2,7,8,9,511,512,513]){
  const metrics=rowMeasurements(count,44);
  const heights=Array<number>(count).fill(44);
  for(const pass of [0,1,2]){
   for(let index=pass;index<count;index+=3){
    heights[index]=pass===2?44:8+(index%73)*1.25;
    metrics.measure(index,heights[index]);
   }
   let top=0;
   expect(metrics.rowAt(-50)).toBe(0);
   for(let index=0;index<count;index++){
    expect(metrics.rowAt(top)).toBe(index);
    top+=heights[index];
    expect(metrics.rowAt(top-0.01)).toBe(index);
   }
   expect(metrics.rowAt(top+100)).toBe(Math.max(0,count-1));
  }
 }
});

it('uses the rendered offset at non-binary fractional boundaries',()=>{
 const metrics=rowMeasurements(1000,44);
 for(let i=0;i<1000;i++)metrics.measure(i,10+(i%63)/7);
 for(let i=1;i<1000;i++){
  const top=metrics.offset(i);
  expect(metrics.rowAt(top)).toBe(i);
  expect(metrics.rowAt(top-Number.EPSILON*top)).toBe(i-1);
 }
});

it('guards negative, fractional, non-finite, and out-of-range indices without hanging',()=>{
 const metrics=rowMeasurements(10,40);
 expect(metrics.measure(-1,50)).toBe(false);
 expect(metrics.measure(0.5,50)).toBe(false);
 expect(metrics.measure(10,50)).toBe(false);
 expect(metrics.measure(0,Number.NaN)).toBe(false);
 expect(metrics.measure(0,-10)).toBe(false);
 expect(metrics.measure(0,Number.POSITIVE_INFINITY)).toBe(false);
 expect(metrics.measure(0,50)).toBe(true);
 expect(metrics.offset(0.5)).toBe(0);
 expect(metrics.offset(-1)).toBe(0);
 expect(metrics.offset(Number.NaN)).toBe(0);
 expect(metrics.offset(Number.NEGATIVE_INFINITY)).toBe(0);
 expect(metrics.offset(2**32)).toBe(metrics.offset(10));
 expect(metrics.offset(Number.POSITIVE_INFINITY)).toBe(metrics.offset(10));
 expect(rowMeasurements(Number.NaN,40).offset(5)).toBe(0);
 expect(rowMeasurements(Number.POSITIVE_INFINITY,40).offset(5)).toBe(0);
 expect(rowMeasurements(10,0).rowAt(5)).toBe(0);
 expect(rowMeasurements(10,Number.NaN).rowAt(5)).toBe(0);
 expect(rowMeasurements(10,40).rowAt(Number.NaN)).toBe(0);
 expect(rowMeasurements(10,40).rowAt(Number.POSITIVE_INFINITY)).toBe(9);
});
