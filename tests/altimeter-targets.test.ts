import {it,expect} from 'vitest';
import {placeTargets,targetLabelTops,targetLayout,targetCrossings,validTargets} from '../packages/hig/chart/src/altimeter-targets';

it('ignores invalid prices and duplicate IDs while retaining optional labels and CSS colors',()=>{
 const target={id:'entry',price:100,color:'var(--entry)'};
 expect(validTargets([target,{id:'entry',price:110},{id:'',price:100},{id:'nan',price:NaN},{id:'infinity',price:Infinity},{id:'zero',price:0},{id:'negative',price:-1}])).toEqual([target]);
});

it('counts arrivals at the exact price once, crossings in both directions, and jumps over several levels',()=>{
 const tracker=targetCrossings(),low={id:'low',price:99},high={id:'high',price:101},levels=[high,low];
 expect(tracker.update(98,levels)).toEqual([]);
 expect(tracker.update(99,levels)).toEqual([low]);
 expect(tracker.update(99,levels)).toEqual([]);
 expect(tracker.update(100,levels)).toEqual([]);
 expect(tracker.update(102,levels)).toEqual([high]);
 expect(tracker.update(98,levels)).toEqual([high,low]);
 expect(tracker.update(102,levels)).toEqual([low,high]);
});

it('arms new and edited levels without a crossing and forgets removed levels and previous sessions',()=>{
 const tracker=targetCrossings(),original={id:'tp',price:101},edited={...original,price:99};
 tracker.update(98,[original]);
 expect(tracker.update(100,[edited])).toEqual([]);
 expect(tracker.update(98,[edited])).toEqual([edited]);
 tracker.update(98,[]);
 expect(tracker.update(100,[edited])).toEqual([]);
 tracker.reset();expect(tracker.update(98,[edited])).toEqual([]);
 // New object identities and cosmetic edits do not disarm an existing level.
 expect(tracker.update(100,[{...edited,label:'Take profit',color:'lime'}])).toEqual([{...edited,label:'Take profit',color:'lime'}]);
});

it('pins offscreen labels in price order at both edges and ignores unlabelled targets when stacking',()=>{
 const targets=[{id:'low',price:90,label:'Liquidation'},{id:'higher',price:120,label:'Take Profit'},{id:'lower',price:80,label:'Stop Loss'},{id:'high',price:110,label:'Entry'},{id:'line',price:130}];
 const placed=placeTargets(targets,100,.01,200);
 expect(placed.get('higher')).toMatchObject({anchor:0,labelTop:8,pinned:'top'});
 expect(placed.get('high')).toMatchObject({anchor:0,labelTop:32,pinned:'top'});
 expect(placed.get('low')).toMatchObject({anchor:200,labelTop:150,pinned:'bottom'});
 expect(placed.get('lower')).toMatchObject({anchor:200,labelTop:174,pinned:'bottom'});
 expect(placed.get('line')?.labelTop).toBeUndefined();
 expect(placeTargets([...targets].reverse(),100,.01,200)).toEqual(placed);
});

it('keeps returning targets on their lines and separates edge labels from nearby visible labels',()=>{
 const targets=[{id:'far',price:101,label:'Far'},{id:'near',price:100.022,label:'Near'}];
 const placed=placeTargets(targets,100,.01,200);
 expect(placed.get('far')).toMatchObject({labelTop:8,pinned:'top'});
 expect(placed.get('near')?.pinned).toBeNull();
 expect(placed.get('near')!.labelTop!-placed.get('far')!.labelTop!).toBeGreaterThanOrEqual(24);
 const returning=placeTargets(targets,101,.01,200).get('far')!;
 expect(returning.pinned).toBeNull();expect(returning.y).toBe(100);expect(returning.labelTop).toBe(78);
 const taller=placeTargets(targets,100,.01,400).get('near')!;
 expect(taller.labelTop).toBeCloseTo(taller.y+8);
 expect(placeTargets(targets,NaN,.01,200).size).toBe(0);
 expect(placeTargets(targets,100,0,200).size).toBe(0);
});

it('preserves stack order when close targets switch sides and keeps positions continuous at pin boundaries',()=>{
 const targets=[{id:'higher',price:100.001,label:'Higher'},{id:'lower',price:100,label:'Lower'}];
 // Labels face the current price, but must never swap order while that price moves between two close levels.
 for(const price of [99.99,100,100.0005,100.001,100.01]){
  const placed=placeTargets(targets,price,.01,200);
  expect(placed.get('lower')!.labelTop!-placed.get('higher')!.labelTop!).toBeGreaterThanOrEqual(24-1e-9);
 }
 let previous:Map<string,{labelTop?:number}>|undefined;
 for(let i=0;i<=200;i++){
  const placed=placeTargets(targets,100.022+i*.00001,.01,200);
  if(previous)for(const target of targets)expect(Math.abs(placed.get(target.id)!.labelTop!-previous.get(target.id)!.labelTop!)).toBeLessThanOrEqual(.044001);
  previous=placed;
 }
});

it('tracks the line on every frame without easing its position a second time',()=>{
 const layout=targetLayout(),targets=[{id:'high',price:100.02,label:'Take Profit'},{id:'low',price:99.98,label:'Stop Loss'}];
 for(let frame=0;frame<80;frame++){
  const positions=layout.update(targets,100+Math.sin(frame/8)*.008,.01,400,frame*16);
  expect(positions.get('high')!.labelTop!-positions.get('high')!.y).toBeCloseTo(8,8);
  expect(positions.get('low')!.labelTop!-positions.get('low')!.y).toBeCloseTo(-22,8);
 }
});

it('animates only the side offset and reverses from its current offset',()=>{
 const layout=targetLayout(),targets=[{id:'entry',price:100,label:'Entry'}];
 const offset=(price:number,now:number,snap=false)=>{const position=layout.update(targets,price,.01,200,now,snap).get('entry')!;return position.labelTop!-position.y;};
 expect(offset(99.999,1000)).toBeCloseTo(8);
 expect(offset(100.001,1020)).toBeCloseTo(8);
 const moving=offset(100.001,1085);
 expect(moving).toBeLessThan(8);expect(moving).toBeGreaterThan(-22);
 expect(offset(99.999,1085)).toBeCloseTo(moving);
 expect(offset(99.999,1345)).toBeCloseTo(8);
 expect(offset(100.001,1361,true)).toBeCloseTo(-22);
 layout.update(targets,NaN,.01,200,1400);
 expect(offset(99.999,1416)).toBeCloseTo(8);
});

it('resolves animated side changes and edge stacks before rendering, without overlap or edge overshoot',()=>{
 const layout=targetLayout(),targets=[{id:'high',price:100.001,label:'High'},{id:'entry',price:100,label:'Entry'},{id:'low',price:99.99,label:'Low'}];
 for(let frame=0;frame<180;frame++){
  const positions=layout.update(targets,100+Math.sin(frame/20)*.06,.01,200,frame*16);
  const tops=targets.map(target=>positions.get(target.id)!.labelTop!);
  expect(tops[0]).toBeGreaterThanOrEqual(8-1e-9);
  expect(tops[2]+18).toBeLessThanOrEqual(192+1e-9);
  for(let i=1;i<tops.length;i++)expect(tops[i]-tops[i-1]).toBeGreaterThanOrEqual(24-1e-9);
 }
});

it('insets target text while a visible line can enter either reserved area',()=>{
 const levels=[{id:'top',label:'High',price:101.5},{id:'bottom',label:'Low',price:98.5}];
 const baseline=placeTargets(levels,100,1,200);
 const inset=targetLayout().update(levels,100,1,200,0,true,{top:70,bottom:60});
 for(const level of levels)expect(inset.get(level.id)).toMatchObject({y:baseline.get(level.id)!.y,anchor:baseline.get(level.id)!.anchor,pinned:null});
 expect(inset.get('top')!.labelTop).toBe(70);
 expect(inset.get('bottom')!.labelTop).toBe(122);
});

it('reuses settled renderer geometry while recomputing active side changes and inset updates',()=>{
 const layout=targetLayout({reuseSettled:true}),levels=[{id:'line',price:100,label:'Entry'}];
 const first=layout.update(levels,99.999,.01,200,0);
 expect(layout.update(levels,99.999,.01,200,16)).toBe(first);
 const crossing=layout.update(levels,100.001,.01,200,32);
 expect(layout.update(levels,100.001,.01,200,48)).not.toBe(crossing);
 const landed=layout.update(levels,100.001,.01,200,500);
 expect(layout.update(levels,100.001,.01,200,516)).toBe(landed);
 expect(layout.update(levels,100.001,.01,200,532,false,{top:80})).not.toBe(landed);
 layout.reset();
 expect(layout.update(levels,99.999,.01,200,548)).not.toBe(first);
});

it('tracks disabled effects and steady prices without scanning unchanged renderer targets',()=>{
 let reads=0;
 const level={id:'entry',get price(){reads++;return 100;}},levels=[level];
 const tracker=targetCrossings({immutableTargets:true});
 tracker.update(99,levels,false);reads=0;
 expect(tracker.update(101,levels,false)).toEqual([]);
 expect(tracker.update(101,levels,true)).toEqual([]);
 expect(reads).toBe(0);
 expect(tracker.update(99,levels,true)).toEqual([level]);
 tracker.update(99,[],false);
 expect(tracker.update(101,levels,true)).toEqual([]);
});

it('updates pinned label order and membership when renderer targets change',()=>{
 const layout=targetLayout({reuseSettled:true});
 const first=[{id:'near',price:120,label:'Near'},{id:'far',price:140,label:'Far'},{id:'line',price:130}];
 const next=[{...first[0],price:150},{id:'far',price:140},{...first[2],label:'Line'}];
 for(const targets of [first,next,first]){
  expect(layout.update(targets,100,1,200,16,true)).toEqual(placeTargets(targets,100,1,200));
 }
});

it('skips target reads inside a known gap and detects exact arrivals after reversals and disabled updates',()=>{
 let reads=0;
 const mid={id:'mid',get price(){reads++;return 100;}};
 const levels=[mid,{id:'upper',price:110}],tracker=targetCrossings({immutableTargets:true});
 tracker.update(101,levels);
 tracker.update(102,levels);
 reads=0;
 expect(tracker.update(103,levels)).toEqual([]);
 expect(reads).toBe(0);
 expect(tracker.update(100,levels)).toEqual([mid]);
 expect(tracker.update(99,levels)).toEqual([]);
 tracker.update(105,levels,false);
 expect(tracker.update(99,levels)).toEqual([mid]);
 const added={id:'added',price:98},changed=[mid,added];
 tracker.update(99,changed,false);
 expect(tracker.update(97,changed)).toEqual([added]);
});

it('re-arms crossings after a missing displayed price',()=>{
 const levels=[{id:'mark',price:100}],tracker=targetCrossings({immutableTargets:true});
 tracker.update(103,levels);
 tracker.update(NaN,levels);
 expect(tracker.update(99,levels,false)).toEqual([]);
 expect(tracker.update(101,levels)).toEqual(levels);
});

it('skips scans when departing an exact alert and fires again on return',()=>{
 let reads=0;
 const levels=Array.from({length:512},(_,i)=>({id:String(i),get price(){reads++;return i*10;}}));
 const tracker=targetCrossings({immutableTargets:true});
 tracker.update(999,levels);
 expect(tracker.update(1000,levels)).toEqual([levels[100]]);
 reads=0;
 expect(tracker.update(1002,levels)).toEqual([]);
 expect(tracker.update(1001,levels)).toEqual([]);
 expect(reads).toBe(0);
 expect(tracker.update(999,levels)).toEqual([levels[100]]);
 expect(tracker.update(1000,levels)).toEqual([levels[100]]);
 reads=0;
 expect(tracker.update(998,levels)).toEqual([]);
 expect(reads).toBe(0);
});

it('places labels between layouts exactly as the layout does, through side changes, stacks and insets',()=>{
 const layout=targetLayout(),targets=[{id:'high',price:100.001,label:'High'},{id:'entry',price:100,label:'Entry'},{id:'rule',price:100.02},{id:'low',price:99.99,label:'Low'}],insets={top:40,bottom:30};
 for(let frame=0;frame<180;frame++){
  const now=frame*16,positions=layout.update(targets,100+Math.sin(frame/20)*.06,.01,200,now,false,insets);
  const labels=layout.labels();
  // Only labelled targets, highest price first, as they stack.
  expect(labels.map(label=>label.id)).toEqual(['high','entry','low']);
  const tops=targetLabelTops(labels,labels.map(label=>positions.get(label.id)!.y),now,200,insets);
  labels.forEach((label,index)=>expect(tops[index]).toBeCloseTo(positions.get(label.id)!.labelTop!,9));
 }
});

it('hands a renderer the same labels until one changes its price or its side',()=>{
 const layout=targetLayout(),targets=[{id:'entry',price:100,label:'Entry'}];
 expect(layout.labels()).toEqual([]);
 layout.update(targets,99.99,.01,200,1000);
 const resting=layout.labels();
 expect(resting).toEqual([{id:'entry',price:100,from:8,to:8,start:1000}]);
 // The price moves and the line with it, but the label is on the same side: nothing new to hand over.
 layout.update(targets,99.995,.01,200,1016);layout.update(targets,99.999,.01,200,1032,true);
 expect(layout.labels()).toBe(resting);
 // Crossing the line starts the label's move to the other side, from where it is.
 layout.update(targets,100.001,.01,200,1048);
 const crossing=layout.labels();
 expect(crossing).toEqual([{id:'entry',price:100,from:8,to:-22,start:1048}]);
 layout.update(targets,100.002,.01,200,1064);
 expect(layout.labels()).toBe(crossing);
 // Between the two layouts the label is part of the way there, wherever its line is drawn.
 const [top]=targetLabelTops(crossing,[90],1178,200);
 expect(top-90).toBeLessThan(8);expect(top-90).toBeGreaterThan(-22);
 expect(targetLabelTops(crossing,[90],1048+260,200)[0]).toBeCloseTo(68);
 // A new price for the target is a new label; no price on the chart, or a reset, leaves none.
 layout.update([{id:'entry',price:100.01,label:'Entry'}],100.002,.01,200,1400);
 expect(layout.labels()[0]).toMatchObject({price:100.01});
 layout.update(targets,NaN,.01,200,1416);
 expect(layout.labels()).toEqual([]);
 layout.update(targets,99.99,.01,200,1432);expect(layout.labels()).toHaveLength(1);
 layout.reset();expect(layout.labels()).toEqual([]);
});
