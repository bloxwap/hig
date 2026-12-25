const React=require('react');
const {create,act}=require('react-test-renderer');
const {AppState,Platform}=require('react-native');
const {Stop,Path,Line,Text:SvgText}=require('react-native-svg');
const {nativeSrgb}=require('@bloxwap/hig/tokens');
const {AltimeterChart}=require('../../packages/hig/native/src/chart');
const {NumberFlow}=require('../../packages/hig/native/src/animated-number');
const {HIGProvider}=require('../../packages/hig/native/src/provider');
const h=React.createElement;
let root,callback,appChange;
// The ladder's motion-blur copy has its own test; the rest read the chart without it.
function tree(props,motion=false){return h(HIGProvider,{reducedMotion:motion},h(AltimeterChart,{summary:'Market',motionBlur:false,...props}));}
function chartView(){return root.root.findAll(n=>n.props.accessibilityRole==='image'&&n.props.onLayout)[0];}
function mount(props,motion=false){
 act(()=>{root=create(tree(props,motion));});
 act(()=>appChange('active'));
 act(()=>chartView().props.onLayout({nativeEvent:{layout:{width:390}}}));
}
function frame(now){act(()=>callback(now));}
beforeEach(()=>{
 jest.spyOn(global,'requestAnimationFrame').mockImplementation(fn=>{callback=fn;return 1;});
 jest.spyOn(global,'cancelAnimationFrame').mockImplementation(()=>{});
 jest.spyOn(AppState,'addEventListener').mockImplementation((event,fn)=>{if(event==='change')appChange=fn;return {remove:jest.fn()};});
});
afterEach(()=>{if(root)act(()=>root.unmount());root=null;jest.useRealTimers();jest.restoreAllMocks();});

it('reads percentage profit and independently paints the short trail and net-loss capsule',()=>{
 mount({price:99,position:{side:'short',breakEvenPrice:100,pnl:-2,capsule:{returnRatio:-.02}},targets:[{id:'entry',price:100,label:'Entry'}]},true);
 frame(1000);
 expect(chartView().props.accessibilityLabel).toMatch(/-2.00%.*Entry.*100/);
 expect(root.root.findAllByType(Stop).some(s=>s.props.stopColor===nativeSrgb.positive)).toBe(true);
 // The pill is a native rounded box in the loss tone.
 expect(Object.assign({},...[root.root.findAll(n=>n.props.testID==='altimeter-pill'&&typeof n.type==='string')[0].props.style].flat(Infinity).filter(Boolean))).toMatchObject({borderColor:nativeSrgb.negative,borderRadius:18});
});
const burstLayer=()=>root.root.findAll(n=>n.props.testID==='altimeter-burst'&&typeof n.type==='string');
// The burst's progress is the one shared value a timing to 1 over two base motions is started on.
const burstsStarted=()=>global.__numberReanimated.animations.filter(animation=>animation.toValue===1&&animation.config.duration===520);
it('plays a burst only on a crossing, on the UI thread, and drops the effect when reduced motion is enabled',()=>{
 const {Profiler}=React;let commits=0;
 const props={price:100,targets:[{id:'entry',price:100.01,color:'#ff00aa'}],degen:true};
 // One root for the whole test: replacing it would mount a second chart and leave the first one's driver behind.
 const view=(change,motion)=>h(Profiler,{id:'chart',onRender:()=>{commits++;}},tree({...props,...change},motion));
 global.__numberReanimated.animations.length=0;
 act(()=>{root=create(view({}));});
 act(()=>appChange('active'));
 act(()=>chartView().props.onLayout({nativeEvent:{layout:{width:390}}}));
 frame(1000);
 // The burst layer is mounted lazily on the first crossing so idle charts hold zero extra animated views.
 expect(burstLayer()).toHaveLength(0);
 expect(burstsStarted()).toHaveLength(0);
 act(()=>root.update(view({price:100.02})));frame(1200);frame(1500);
 // The price crossed the target: the ring and its 24 sparks mount and one burst starts, from 0, in the target's colour.
 expect(burstLayer()).toHaveLength(1);
 expect(burstLayer()[0].children).toHaveLength(25);
 expect(burstsStarted()).toHaveLength(1);
 expect(burstsStarted()[0].value.value).toBe(0);
 const ring=burstLayer()[0].children[0];
 expect(Object.assign({},...[ring.props.style].flat(Infinity).filter(Boolean))).toMatchObject({borderColor:'#ff00aa',borderWidth:2});
 // It plays without React: the frames while it runs draw nothing.
 commits=0;
 for(let now=1533;now<1700;now+=33)frame(now);
 expect(commits).toBe(0);
 act(()=>root.update(view({price:100.02},true)));
 expect(burstLayer()).toHaveLength(0);
});
it('shows stale data and disconnects and reconnects the feed with the app lifecycle',()=>{
 const stop=jest.fn();let push,expire;
 const feed=jest.fn((next,stale)=>{push=next;expire=stale;return stop;});
 mount({feed});act(()=>push(123));frame(1000);
 expect(chartView().props.accessibilityLabel).toMatch(/123/);
 act(()=>expire());frame(1300);expect(chartView().props.accessibilityLabel).not.toMatch(/123/);
 act(()=>appChange('background'));expect(stop).toHaveBeenCalledTimes(1);
 act(()=>appChange('active'));expect(feed).toHaveBeenCalledTimes(2);
 act(()=>root.unmount());root=null;expect(stop).toHaveBeenCalledTimes(2);
});

it('parks while empty, wakes on a price and parks again when the price clears',()=>{
 mount({price:null});
 global.requestAnimationFrame.mockClear();frame(1000);
 expect(global.requestAnimationFrame).not.toHaveBeenCalled();
 act(()=>root.update(tree({price:123})));
 expect(global.requestAnimationFrame).toHaveBeenCalledTimes(1);
 frame(1200);
 expect(chartView().props.accessibilityLabel).toMatch(/123/);
 act(()=>root.update(tree({price:null})));
 global.requestAnimationFrame.mockClear();frame(1300);
 expect(chartView().props.accessibilityLabel).not.toMatch(/123/);
 expect(global.requestAnimationFrame).not.toHaveBeenCalled();
});

it('samples a steady price on its heartbeat while accepting feed changes immediately',()=>{
 jest.useFakeTimers({doNotFake:['requestAnimationFrame','cancelAnimationFrame']});
 try{
  let push;
  mount({feed:next=>{push=next;return ()=>{};}});
  act(()=>push(100));frame(1000);global.requestAnimationFrame.mockClear();
  act(()=>jest.advanceTimersByTime(199));
  expect(global.requestAnimationFrame).not.toHaveBeenCalled();
  act(()=>jest.advanceTimersByTime(1));
  expect(global.requestAnimationFrame).toHaveBeenCalledTimes(1);
  frame(1200);global.requestAnimationFrame.mockClear();
  act(()=>push(101));
  expect(global.requestAnimationFrame).toHaveBeenCalledTimes(1);
  frame(1240);
  expect(chartView().props.accessibilityLabel).toMatch(/101/);
 }finally{
  if(root){act(()=>root.unmount());root=null;}
  jest.useRealTimers();
 }
});

const strokes=()=>root.root.findAllByType(Path).filter(path=>path.props.strokeWidth===2.5);
// Test instances are compared by identity: a deep comparison of two different instances walks the whole fiber tree.
const same=(first,second)=>first.length===second.length&&first.every((node,index)=>node===second[index]);
const {Text:RNText}=require('react-native');
const ladderRows=()=>root.root.findAllByType(RNText).filter(text=>typeof text.props.children==='string'&&/^\$\d/.test(text.props.children)&&[text.props.style].flat(Infinity).some(style=>style?.textAlign==='right'));
const moved=node=>Object.assign({},...[node.props.style].flat(Infinity).filter(Boolean).flatMap(style=>style.transform??[]));
const trailSpaces=()=>root.root.findAll(node=>node.props.testID==='altimeter-trail'&&typeof node.type==='string')[0].children.filter(child=>typeof child!=='string'&&[child.props.style].flat(Infinity).some(style=>style?.transform?.some(part=>'translateX' in part)));

it.each(['ios','android'])('draws the trail once, as tiles and one patch beside the pill, and nothing in it per frame on %s',os=>{
 jest.replaceProperty(Platform,'OS',os);
 mount({price:100});
 frame(1000);
 const before=strokes(),drawn=before.map(path=>path.props.d);
 // A level trail is one wide tile and the patch that is still changing beside the pill.
 expect(before).toHaveLength(2);
 expect(drawn[0]).toMatch(/^M-4 2H\d+$/);
 // No path is animated: the UI thread moves what is drawn and draws nothing.
 expect(root.root.findAllByType(Path).every(path=>path.props.animatedProps===undefined)).toBe(true);
 // A new price draws the patch beside the pill again, with the tween it will follow, and no tile.
 act(()=>root.update(tree({price:100.03})));frame(1033);
 const after=strokes().map(path=>path.props.d),redrawn=after.filter((d,index)=>d!==drawn[index]);
 expect(after).toHaveLength(drawn.length);
 expect(redrawn).toHaveLength(1);
 expect(redrawn[0]).toMatch(/C[-\d. ]+H[-\d.]+$/);
 // While the price glides to it nothing is drawn at all.
 const gliding=strokes();
 frame(1066);frame(1100);frame(1133);
 expect(same(strokes(),gliding)).toBe(true);
 expect(strokes().map(path=>path.props.d)).toEqual(after);
 // The path it followed becomes tiles when the patch is next topped up; the wide tile the trail began with is never drawn again.
 for(let now=1200;now<=4200;now+=200)frame(now);
 expect(strokes().length).toBeGreaterThan(3);
 expect(strokes()[0]).toBe(before[0]);
 expect(strokes()[0].props.d).toBe(drawn[0]);
});

it('fades the trail under a veil that covers only the band the trail is in',()=>{
 const Svg=require('react-native-svg').default;
 mount({price:100});
 frame(1000);
 // The veil is one 4px strip stretched over a band of the chart.
 const band=()=>{
  const flat=svg=>Object.assign({},...[svg.props.style].flat(Infinity).filter(Boolean));
  const style=flat(root.root.findAllByType(Svg).find(svg=>flat(svg).transform?.some(part=>'scaleY' in part)));
  const stretch=style.transform[0].scaleY;
  return {top:style.top+2-stretch*2,bottom:style.top+2+stretch*2};
 };
 // A level trail at the middle of a 320px chart: the 4px its line is drawn in, and 16px either side.
 expect(band()).toEqual({top:142,bottom:178});
 // A price three rows up: the band takes in the rise the patch already holds and the 132px the trail will sink as the pill climbs it.
 act(()=>root.update(tree({price:100.03})));frame(1033);
 expect(band().top).toBeLessThanOrEqual(12);expect(band().top).toBeGreaterThanOrEqual(0);
 expect(band().bottom).toBeGreaterThanOrEqual(306);expect(band().bottom).toBeLessThanOrEqual(320);
});

it('keeps every tile in its place among the views when one leaves and another takes its key',()=>{
 mount({price:100});
 frame(1000);
 let before=strokes();
 // Twelve seconds of a quiet price: the wide tile the trail began with leaves, and the tiles after it come and go.
 let draws=0,drawn=before.map(path=>path.props.d).join();
 for(let now=1200;now<=13_000;now+=250){
  frame(now);
  const after=strokes(),paths=after.map(path=>path.props.d).join();
  if(paths!==drawn){draws++;drawn=paths;}
  // The views that are in both draws keep their order, so the mounting layer never takes one out to put it back.
  const kept=after.filter(path=>before.includes(path)),was=before.filter(path=>after.includes(path));
  expect(same(kept,was)).toBe(true);
  before=after;
 }
 expect(strokes().length).toBeGreaterThan(3);
 // A quiet price is drawn about every second and a half, to top up the patch beside the pill.
 expect(draws).toBeGreaterThan(4);expect(draws).toBeLessThan(12);
});

it.each(['ios','android'])('draws the ladder as pre-blended native text on %s so labels use the glyph cache with opacity 1',os=>{
 jest.replaceProperty(Platform,'OS',os);
 mount({price:100,targets:[{id:'entry',price:100.02,label:'Entry'}]});
 frame(1000);
 const rows=ladderRows();
 expect(rows.length).toBeGreaterThan(8);
 expect(root.root.findAllByType(SvgText).filter(text=>text.props.fontSize===13&&text.props.fillOpacity===.75)).toHaveLength(0);
 const style=Object.assign({},...[rows[0].props.style].flat(Infinity).filter(Boolean));
 // Right-aligned in a box centred on the row with 75% alpha baked into the hex color so visible rows sit at opacity 1.
 expect(style).toMatchObject({left:390-32-160,width:160,height:18,lineHeight:18,fontSize:13,textAlign:'right',includeFontPadding:false,color:`${nativeSrgb.muted}bf`});
 expect(rows[0].props.allowFontScaling).toBe(false);
 expect(rows.some(text=>text.props.children==='$100.00')).toBe(true);
 // A row under a target's label is hidden (opacity 0); the rest render at opacity 1.
 const strength=text=>Object.assign({},...[text.props.style].flat(Infinity).filter(Boolean)).opacity;
 expect(new Set(rows.map(strength))).toEqual(new Set([0,1]));
});

it('supports borderRadius={0} for full-bleed screens and uses vertical grid columns in portrait orientation',()=>{
 const Svg=require('react-native-svg').default;
 mount({price:100,height:800,borderRadius:0});
 frame(1000);
 expect(chartView().props.style.borderRadius).toBe(0);
 // Portrait (height > width + 50): vertical 8px-wide column canvases instead of horizontal row strips.
 const verticalGrid=root.root.findAllByType(Svg).filter(svg=>svg.props.width===8&&svg.props.height===804);
 expect(verticalGrid.length).toBeGreaterThan(6);
});

it('keeps each ladder row it has drawn and draws only the rows that arrive',()=>{
 mount({price:100});
 frame(1000);
 const first=ladderRows(),labels=first.map(text=>text.props.children);
 expect(labels.length).toBeGreaterThan(8);
 // Each row keeps its own text instance so staying rows are never remounted.
 expect(new Set(first).size).toBe(first.length);
 act(()=>root.update(tree({price:100.03})));
 // The price glides three rows up. Until it has gone that far the ladder has every row it needs.
 frame(1033);frame(1066);frame(1100);
 expect(same(ladderRows(),first)).toBe(true);
 // It is drawn with its samples, so the rows for the price's resting place arrive with the sample after the tween ends.
 for(let now=1133;now<=1466;now+=33)frame(now);
 const next=ladderRows(),moved=next.map(text=>text.props.children);
 // Three rows arrived at the top and three left the bottom; the rows between are the very same ones.
 expect(moved.slice(3)).toEqual(labels.slice(0,-3));
 expect(moved.slice(0,3).some(label=>labels.includes(label))).toBe(false);
 expect(same(next.slice(3),first.slice(0,-3))).toBe(true);
});

it('keeps the ladder it drew across a pause and starts only the trail again',()=>{
 mount({price:100});
 for(let now=1000;now<=3000;now+=200)frame(now);
 const rows=ladderRows(),labels=rows.map(text=>text.props.children);
 expect(strokes().length).toBeGreaterThan(2);
 // An opaque sheet covers the chart for five seconds; the price has moved a row when it comes back.
 act(()=>root.update(tree({price:100,paused:true})));
 expect(same(ladderRows(),rows)).toBe(true);
 act(()=>root.update(tree({price:100.01,paused:false})));
 frame(8000);
 // The ladder is on the same scale, in the same place among the views: the one row that arrived is drawn, and every
 // row that stayed is the row it was.
 const resumed=ladderRows();
 expect(resumed.map(text=>text.props.children).slice(1)).toEqual(labels.slice(0,-1));
 expect(same(resumed.slice(1),rows.slice(0,-1))).toBe(true);
 // The trail starts again from a level line: one wide tile and the patch beside the pill.
 expect(strokes()).toHaveLength(2);
 expect(strokes()[0].props.d).toMatch(/^M-4 2H\d+$/);
 // A price that came back far from the scale it left gets a new one.
 act(()=>root.update(tree({price:100.01,paused:true})));
 act(()=>root.update(tree({price:101,paused:false})));
 frame(20_000);
 expect(ladderRows().map(text=>text.props.children)).not.toEqual(labels);
 expect(ladderRows().some(text=>text.props.children==='$101.00')).toBe(true);
});

it('places the chart by transform: the driver before the first frame is drawn, the UI thread after',()=>{
 const reanimated=require('react-native-reanimated');
 let tick;const clock={setActive:jest.fn()};
 jest.spyOn(reanimated,'useFrameCallback').mockImplementation(callback=>{tick=callback;return clock;});
 jest.useFakeTimers({now:5_000_000,doNotFake:['requestAnimationFrame','cancelAnimationFrame']});
 try{
  mount({price:100});
  frame(1000);
  // The first space starts at the first frame: its origin, the pill's place, holds the newest price.
  expect(moved(trailSpaces()[0])).toEqual({translateX:0,translateY:0});
  // With a price on the chart the UI thread's clock runs.
  expect(clock.setActive).toHaveBeenLastCalledWith(true);
  // Half a second later on both clocks, the UI thread has carried the trail 25px left without a frame from the driver.
  jest.setSystemTime(5_000_500);
  act(()=>{tick({timestamp:90_500,timeSincePreviousFrame:8,timeSinceFirstFrame:500});});
  act(()=>root.update(tree({price:100})));
  expect(moved(trailSpaces()[0])).toEqual({translateX:-25,translateY:0});
  // A frame 8ms on moves it by the whole device pixels 8ms of travel covers.
  jest.setSystemTime(5_000_508);
  act(()=>{tick({timestamp:90_508,timeSincePreviousFrame:8,timeSinceFirstFrame:508});});
  act(()=>root.update(tree({price:100})));
  expect(moved(trailSpaces()[0]).translateX).toBeCloseTo(-25.5,5);
  // A new price reaches the UI thread as the tween's state; it works out the price in flight itself and moves the ladder with it.
  jest.setSystemTime(5_000_533);
  act(()=>root.update(tree({price:100.02})));frame(1533);
  jest.setSystemTime(5_000_683);
  act(()=>{tick({timestamp:90_683,timeSincePreviousFrame:8,timeSinceFirstFrame:683});});
  act(()=>root.update(tree({price:100.02})));
  // Half-way through the 300ms tween the price is half-way up its two rows.
  expect(moved(trailSpaces()[0]).translateY).toBeCloseTo(44,0);
  jest.setSystemTime(5_001_000);
  act(()=>{tick({timestamp:91_000,timeSincePreviousFrame:8,timeSinceFirstFrame:1000});});
  act(()=>root.update(tree({price:100.02})));
  expect(moved(trailSpaces()[0])).toEqual({translateX:-50,translateY:88});
 }finally{
  if(root){act(()=>root.unmount());root=null;}
  jest.useRealTimers();
 }
});

it('steps the chart from the driver under reduced motion, with the UI thread\'s clock off',()=>{
 const reanimated=require('react-native-reanimated');
 const clock={setActive:jest.fn()};
 jest.spyOn(reanimated,'useFrameCallback').mockImplementation(()=>clock);
 mount({price:100},true);
 frame(1000);
 expect(clock.setActive).not.toHaveBeenCalledWith(true);
 expect(moved(trailSpaces()[0])).toEqual({translateX:0,translateY:0});
 act(()=>root.update(tree({price:100.01},true)));frame(1200);
 // One sample on: 10px of travel and one row of rise, at once.
 expect(moved(trailSpaces()[0])).toEqual({translateX:-10,translateY:44});
});

it('keeps the capsule reading across steady chart samples and formats a changed price',()=>{
 const NativeFormat=Intl.NumberFormat;
 const reads=jest.fn();
 const formats=jest.spyOn(Intl,'NumberFormat').mockImplementation((locale,options)=>{
  const formatter=new NativeFormat(locale,options);
  return new Proxy(formatter,{get(target,key){
   if(key==='format')return value=>{reads(value);return target.format(value);};
   return Reflect.get(target,key,target);
  }});
 });
 mount({price:100});frame(1000);
 expect(formats.mock.calls.some(([,options])=>options?.signDisplay==='exceptZero')).toBe(false);
 reads.mockClear();
 for(let i=1;i<=5;i++)frame(1000+i*200);
 expect(reads).not.toHaveBeenCalled();
 act(()=>root.update(tree({price:101})));frame(2200);
 expect(reads).toHaveBeenCalledWith(101);
 expect(chartView().props.accessibilityLabel).toMatch(/101/);
});
it('reports a DEGEN crossing with its target and the direction the price moved',()=>{
 const onTargetCross=jest.fn(),props={price:100,targets:[{id:'entry',price:100.01}],degen:true,onTargetCross};
 mount(props);frame(1000);expect(onTargetCross).not.toHaveBeenCalled();
 act(()=>root.update(tree({...props,price:100.02})));frame(1200);frame(1500);
 expect(onTargetCross).toHaveBeenCalledTimes(1);expect(onTargetCross).toHaveBeenLastCalledWith(expect.objectContaining({id:'entry'}),'up');
});

it('rolls the pill figure with NumberFlow, as web does, in the pill tone and format',()=>{
 mount({price:100});frame(1000);
 const readout=()=>root.root.findAllByType(NumberFlow)[0];
 // Without a position the pill reads the mark in the action colour, as currency.
 expect(readout().props).toMatchObject({value:100,tone:'action',options:{style:'currency',currency:'USD'}});
 // The pill's SVG holds only its shape; no 16pt static reading is drawn under the rolling one.
 expect(root.root.findAllByType(SvgText).some(node=>node.props.fontSize===16)).toBe(false);
 // With a position it reads the return, signed, in the PnL tone.
 act(()=>root.update(tree({price:101,position:{side:'long',breakEvenPrice:100,pnl:1,capsule:{returnRatio:.01}}})));frame(2000);
 expect(readout().props).toMatchObject({value:.01,tone:'positive',options:{style:'percent',signDisplay:'exceptZero'}});
});

it('draws with React only when the price changes course, and now and then to top up a quiet trail',()=>{
 const {Profiler}=React;let commits=0;
 const view=props=>h(Profiler,{id:'chart',onRender:()=>{commits++;}},tree(props));
 act(()=>{root=create(view({price:100}));});
 act(()=>appChange('active'));
 act(()=>chartView().props.onLayout({nativeEvent:{layout:{width:390}}}));
 frame(1000);
 // The new price publishes once (the pill, the reading and the course the trail will follow); the driver works at most 30 Hz, so that is the frame at 1033.
 act(()=>root.update(view({price:100.02})));frame(1033);
 commits=0;
 // The tween runs for 300ms, and the pill then rests. The UI thread moves the trail, the ladder and the lines; React draws nothing,
 // through the tween and for more than a second after it.
 for(let now=1100;now<=2500;now+=200)frame(now);
 expect(commits).toBe(0);
 // Half a second before the pill reaches the end of what was drawn ahead of it, the patch is topped up: one draw.
 for(let now=2550;now<=2700;now+=50)frame(now);
 expect(commits).toBe(1);
});

describe('the ladder motion blur',()=>{
 const {View}=require('react-native');
 const GpuBlur=props=>h(View,{...props,testID:'gpu-blur'});
 const gpuLayers=()=>root.root.findAll(node=>node.props.testID==='gpu-blur'&&typeof node.type==='string');
 it('draws the ladder inside the host GPU view, in a box around its rows, and no drawn copy',()=>{
  act(()=>{root=create(h(HIGProvider,{reducedMotion:false},h(AltimeterChart,{summary:'Market',price:100,motionBlurView:GpuBlur})));});
  act(()=>appChange('active'));act(()=>chartView().props.onLayout({nativeEvent:{layout:{width:390}}}));
  frame(1000);
  const [layer]=gpuLayers();
  expect(gpuLayers()).toHaveLength(1);
  const box=Object.assign({},...[layer.props.style].flat(Infinity).filter(Boolean));
  // A box with real size (a RenderEffect draws only inside its view), moved by the UI thread like the plain layer.
  expect(box.width).toBe(390);expect(box.height).toBeGreaterThan(320);expect(box.transform).toBeUndefined();
  let parent=layer.parent;
  while(parent&&!Object.assign({},...[parent.props.style].flat(Infinity).filter(Boolean)).transform)parent=parent.parent;
  expect(Object.assign({},...[parent.props.style].flat(Infinity).filter(Boolean)).transform).toEqual(expect.arrayContaining([expect.objectContaining({translateY:expect.any(Number)})]));
  // Every ladder row is inside it, and only one ladder is drawn: no faded copy beside the GPU view.
  const rows=ladderRows();
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every(row=>gpuLayers()[0].findAll(node=>node===row).length===1)).toBe(true);
 });
 it('keeps the ladder in a plain layer under reduced motion, with no GPU view',()=>{
  act(()=>{root=create(h(HIGProvider,{reducedMotion:true},h(AltimeterChart,{summary:'Market',price:100,motionBlurView:GpuBlur})));});
  act(()=>appChange('active'));act(()=>chartView().props.onLayout({nativeEvent:{layout:{width:390}}}));
  frame(1000);
  expect(gpuLayers()).toHaveLength(0);
  expect(ladderRows().length).toBeGreaterThan(0);
 });
});

// Where something drawn sits on the chart: its own top and every transform between it and the chart's view.
const chartTop=node=>{
 let top=0;
 for(let at=node;at&&at!==chartView();at=at.parent){
  if(typeof at.type!=='string')continue;
  for(const style of [at.props.style].flat(Infinity).filter(Boolean)){
   if(typeof style.top==='number')top+=style.top;
   for(const part of style.transform??[])if('translateY' in part)top+=part.translateY;
  }
 }
 return top;
};
const targetText=color=>root.root.findAllByType(SvgText).filter(text=>text.props.fill===color&&text.props.stroke===undefined)[0];
const targetRule=color=>root.root.findAllByType(Line).filter(line=>line.props.stroke===color)[0];
const labelTop=color=>chartTop(targetText(color)),lineTop=color=>chartTop(targetRule(color))+2;
/**
 * Runs `test` with the UI thread's clock in hand. `display(now,props)` is one display frame at chart time `now` with no frame
 * from the driver, so React draws only what it last drew; `drive(now,props)` is a frame of the driver's.
 */
function onDisplayFrames(test){
 const reanimated=require('react-native-reanimated');
 let tick;
 jest.spyOn(reanimated,'useFrameCallback').mockImplementation(callback=>{tick=callback;return {setActive:jest.fn()};});
 jest.useFakeTimers({now:5_000_000,doNotFake:['requestAnimationFrame','cancelAnimationFrame']});
 const display=(now,props)=>{
  jest.setSystemTime(4_999_000+now);
  act(()=>{tick({timestamp:89_000+now,timeSincePreviousFrame:8,timeSinceFirstFrame:now-1000});});
  act(()=>root.update(tree(props)));
 };
 const drive=(now,props)=>{jest.setSystemTime(4_999_000+now);act(()=>root.update(tree(props)));frame(now);act(()=>root.update(tree(props)));};
 try{test(display,drive);}
 finally{
  if(root){act(()=>root.unmount());root=null;}
  jest.useRealTimers();
 }
}
it('keeps a target label where the chart holds it and moves a free one with its line, on every display frame',()=>onDisplayFrames((display,drive)=>{
 // Three rows above the price, so the line is on the chart at 28 and its label wants 36; the top inset holds it at 100.
 const targets=[{id:'take',price:100.03,label:'Take profit',color:'#00aa55'}],targetLabelInsets={top:100,bottom:60};
 let props={price:100,targets,targetLabelInsets};
 mount(props);
 drive(1000,props);
 expect(lineTop('#00aa55')).toBe(28);
 expect(labelTop('#00aa55')).toBe(100);
 // The price rises a row. The driver draws one frame as it starts; the UI thread then carries the ladder down alone.
 props={...props,price:100.01};
 drive(1033,props);
 const seen=[];
 for(const now of [1083,1133,1183,1233,1283,1333]){
  display(now,props);
  seen.push(lineTop('#00aa55'));
  // The line is still above the inset, so the label does not move with it.
  expect(labelTop('#00aa55')).toBe(100);
 }
 expect(seen[0]).toBeGreaterThan(28);expect(seen.at(-1)).toBe(72);
 // Another row and the line passes the inset: from there the label is at its line's side on every frame, 8 below it.
 props={...props,price:100.02};
 drive(1400,props);
 let left=false;
 for(const now of [1450,1500,1550,1600,1650,1700]){
  display(now,props);
  expect(labelTop('#00aa55')).toBeCloseTo(Math.max(100,lineTop('#00aa55')+8),5);
  if(labelTop('#00aa55')>100)left=true;
 }
 expect(left).toBe(true);
 expect(labelTop('#00aa55')).toBe(124);
}));
it('moves a label its neighbour holds with that neighbour, and keeps one whose line is off the chart at the edge',()=>onDisplayFrames((display,drive)=>{
 // Two lines 9px apart, so the lower label is pushed a label and a gap below the upper; a third target is far above the chart.
 const targets=[{id:'take',price:100.02,label:'Take profit',color:'#00aa55'},{id:'even',price:100.018,label:'Break even',color:'#0055aa'},{id:'far',price:100.2,label:'Far',color:'#aa5500'}];
 let props={price:100,targets};
 mount(props);
 drive(1000,props);
 expect(labelTop('#aa5500')).toBe(8);
 // A line that far away is not drawn; its label is.
 expect(targetRule('#aa5500')).toBeUndefined();
 expect(lineTop('#00aa55')).toBe(72);
 expect(labelTop('#00aa55')).toBe(80);expect(labelTop('#0055aa')).toBe(104);
 props={...props,price:100.01};
 drive(1033,props);
 for(const now of [1083,1133,1183,1233,1283,1333]){
  display(now,props);
  expect(labelTop('#aa5500')).toBe(8);
  expect(labelTop('#00aa55')).toBeCloseTo(lineTop('#00aa55')+8,5);
  expect(labelTop('#0055aa')).toBeCloseTo(labelTop('#00aa55')+24,5);
 }
 expect(labelTop('#00aa55')).toBe(124);
}));
it('draws a target line before it reaches the chart, so the UI thread can bring it in',()=>onDisplayFrames((display,drive)=>{
 // Five rows above the price on a chart 320 tall: 60px above its top edge.
 const targets=[{id:'take',price:100.05,label:'Take profit',color:'#00aa55'}];
 let props={price:100,targets};
 mount(props);
 drive(1000,props);
 expect(lineTop('#00aa55')).toBe(-60);
 expect(labelTop('#00aa55')).toBe(8);
 props={...props,price:100.03};
 drive(1033,props);
 const rule=targetRule('#00aa55');
 for(const now of [1133,1233,1333])display(now,props);
 // Three rows on, the line is two rows above the price. It came onto the chart on the UI thread's frames: the same view, moved.
 expect(targetRule('#00aa55')).toBe(rule);
 expect(lineTop('#00aa55')).toBe(72);
 expect(labelTop('#00aa55')).toBe(80);
}));
it('places the labels from the driver under reduced motion, and takes a label away with its target',()=>{
 const targets=[{id:'take',price:100.03,label:'Take profit',color:'#00aa55'}],targetLabelInsets={top:100,bottom:60};
 mount({price:100,targets,targetLabelInsets},true);
 frame(1000);act(()=>root.update(tree({price:100,targets,targetLabelInsets},true)));
 expect(labelTop('#00aa55')).toBe(100);
 // Two rows up at once: the line is at 116 and the label beside it.
 act(()=>root.update(tree({price:100.02,targets,targetLabelInsets},true)));frame(1200);act(()=>root.update(tree({price:100.02,targets,targetLabelInsets},true)));
 expect(lineTop('#00aa55')).toBe(116);
 expect(labelTop('#00aa55')).toBe(124);
 act(()=>root.update(tree({price:100.02,targets:[],targetLabelInsets},true)));frame(1400);
 expect(targetText('#00aa55')).toBeUndefined();expect(targetRule('#00aa55')).toBeUndefined();
});
it('moves a target\'s line, label and text together when the host moves the target, even across a pause',()=>onDisplayFrames((display,drive)=>{
 let props={price:100,targets:[{id:'take',price:100.02,label:'Take profit',color:'#00aa55'}]};
 mount(props);
 drive(1000,props);
 expect(lineTop('#00aa55')).toBe(72);expect(labelTop('#00aa55')).toBe(80);
 // Paused under an overlay, the host moves the target a row down. Nothing is drawn while paused, so the line and the label
 // stay together where they were, and the label still reads the price it is beside.
 props={...props,paused:true,targets:[{id:'take',price:100.01,label:'Take profit',color:'#00aa55'}]};
 act(()=>root.update(tree(props)));
 expect(labelTop('#00aa55')).toBe(lineTop('#00aa55')+8);
 expect(targetText('#00aa55').props.children).toMatch(/100\.02/);
 // Uncovered, the first frame takes both to the new price at once.
 props={...props,paused:false};
 drive(1400,props);
 expect(lineTop('#00aa55')).toBe(116);expect(labelTop('#00aa55')).toBe(124);
 expect(targetText('#00aa55').props.children).toMatch(/100\.01/);
}));
it('places a label whatever its target\'s ID, one that names an object property included',()=>onDisplayFrames((display,drive)=>{
 const props={price:100,targets:[{id:'__proto__',price:100.02,label:'Odd',color:'#00aa55'},{id:'constructor',price:99.98,label:'Odder',color:'#0055aa'}]};
 mount(props);
 drive(1000,props);
 display(1100,props);
 expect(labelTop('#00aa55')).toBe(80);
 expect(labelTop('#0055aa')).toBe(226);
}));
it('keeps a label beside its line when a paused chart is resized',()=>onDisplayFrames((display,drive)=>{
 let props={price:100,targets:[{id:'take',price:100.02,label:'Take profit',color:'#00aa55'}]};
 mount(props);
 drive(1000,props);
 expect(lineTop('#00aa55')).toBe(72);expect(labelTop('#00aa55')).toBe(80);
 // Paused, the chart grows to 400: its middle, and the line with it, moves down 40.
 props={...props,paused:true,height:400};
 // The mock evaluates animated styles on render, so a second render reads what the commit wrote.
 act(()=>root.update(tree(props)));act(()=>root.update(tree(props)));
 expect(lineTop('#00aa55')).toBe(112);
 expect(labelTop('#00aa55')).toBe(120);
}));
it('draws a line that a paused chart grows to show',()=>onDisplayFrames((display,drive)=>{
 // Eight rows up on a chart 320 tall: 192 above it, past the rows drawn outside the chart.
 let props={price:100,targets:[{id:'take',price:100.08,label:'Take profit',color:'#00aa55'}]};
 mount(props);
 drive(1000,props);
 expect(targetRule('#00aa55')).toBeUndefined();
 props={...props,paused:true,height:800};
 act(()=>root.update(tree(props)));act(()=>root.update(tree(props)));
 expect(lineTop('#00aa55')).toBe(48);
 expect(labelTop('#00aa55')).toBe(56);
}));
it('paints a label without a colour in the action colour, and hides it when the host takes the chart\'s height away',()=>onDisplayFrames((display,drive)=>{
 const targets=[{id:'plain',price:100.02,label:'Plain'}];
 mount({price:100,targets});
 drive(1000,{price:100,targets});
 display(1100,{price:100,targets});
 expect(labelTop(nativeSrgb.action)).toBe(80);
 // A height that is not a number leaves the label no place; it is hidden rather than moved by a transform that is not a number.
 const layer=()=>{let node=targetText(nativeSrgb.action);for(;;){node=node.parent;const style=Object.assign({},...[node.props.style].flat(Infinity).filter(Boolean));if('opacity' in style)return style;}};
 expect(layer()).toMatchObject({opacity:1});
 act(()=>root.update(tree({price:100,targets,height:NaN})));act(()=>root.update(tree({price:100,targets,height:NaN})));
 expect(layer()).toMatchObject({opacity:0});
}));
it('draws no target line while the chart has no height to place targets in',()=>{
 mount({price:100,height:0,targets:[{id:'take',price:100.02,label:'Take profit',color:'#00aa55'}]},true);
 frame(1000);
 expect(targetRule('#00aa55')).toBeUndefined();
});
it('leaves the labels where they are while the driver empties the space they were placed in',()=>{
 const targets=[{id:'take',price:100.03,label:'Take profit',color:'#00aa55'}];
 const step=(price,now)=>{act(()=>root.update(tree({price,targets},true)));frame(now);act(()=>root.update(tree({price,targets},true)));};
 mount({price:100,targets},true);
 step(100,1000);
 // Far off its scale, the price moves the ladder into the second space; the labels follow it there.
 step(101,2000);step(101,3000);
 const before=labelTop('#00aa55');
 // After a long gap the driver starts again in the first space and empties the second before React moves the labels' stage.
 act(()=>root.update(tree({price:100,targets},true)));frame(9000);
 expect(before).toEqual(expect.any(Number));
 expect(labelTop('#00aa55')).toBe(before);
});
