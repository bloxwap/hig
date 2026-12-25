// Store only deviations from the estimated height. A Fenwick tree updates prefix
// heights in logarithmic time when a wrapped label is measured.
export function rowMeasurements(count:number,estimate:number){
 const size=Number.isFinite(count)?Math.max(0,Math.min(0x7fffffff,Math.floor(count))):0;
 const safeEstimate=Number.isFinite(estimate)&&estimate>0?estimate:0;
 const topBit=size>1?2**Math.floor(Math.log2(size-1)):0;
 const heights=new Map<number,number>(),deltas=new Map<number,number>();
 const offset=(index:number)=>{
  const clamped=Number.isNaN(index)?0:Math.max(0,Math.min(size,Math.floor(index)));
  let height=clamped*safeEstimate;
  if(deltas.size===0)return height;
  for(let node=clamped;node>0;node-=(node&-node)>>>0){
   height+=deltas.get(node)??0;
  }
  return height;
 };
 return {
  offset,
  measured:()=>heights.entries(),
  measure(index:number,height:number){
   if(!Number.isInteger(index)||index<0||index>=size||!Number.isFinite(height)||height<0)return false;
   const previous=heights.get(index)??safeEstimate;
   if(height===previous)return false;
   if(height===safeEstimate)heights.delete(index);
   else heights.set(index,height);
   for(let node=index+1;node<=size;node+=(node&-node)>>>0){
    const delta=(deltas.get(node)??0)+height-previous;
    if(delta===0)deltas.delete(node);
    else deltas.set(node,delta);
   }
   return true;
  },
  rowAt(position:number){
   if(size===0||Number.isNaN(position)||position<=0)return 0;
   if(!Number.isFinite(position))return size-1;
   if(deltas.size===0)return safeEstimate>0?Math.max(0,Math.min(size-1,Math.floor(position/safeEstimate))):0;
   // Walk the Fenwick tree once, retaining the prefix already known to fit.
   // At a fractional boundary, use the same summation order as the rendered offset.
   const tolerance=64*Number.EPSILON*(size*safeEstimate+Math.abs(position));
   let index=0,delta=0;
   for(let bit=topBit;bit>=1;bit/=2){
    const next=index+bit;
    if(next>=size)continue;
    const nextDelta=delta+(deltas.get(next)??0);
    const top=next*safeEstimate+nextDelta;
    const boundary=Math.abs(top-position)<=tolerance?offset(next):top;
    if(boundary<=position){
     index=next;
     delta=nextDelta;
    }
   }
   return index;
  },
 };
}
