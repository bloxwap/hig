const React=require('react');
const {create,act}=require('react-test-renderer');
const {AppState,PixelRatio}=require('react-native');
const reanimated=require('react-native-reanimated');
const provider=require('../../packages/hig/native/src/provider');
const {AltimeterChart}=require('../../packages/hig/native/src/chart');
const {NumberFlow}=require('../../packages/hig/native/src/animated-number');

const {HIGProvider}=provider;
const h=React.createElement;

let root,callback,appChange;

function tree(props,motion=false){
 return h(HIGProvider,{reducedMotion:motion},h(AltimeterChart,{summary:'Market',motionBlur:false,...props}));
}
function chartView(){
 return root.root.findAll(n=>n.props.accessibilityRole==='image'&&n.props.onLayout)[0];
}
function mount(props,motion=false){
 act(()=>{root=create(tree(props,motion));});
 act(()=>appChange('active'));
 act(()=>chartView().props.onLayout({nativeEvent:{layout:{width:390}}}));
}
function frame(now){
 act(()=>callback(now));
}

beforeEach(()=>{
 callback=null;
 appChange=null;
 global.__numberReanimated.animations.length=0;
 jest.spyOn(global,'requestAnimationFrame').mockImplementation(fn=>{callback=fn;return 1;});
 jest.spyOn(global,'cancelAnimationFrame').mockImplementation(()=>{});
 jest.spyOn(AppState,'addEventListener').mockImplementation((event,fn)=>{if(event==='change')appChange=fn;return {remove:jest.fn()};});
});

afterEach(()=>{
 if(root)act(()=>root.unmount());
 root=null;
 jest.useRealTimers();
 jest.restoreAllMocks();
});

describe('AltimeterChart overlay color calculation',()=>{
 it('handles non-hex colors, darker/equal channels, and zero or full opacity',()=>{
  const base=provider.colorTable('srgb');
  const spy=jest.spyOn(provider,'useColors');

  // Non-hex color -> channels returns null, falls back to {color: mark, opacity: 1} and non-hex ladder color passes through
  spy.mockReturnValue({...base,nested:'rgb(10,20,30)',muted:'rgb(100,110,120)',background:'#111111'});
  mount({price:100},true);
  frame(1000);
  act(()=>root.unmount());root=null;

  // Darker channel (d < 0), identical channel (d === 0), and lighter channel (d > 0)
  spy.mockReturnValue({...base,nested:'#4080c0',background:'#808080'});
  mount({price:100},true);
  frame(1000);
  act(()=>root.unmount());root=null;

  // Identical mark and ground -> opacity === 0 -> returns opaque mark
  spy.mockReturnValue({...base,nested:'#808080',background:'#808080'});
  mount({price:100},true);
  frame(1000);
  act(()=>root.unmount());root=null;

  // Full contrast -> opacity >= 1 -> returns opaque mark
  spy.mockReturnValue({...base,nested:'#ffffff',background:'#808080'});
  mount({price:100},true);
  frame(1000);
 });
});

describe('AltimeterChart burst direction, in-flight burst styles, and label motion',()=>{
 it('plays a downward DEGEN burst, evaluates in-flight burst/shake styles, and updates label motion window',()=>{
  const onTargetCross=jest.fn();
  const targets=[{id:'entry',price:100.01,label:'Entry',color:'#00ff88'}];
  const props={price:100.02,targets,degen:true,onTargetCross};
  mount(props,false);
  frame(1000);
  // Move down across target: triggers downward crossing AND !gap label motion window
  act(()=>root.update(tree({...props,price:100},false)));
  frame(1033);
  frame(1333);
  expect(onTargetCross).toHaveBeenCalledWith(expect.objectContaining({id:'entry'}),'down');

  // Advance burstProgress mid-flight (0.25 -> elapsed 130ms < SHAKE_MS 260ms, at < 0.5) and change height so memoized BurstLayer re-renders
  const burstAnim=global.__numberReanimated.animations.find(a=>a.toValue===1&&a.config.duration===520);
  expect(burstAnim).toBeDefined();
  burstAnim.value.value=0.25;
  act(()=>root.update(tree({...props,price:100,height:360},false)));

  // Finish burst after 2 * base motion (520ms)
  frame(2000);
 });
});

describe('AltimeterChart feed, throttling, and lifecycle guards',()=>{
 it('ignores invalid, duplicate, and post-unmount feed events',()=>{
  let push,expire;
  const feed=(onPrice,onExpire)=>{push=onPrice;expire=onExpire;return jest.fn();};
  mount({feed},false);
  act(()=>{
   push(NaN);
   push(-10);
   push(100);
   push(100);
  });
  frame(1000);
  expect(chartView().props.accessibilityLabel).toMatch(/100/);

  // Unmount sets alive=false and stopped=true
  const staleStep=callback;
  act(()=>root.unmount());root=null;
  // Post-unmount feed push, expire, and late RAF callback are ignored cleanly
  act(()=>{
   push(101);
   expire();
   staleStep(1100);
  });
 });

 it('throttles rapid frames in normal and reduced-motion modes, skips duplicate null/idle work, and skips unchanged reduced-motion snaps',()=>{
  jest.useFakeTimers({doNotFake:['requestAnimationFrame','cancelAnimationFrame']});

  // 1) Duplicate idle/null frames hit posted === idleControl
  mount({price:null},false);
  frame(1000);
  act(()=>root.update(tree({price:null,degen:true},false)));
  frame(1100);

  // 2) Normal mode rapid frame (< 33.33ms - 1) reschedules RAF and returns
  act(()=>root.update(tree({price:100},false)));
  frame(1200);
  act(()=>root.update(tree({price:100.01},false)));
  frame(1210);

  // 3) Reduced motion rapid frame (< 199ms) sets sampleTimer and returns; same-price snap hits moved===false
  act(()=>root.unmount());root=null;
  mount({price:100},true);
  frame(2000);
  act(()=>root.update(tree({price:100,degen:true},true)));
  frame(2050); // < 199ms -> sets sampleTimer
  // Advance timer to fire sampleTimer cleanly, then step at >= 200ms with same price (moved === false)
  act(()=>jest.advanceTimersByTime(150));
  frame(2250);
 });
});

describe('AltimeterChart space flipping, soft motion blur, and UI-thread frame callback',()=>{
 it('flips between spaces 0 and 1 in driver mode, resumes on space 1, and flips back to space 0',()=>{
  const pos={side:'long',breakEvenPrice:99,pnl:2};
  mount({price:100,position:pos},true);
  frame(1000);

  // Jump > 40*spacing (0.40) -> queues pending space 1, sets live[1]=true, driver moves x1/y1
  act(()=>root.update(tree({price:101,position:pos},true)));
  frame(1200);
  // Next frame applies pending -> flips to space 1 (drawn.live.space===1, drawn.area.space===1)
  frame(1400);

  // Advance 10s so space-0 tiles scroll off and live becomes [false, true] (live[0] false in driver)
  for(let t=1600;t<=12000;t+=200)frame(t);

  // Pause and resume near 101 so scale.current.space stays 1 -> spaces=[idleSpace, space]
  act(()=>root.update(tree({price:101,position:pos,paused:true},true)));
  act(()=>root.update(tree({price:101,position:pos,paused:false},true)));
  frame(13000);

  // Jump again > 40*spacing while trail.current===1 -> spaces=[space, spaces[1]]
  act(()=>root.update(tree({price:102,position:pos},true)));
  frame(13200);
  frame(13400);
 });

 it('renders LadderGhostLayer and drives ladder motion blur and both spaces on the UI thread',()=>{
  let tick;
  const clock={setActive:jest.fn()};
  jest.spyOn(reanimated,'useFrameCallback').mockImplementation(cb=>{tick=cb;return clock;});
  jest.useFakeTimers({now:5_000_000,doNotFake:['requestAnimationFrame','cancelAnimationFrame']});

  const targets=[{id:'entry',price:100.01,label:'Entry'}];
  const renderBlur=props=>h(HIGProvider,{reducedMotion:false},h(AltimeterChart,{summary:'Market',motionBlur:true,...props}));

  act(()=>{root=create(renderBlur({price:100,targets}));});
  act(()=>appChange('active'));
  act(()=>chartView().props.onLayout({nativeEvent:{layout:{width:390}}}));

  // Before first frame: state.live is [false, false] -> skips live[0], live[1], and grid
  act(()=>tick({timestamp:90_000,timeSincePreviousFrame:16}));

  // First driver frame -> mounts LadderGhostLayer on space 0 with hidden array
  frame(1000);

  // First UI tick with blur active: priorSpace (-1) !== space (0), travel stays 0
  act(()=>tick({timestamp:90_000,timeSincePreviousFrame:8}));
  // Second UI tick at exact same timestamp/price: x0===to.x, gridX===to, priorY===y, ladderTravel===0
  act(()=>tick({timestamp:90_000,timeSincePreviousFrame:8}));

  // Small price move -> tween moves smoothly (< ALTIMETER_TICK_PX per frame) -> computes non-zero ladderTravel
  jest.setSystemTime(5_000_033);
  act(()=>root.update(renderBlur({price:100.02,targets})));
  frame(1033);
  jest.setSystemTime(5_000_090);
  act(()=>tick({timestamp:90_090,timeSincePreviousFrame:8}));
  // Next tick with timeSincePreviousFrame=null exercises ?? 0 fallback
  jest.setSystemTime(5_000_120);
  act(()=>tick({timestamp:90_120,timeSincePreviousFrame:null}));
  // Move again with positive dt so ladderTravel !== 0, then stall at same timestamp to reset ladderTravel to 0
  jest.setSystemTime(5_000_150);
  act(()=>tick({timestamp:90_150,timeSincePreviousFrame:8}));
  act(()=>tick({timestamp:90_150,timeSincePreviousFrame:8}));

  // Large jump within one UI tick (>= ALTIMETER_TICK_PX = 44px) -> Math.abs(moved) < 44 false -> travel=0
  jest.setSystemTime(5_000_200);
  act(()=>root.update(renderBlur({price:100.10,targets})));
  frame(1200);
  jest.setSystemTime(5_000_500);
  act(()=>tick({timestamp:90_500,timeSincePreviousFrame:8}));

  // Remove targets so hidden is null in LadderGhostLayer (hidden?.[index] ?? false)
  act(()=>root.update(renderBlur({price:100.10,targets:[]})));
  frame(1250);

  // Jump > 40*spacing (0.40) from anchor 100 to 100.60 so it flips ONCE to space 1 and stays on space 1, then advance 10s so live becomes [false, true]
  const space1Targets=[{id:'t1',price:100.61,label:'Target'}];
  act(()=>root.update(renderBlur({price:100.60,targets:space1Targets})));
  let now=1300;
  for(let i=0;i<360;i++){
   now+=33;
   jest.setSystemTime(5_000_000+now);
   frame(now);
  }
  // Nudge price slightly on space 1 so y1 also changes on the UI tick
  now+=33;
  jest.setSystemTime(5_000_000+now);
  act(()=>root.update(renderBlur({price:100.62,targets:space1Targets})));
  frame(now);
  now+=150;
  jest.setSystemTime(5_000_000+now);
  // Tick on space 1 (live[0]=false, live[1]=true, x1 and y1 both update, ladderSpace=1 -> y1.value, labelStage.space=1)
  act(()=>tick({timestamp:90_000+now,timeSincePreviousFrame:8}));
  // Repeat at exact same timestamp/price and run past 15 frames so wallLeadFrame%15===0 re-samples with unchanged lead
  for(let k=0;k<16;k++){
   act(()=>tick({timestamp:90_000+now,timeSincePreviousFrame:8}));
  }
  // Re-render to evaluate LadderGhostLayer animated style on space 1 (ladderSpace===1 -> y1.value)
  act(()=>root.update(renderBlur({price:100.62,targets:space1Targets})));
 });
});

describe('AltimeterChart capsule PnL, priceOptions, pixel ratios, and numeric boundary guards',()=>{
 it('formats PnL capsule with custom currency and muted zero tone',()=>{
  mount({
   price:100,
   priceOptions:{currency:'EUR'},
   position:{side:'long',breakEvenPrice:100,pnl:0,capsule:'pnl'},
  },true);
  frame(1000);
  const readout=root.root.findAllByType(NumberFlow)[0];
  expect(readout.props).toMatchObject({
   value:0,
   tone:'muted',
   options:{style:'currency',currency:'EUR',signDisplay:'exceptZero'},
  });
 });

 it('selects shadeScale for 1x and 3x displays',()=>{
  const pixelSpy=jest.spyOn(PixelRatio,'get');
  const pos={side:'long',breakEvenPrice:99,pnl:1};

  pixelSpy.mockReturnValue(3);
  mount({price:100,position:pos},true);
  frame(1000);
  act(()=>root.unmount());root=null;

  pixelSpy.mockReturnValue(1);
  mount({price:100,position:pos},true);
  frame(1000);
 });

 it('handles subnormal positive price (spacing===0)',()=>{
  // Subnormal positive finite price produces spacing===0 -> following=[], veil cover skips non-positive spacing and returns null
  mount({price:1e-322,targets:[{id:'t',price:1,label:'T'}]},true);
  frame(1000);
 });
});
