const React=require('react');
const {create,act}=require('react-test-renderer');
const {AccessibilityInfo,Keyboard,Platform,ScrollView,Text:RNText,View}=require('react-native');

const mockSheet={values:[],reaction:null,pan:null,timings:[],styles:[],animatedProps:[]};
jest.mock('react-native-reanimated',()=>{
 const React=require('react'),RN=require('react-native');
 const shared=initial=>{
  const ref=React.useRef(null);
  if(ref.current===null){ref.current={value:initial,initial};mockSheet.values.push(ref.current);}
  return ref.current;
 };
 return {
  __esModule:true,
  default:{View:RN.View,ScrollView:RN.ScrollView},
  cancelAnimation:jest.fn(),
  Easing:{bezier:(...points)=>points},
  ReduceMotion:{Always:'always',System:'system'},
  runOnJS:fn=>fn,
  useSharedValue:shared,
  useDerivedValue:fn=>({get value(){return fn();}}),
  useAnimatedStyle:fn=>{mockSheet.styles.push(fn);return fn();},
  useAnimatedProps:fn=>{mockSheet.animatedProps.push(fn);return fn();},
  useAnimatedScrollHandler:handler=>handler,
  useAnimatedReaction:(prepare,react)=>{mockSheet.reaction={prepare,react};},
  useAnimatedRef:()=>{
   const ref=React.useRef(null);
   if(ref.current===null){const set=node=>{set.current=node;};set.current=null;ref.current=set;}
   return ref.current;
  },
  scrollTo:jest.fn(),
  withTiming:(to,config,done)=>{mockSheet.timings.push({to,config,done});return to;},
 };
});
jest.mock('react-native-gesture-handler',()=>{
 return {
  Gesture:{
   Pan:()=>{
    const handlers={};
    const gesture={
     activeOffsetY:()=>gesture,
     failOffsetX:()=>gesture,
     onStart:fn=>{handlers.onStart=fn;return gesture;},
     onChange:fn=>{handlers.onChange=fn;return gesture;},
     onEnd:fn=>{handlers.onEnd=fn;return gesture;},
     onFinalize:fn=>{handlers.onFinalize=fn;return gesture;},
    };
    mockSheet.pan=handlers;
    return gesture;
   },
   Native:()=>{
    const gesture={simultaneousWithExternalGesture:()=>gesture};
    return gesture;
   },
  },
  GestureDetector:({children})=>children,
 };
});

const {scrollerOwnsDrag}=require('../../packages/hig/native/src/gesture-sheet-model');
const {GestureSheet,GestureSheetHost,GestureSheetScrollView}=require('../../packages/hig/native/src/gesture-sheet');
const {HIGProvider}=require('../../packages/hig/native/src/provider');

const h=React.createElement;
let root,nextFrameId,frameQueue,previous;

function resetSheetMocks(){
 mockSheet.values.length=0;
 mockSheet.reaction=null;
 mockSheet.pan=null;
 mockSheet.timings.length=0;
 mockSheet.styles.length=0;
 mockSheet.animatedProps.length=0;
 nextFrameId=1;
 frameQueue=new Map();
 previous=null;
}

function flushFrames(){
 const due=Array.from(frameQueue.entries());
 frameQueue.clear();
 act(()=>{for(const [,cb] of due)cb(0);});
}

function react(){
 const next=mockSheet.reaction.prepare();
 mockSheet.reaction.react(next,previous);
 previous=next;
}

function stepFrame(){
 flushFrames();
 react();
}

const tree=(props,{host=true,provider={}}={})=>h(
 HIGProvider,
 {reducedMotion:false,...provider},
 host
  ?h(GestureSheetHost,null,h(GestureSheet,{testID:'sheet',title:'Review',snapPoints:['50%','90%'],onOpenChange:()=>{},...props},props.children??null))
  :h(GestureSheet,{testID:'sheet',title:'Review',snapPoints:['50%','90%'],onOpenChange:()=>{},...props},props.children??null)
);

const all=(view,id)=>view.findAll(node=>node.props.testID===id&&typeof node.type==='string');
const layoutRoom=(view,height=800)=>act(()=>{all(view,'sheet')[0].props.onLayout({nativeEvent:{layout:{height}}});});
const layoutContent=(view,height=300)=>{
 const surface=all(view,'sheet-surface')[0];
 const box=surface.findAll(node=>typeof node.type==='string'&&typeof node.props.onLayout==='function')[0];
 act(()=>{box.props.onLayout({nativeEvent:{layout:{height}}});});
};

beforeEach(()=>{
 resetSheetMocks();
 jest.spyOn(global,'requestAnimationFrame').mockImplementation(cb=>{
  const id=nextFrameId++;
  frameQueue.set(id,cb);
  return id;
 });
 jest.spyOn(global,'cancelAnimationFrame').mockImplementation(id=>{frameQueue.delete(id);});
});

afterEach(()=>{
 if(root)act(()=>root.unmount());
 root=null;
 frameQueue.clear();
 jest.restoreAllMocks();
});

describe('gesture-sheet-model scrollerOwnsDrag',()=>{
 it('covers every branch of scrollerOwnsDrag',()=>{
  // No scrollers
  expect(scrollerOwnsDrag(0,100,100,100,10,-5)).toBe(false);
  // Drag started below the top detent
  expect(scrollerOwnsDrag(1,101,100,100,10,-5)).toBe(false);
  // Started at top detent, pulling up (travel < 0)
  expect(scrollerOwnsDrag(1,100,100,100,0,-5)).toBe(true);
  // Started at top detent, pulling down with offset === 0
  expect(scrollerOwnsDrag(1,100,100,100,0,5)).toBe(false);
  // Started at top detent, pulling down with offset > 0 while resting at top
  expect(scrollerOwnsDrag(1,100,100,100.5,10,5)).toBe(true);
  // Started at top detent, pulling down with offset > 0 after sheet already moved down
  expect(scrollerOwnsDrag(1,100,100,102,10,5)).toBe(false);
 });
});

describe('GestureSheetScrollView worklet edge cases',()=>{
 it('skips non-finite offsets, works without onScroll listener, and reports scroll worklet errors',()=>{
  const errSpy=jest.spyOn(console,'error').mockImplementation(()=>{});
  act(()=>{root=create(h(GestureSheetScrollView,{testID:'s'}));});
  const scroller=root.root.findByType(ScrollView);
  // animatedProps callback executed on render
  expect(mockSheet.animatedProps.length).toBeGreaterThan(0);
  // Non-number and NaN offsets return early
  act(()=>scroller.props.onScroll({}));
  act(()=>scroller.props.onScroll({contentOffset:{y:NaN}}));
  // Valid positive offset with no onScroll prop (hasListener === false)
  act(()=>scroller.props.onScroll({contentOffset:{y:25}}));
  // Rapid scroll events with onScroll listener: throttle intermediate events within 32ms, deliver boundary crossings immediately
  let fakeNow=1000;
  const nowSpy=jest.spyOn(Date,'now').mockImplementation(()=>fakeNow);
  const onScroll=jest.fn();
  act(()=>{root.update(h(GestureSheetScrollView,{testID:'s',onScroll}));});
  const liveScroller=root.root.findByType(ScrollView);
  act(()=>liveScroller.props.onScroll({contentOffset:{y:40}})); // crosses y>0.5 -> delivered
  fakeNow+=10;
  act(()=>liveScroller.props.onScroll({contentOffset:{y:60}})); // <32ms & still >0.5 -> throttled
  expect(onScroll).toHaveBeenCalledTimes(1);
  fakeNow+=35;
  act(()=>liveScroller.props.onScroll({contentOffset:{y:80}})); // >=32ms -> delivered
  expect(onScroll).toHaveBeenCalledTimes(2);
  fakeNow+=5;
  act(()=>liveScroller.props.onScroll({contentOffset:{y:0}})); // crosses back to <=0.5 -> delivered immediately
  expect(onScroll).toHaveBeenCalledTimes(3);
  nowSpy.mockRestore();
  act(()=>{root.update(h(GestureSheetScrollView,{testID:'s'}));});
  expect(errSpy).not.toHaveBeenCalled();

  // Error with .message property
  const throwingObj={get contentOffset(){throw new Error('boom');}};
  act(()=>scroller.props.onScroll(throwingObj));
  expect(errSpy).toHaveBeenCalledWith('GestureSheetScrollView: a scroll event threw and was skipped: boom');

  // Non-Error thrown value without .message falls back to String(error)
  const throwingPrimitive={get contentOffset(){throw 'plain-failure';}};
  act(()=>scroller.props.onScroll(throwingPrimitive));
  expect(errSpy).toHaveBeenCalledWith('GestureSheetScrollView: a scroll event threw and was skipped: plain-failure');

  // Even if console.error throws, reporting does not throw out of the worklet
  errSpy.mockImplementation(()=>{throw new Error('log failed');});
  expect(()=>act(()=>scroller.props.onScroll(throwingObj))).not.toThrow();
 });
});

describe('GestureSheet validation, rendering, and focus paths',()=>{
 it('throws when snapPoints is undefined in fixed mode and renders closed modal without host as null',()=>{
  const errSpy=jest.spyOn(console,'error').mockImplementation(()=>{});
  expect(()=>act(()=>{root=create(h(HIGProvider,null,h(GestureSheet,{open:true,title:'Missing',onOpenChange:()=>{}})));})).toThrow('at least one snap point');
  errSpy.mockRestore();

  // Modal sheet without GestureSheetHost while open=false renders null
  act(()=>{root=create(tree({open:false,testID:undefined},{host:false}));});
  expect(root.toJSON()).toBeNull();
 });

 it('focuses heading/titleRef on iOS and Android, handles null handles, and supports undefined testID',()=>{
  const RN=require('react-native');
  const findSpy=jest.spyOn(RN,'findNodeHandle');
  const setFocusSpy=jest.spyOn(AccessibilityInfo,'setAccessibilityFocus').mockImplementation(()=>{});
  const sendEventSpy=jest.spyOn(AccessibilityInfo,'sendAccessibilityEvent').mockImplementation(()=>{});

  // 1) iOS default mode with testID=undefined, findNodeHandle returns null -> does not setAccessibilityFocus
  jest.replaceProperty(Platform,'OS','ios');
  findSpy.mockReturnValue(null);
  act(()=>{root=create(tree({open:true,testID:undefined,presentation:'inline'},{host:false}));});
  const roomNode=root.root.findAll(n=>typeof n.type==='string'&&typeof n.props.onLayout==='function')[0];
  act(()=>roomNode.props.onLayout({nativeEvent:{layout:{height:800}}}));
  // Duplicate layout with same height hits current===next branch in onRoom
  act(()=>roomNode.props.onLayout({nativeEvent:{layout:{height:800}}}));
  flushFrames();
  expect(findSpy).toHaveBeenCalled();
  expect(setFocusSpy).not.toHaveBeenCalled();

  // 2) iOS custom mode with titleRef -> focuses titleRef and skips hiddenTitle
  act(()=>root.unmount());root=null;
  resetSheetMocks();
  const titleRef=React.createRef();
  findSpy.mockReturnValue(77);
  act(()=>{
   root=create(tree({
    open:true,
    contentMode:'custom',
    titleRef,
    presentation:'inline',
    children:h(RNText,{ref:titleRef,testID:'custom-title'},'Custom Title'),
   }));
  });
  layoutRoom(root.root);
  // Hidden heading is omitted when titleRef is supplied
  expect(root.root.findAll(n=>n.props.accessibilityLabel==='Review')).toHaveLength(0);
  flushFrames();
  expect(setFocusSpy).toHaveBeenCalledWith(77);
  expect(sendEventSpy).not.toHaveBeenCalled();

  // 3) Android custom mode without titleRef -> falls back to heading.current and calls sendAccessibilityEvent
  act(()=>root.unmount());root=null;
  resetSheetMocks();
  setFocusSpy.mockClear();sendEventSpy.mockClear();
  jest.replaceProperty(Platform,'OS','android');
  findSpy.mockReturnValue(88);
  act(()=>{root=create(tree({open:true,contentMode:'custom',presentation:'inline',children:h(RNText,null,'Body')}));});
  layoutRoom(root.root);
  flushFrames();
  expect(setFocusSpy).toHaveBeenCalledWith(88);
  expect(sendEventSpy).toHaveBeenCalledWith(expect.anything(),'viewHoverEnter');
 });

 it('subscribes to iOS keyboardWillShow/Hide with explicit and fallback durations, and skips on Android',()=>{
  const listeners={};
  const removeShow=jest.fn(),removeHide=jest.fn();
  const addSpy=jest.spyOn(Keyboard,'addListener').mockImplementation((name,cb)=>{
   listeners[name]=cb;
   return {remove:name==='keyboardWillShow'?removeShow:removeHide};
  });

  jest.replaceProperty(Platform,'OS','ios');
  act(()=>{root=create(tree({open:true,presentation:'inline'}));});
  layoutRoom(root.root);
  expect(addSpy).toHaveBeenCalledWith('keyboardWillShow',expect.any(Function));
  expect(addSpy).toHaveBeenCalledWith('keyboardWillHide',expect.any(Function));

  act(()=>{
   listeners.keyboardWillShow({endCoordinates:{height:300},duration:180});
   listeners.keyboardWillShow({endCoordinates:{height:260},duration:0});
   listeners.keyboardWillHide({duration:120});
   listeners.keyboardWillHide({duration:0});
  });
  expect(mockSheet.timings.slice(-4)).toEqual([
   {to:300,config:{duration:180},done:undefined},
   {to:260,config:{duration:250},done:undefined},
   {to:0,config:{duration:120},done:undefined},
   {to:0,config:{duration:250},done:undefined},
  ]);

  act(()=>root.unmount());root=null;
  expect(removeShow).toHaveBeenCalled();
  expect(removeHide).toHaveBeenCalled();

  // Android skips keyboard listener setup
  addSpy.mockClear();
  jest.replaceProperty(Platform,'OS','android');
  act(()=>{root=create(tree({open:true,presentation:'inline'}));});
  expect(addSpy).not.toHaveBeenCalled();
 });
});

describe('GestureSheet dynamic sizing, reaction, and close lifecycles',()=>{
 it('handles pre-layout empty positions, dynamic sizing with/without ceiling, resize curve, and reducedMotion',()=>{
  const onChange=jest.fn();
  // Dynamic sizing in default contentMode (exercises styles.shrink on GestureSheetScrollView) without maxDynamicContentSize
  act(()=>{
   root=create(tree({
    open:true,
    enableDynamicSizing:true,
    snapPoints:undefined,
    presentation:'inline',
    onChange,
   },{provider:{reducedMotion:true}}));
  });
  // Before room layout: space === 0 -> positions === [], backdropStyle opacity === 0, reaction returns target:-1
  expect(mockSheet.reaction.prepare().target).toBe(-1);
  react();
  expect(mockSheet.styles.map(fn=>fn())).toEqual(expect.arrayContaining([{opacity:0}]));

  // After room layout, before content layout: contentHeight === 0 -> positions === [], reaction returns target:-1
  layoutRoom(root.root,800);
  expect(mockSheet.reaction.prepare().target).toBe(-1);
  react();

  // Content laid out at 300px (no ceiling -> capped by space=800)
  layoutContent(root.root,300);
  frameQueue.clear();
  react(); // primed=1 (waiting to open)
  // Trigger another reaction while primed===waiting (room changes to 700) to hit primed.value!==waiting false branch
  layoutRoom(root.root,700);
  react();
  stepFrame(); // frame 1
  stepFrame(); // frame 2 -> opens with ReduceMotion.Always
  const openTiming=mockSheet.timings.at(-1);
  expect(openTiming.to).toBe(400);
  expect(openTiming.config.reduceMotion).toBe('always');
  // Calling done(false) does not report settled
  act(()=>openTiming.done(false));
  expect(onChange).not.toHaveBeenCalled();
  // Calling done(true) reports settled once; a duplicate call is ignored
  act(()=>openTiming.done(true));
  act(()=>openTiming.done(true));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith(0);

  // Content grows to 450px -> same detent at new offset triggers resize curve (duration 270) with primed===0
  layoutContent(root.root,450);
  react();
  const resizeTiming=mockSheet.timings.at(-1);
  expect(resizeTiming.to).toBe(250);
  expect(resizeTiming.config.duration).toBe(270);

  // Re-evaluate styles after positions exist -> backdropStyle takes non-empty branch
  expect(mockSheet.styles.at(-1)()).toEqual({opacity:expect.any(Number)});

  // With maxDynamicContentSize ceiling active
  act(()=>{
   root.update(tree({
    open:true,
    enableDynamicSizing:true,
    snapPoints:undefined,
    maxDynamicContentSize:200,
    presentation:'inline',
    onChange,
   },{provider:{reducedMotion:true}}));
  });
  react();
  expect(mockSheet.timings.at(-1).to).toBe(500);
 });

 it('covers requestClose accepted vs declined, finishClose edge cases, and unmount while closeFrame pending',()=>{
  const onOpenChange=jest.fn();
  const onDismiss=jest.fn();
  const returnFocusRef=React.createRef();

  // 1) Inline sheet mounted closed: finishClose runs when !presented.current and returns early
  act(()=>{root=create(tree({open:false,presentation:'inline',onOpenChange,onDismiss}));});
  layoutRoom(root.root,800);
  frameQueue.clear();
  react(); // closes (target=800), primed=3
  stepFrame();
  stepFrame();
  const closedInit=mockSheet.timings.at(-1);
  expect(closedInit.to).toBe(800);
  // Cancelled close does nothing
  act(()=>closedInit.done(false));
  // Completed close schedules closeFrame; calling finishClose again before RAF cancels the prior frame
  act(()=>closedInit.done(true));
  act(()=>closedInit.done(true));
  flushFrames();
  expect(onDismiss).not.toHaveBeenCalled();

  // 2) Open the sheet, press backdrop to call requestClose while host declines (stays open=true)
  act(()=>{root.update(tree({open:true,presentation:'inline',onOpenChange,onDismiss,returnFocusRef}));});
  frameQueue.clear();
  react();
  stepFrame();
  stepFrame();
  act(()=>mockSheet.timings.at(-1).done(true));

  const pressBackdrop=()=>{
   const backdrop=all(root.root,'sheet-backdrop')[0];
   const pressable=backdrop.findAll(n=>typeof n.props.onPress==='function')[0];
   act(()=>pressable.props.onPress({}));
  };
  // Declined: stays open=true when requestClose's RAF fires -> resets requested.current=false
  pressBackdrop();
  expect(onOpenChange).toHaveBeenCalledTimes(1);
  flushFrames();
  // Can request close again now that requested was reset
  pressBackdrop();
  expect(onOpenChange).toHaveBeenCalledTimes(2);
  // Accepted: host sets open=false BEFORE requestClose's RAF fires -> latest.current.open is false
  act(()=>{root.update(tree({open:false,presentation:'inline',onOpenChange,onDismiss,returnFocusRef}));});
  flushFrames();

  // 3) Close animation finishes while host reopened (latest.current.open is true) -> increments kick & returns
  frameQueue.clear();
  react(); // starts close wait
  stepFrame();
  stepFrame();
  const closeTiming=mockSheet.timings.at(-1);
  act(()=>closeTiming.done(true)); // queues closeFrame
  act(()=>{root.update(tree({open:true,presentation:'inline',onOpenChange,onDismiss,returnFocusRef}));});
  flushFrames(); // latest.current.open is true -> kick.value += 1, does not dismiss
  expect(onDismiss).not.toHaveBeenCalled();

  // 4) Unmount while closeFrame is still pending -> cleanup cancels animation frame
  act(()=>{root.update(tree({open:false,presentation:'inline',onOpenChange,onDismiss,returnFocusRef}));});
  frameQueue.clear();
  react();
  stepFrame();
  stepFrame();
  act(()=>mockSheet.timings.at(-1).done(true)); // closeFrame.current !== null
  expect(frameQueue.size).toBeGreaterThan(0);
  act(()=>root.unmount());root=null;
  expect(frameQueue.size).toBe(0);
 });
});

describe('GestureSheet pan gesture worklets',()=>{
 it('handles pan before layout, scroller-owned drags, drag-to-snap, and drag-to-dismiss',()=>{
  const onOpenChange=jest.fn();
  const onChange=jest.fn();
  const onDismiss=jest.fn();

  // Mount open with GestureSheetScrollView inside (custom mode so we control the scroller directly)
  const renderSheet=(extra={},provider={})=>tree({
   open:true,
   presentation:'inline',
   contentMode:'custom',
   snapPoints:['50%','90%'],
   initialIndex:1, // start at top detent (90% -> position 80 in room 800)
   onOpenChange,
   onChange,
   onDismiss,
   children:h(GestureSheetScrollView,{testID:'inner-scroll'},h(RNText,null,'Item')),
   ...extra,
  },{provider});

  act(()=>{root=create(renderSheet());});
  // Pan before room layout: list.length === 0 returns early in onChange and onEnd
  act(()=>{
   mockSheet.pan.onStart();
   mockSheet.pan.onChange({translationY:30});
   mockSheet.pan.onEnd({velocityY:0});
   mockSheet.pan.onFinalize();
  });

  // Lay out room (800px): detents are [80 (90%), 400 (50%)]
  layoutRoom(root.root,800);
  frameQueue.clear();
  react();
  stepFrame();
  stepFrame();
  act(()=>mockSheet.timings.at(-1).done(true));
  expect(onChange).toHaveBeenCalledWith(1);

  const scroller=root.root.findByType(ScrollView);

  // 1) At top detent with scrollY=0, dragging up (translationY < 0): scrollerOwnsDrag=true, scrollY===0
  act(()=>{
   mockSheet.pan.onStart();
   mockSheet.pan.onChange({translationY:-20});
  });

  // 2) Scroll content down (scrollY=60), then drag down (translationY=15): scrollerOwnsDrag=true, scrollY>0 -> scrolled=true
  act(()=>scroller.props.onScroll({contentOffset:{y:60}}));
  act(()=>{
   mockSheet.pan.onStart();
   mockSheet.pan.onChange({translationY:15});
   mockSheet.pan.onEnd({velocityY:0});
   mockSheet.pan.onFinalize();
  });
  const snapTiming1=mockSheet.timings.at(-1);
  expect(snapTiming1.to).toBe(80);
  expect(snapTiming1.config.reduceMotion).toBe('system');
  // Cancelled snap does not call settled
  onChange.mockClear();
  act(()=>snapTiming1.done(false));
  expect(onChange).not.toHaveBeenCalled();

  // 3) Reset scrollY=0, drag down halfway to lower detent and release -> snaps to detent 0 (400)
  act(()=>scroller.props.onScroll({contentOffset:{y:0}}));
  act(()=>{
   mockSheet.pan.onStart();
   mockSheet.pan.onChange({translationY:300});
   mockSheet.pan.onEnd({velocityY:100});
   mockSheet.pan.onFinalize();
  });
  const snapTiming2=mockSheet.timings.at(-1);
  expect(snapTiming2.to).toBe(400);
  act(()=>snapTiming2.done(true));
  expect(onChange).toHaveBeenCalledWith(0);

  // 4) Switch to reducedMotion=true and fling downward to dismiss (target < 0)
  act(()=>{root.update(renderSheet({},{reducedMotion:true}));});
  act(()=>{
   mockSheet.pan.onStart();
   mockSheet.pan.onChange({translationY:350});
   mockSheet.pan.onEnd({velocityY:2500});
   mockSheet.pan.onFinalize();
  });
  const dismissTiming=mockSheet.timings.at(-1);
  expect(dismissTiming.to).toBe(800);
  expect(dismissTiming.config.reduceMotion).toBe('always');
  expect(onOpenChange).toHaveBeenCalledWith(false);

  // Host responds with open=false while closing.value is ALREADY true -> reaction hits `if(closes&&closing.value)return;`
  act(()=>{root.update(renderSheet({open:false},{reducedMotion:true}));});
  react();

  // Cancelled dismiss timing does not call finishClose
  act(()=>dismissTiming.done(false));
  flushFrames();
  expect(onDismiss).not.toHaveBeenCalled();

  // Completed dismiss timing calls finishClose -> onDismiss
  act(()=>dismissTiming.done(true));
  flushFrames();
  expect(onDismiss).toHaveBeenCalledTimes(1);

  // Settled called after sheet is closed returns early (!latest.current.open)
  onChange.mockClear();
  act(()=>snapTiming2.done(true));
  expect(onChange).not.toHaveBeenCalled();
 });

 it('handles mid-drag programmatic close, cancelled gestures, multi-scroller swap, closed iOS keyboard gating, and scrollEnabled=false',()=>{
  const onOpenChange=jest.fn(),onChange=jest.fn(),onDismiss=jest.fn();
  const renderTwo=(extra={})=>tree({
   open:true,
   presentation:'inline',
   contentMode:'custom',
   snapPoints:['50%','90%'],
   initialIndex:1,
   onOpenChange,
   onChange,
   onDismiss,
   ...extra,
  });

  // 1) Multi-scroller swap: unmounting one scroller while another stays mounted keeps scrollY intact
  act(()=>{
   root=create(renderTwo({
    children:h(React.Fragment,null,
     h(GestureSheetScrollView,{testID:'scroll-a'},h(RNText,null,'A')),
     h(GestureSheetScrollView,{testID:'scroll-b'},h(RNText,null,'B')),
    ),
   }));
  });
  layoutRoom(root.root,800);
  frameQueue.clear();react();stepFrame();stepFrame();act(()=>mockSheet.timings.at(-1).done(true));
  const scrollers=root.root.findAllByType(ScrollView);
  act(()=>scrollers[0].props.onScroll({contentOffset:{y:50}}));
  // Unmount scroll-b while scroll-a stays mounted -> scrollerCount goes 2 -> 1 (non-zero branch)
  act(()=>{
   root.update(renderTwo({
    children:h(GestureSheetScrollView,{testID:'scroll-a'},h(RNText,null,'A')),
   }));
  });

  // 2) Cancelled gesture (success === false) returns to current detent (1 -> offset 80) instead of dismissing
  act(()=>{
   mockSheet.pan.onStart();
   mockSheet.pan.onChange({translationY:350});
   mockSheet.pan.onEnd({velocityY:2500},false);
   mockSheet.pan.onFinalize();
  });
  expect(mockSheet.timings.at(-1).to).toBe(80);
  expect(onOpenChange).not.toHaveBeenCalled();

  // 3) Programmatic close mid-drag (!shown.value in pan.onEnd): animates to space and calls finishClose without requestClose
  act(()=>{
   mockSheet.pan.onStart();
   mockSheet.pan.onChange({translationY:120});
  });
  act(()=>{root.update(renderTwo({open:false,children:h(GestureSheetScrollView,{testID:'scroll-a'},h(RNText,null,'A'))}));});
  // Reaction while dragging returns early
  react();
  act(()=>{
   mockSheet.pan.onEnd({velocityY:0},true);
   mockSheet.pan.onFinalize();
  });
  const midDragClose=mockSheet.timings.at(-1);
  expect(midDragClose.to).toBe(800);
  expect(onOpenChange).not.toHaveBeenCalled();
  // Cancelled mid-drag close timing does not dismiss
  act(()=>midDragClose.done(false));
  flushFrames();
  expect(onDismiss).not.toHaveBeenCalled();
  // Completed mid-drag close timing calls finishClose -> onDismiss
  act(()=>midDragClose.done(true));
  flushFrames();
  expect(onDismiss).toHaveBeenCalledTimes(1);

  // 4) Closed inline sheet on iOS does not attach Keyboard listeners until open becomes true
  act(()=>root.unmount());root=null;resetSheetMocks();
  const removeShow=jest.fn(),removeHide=jest.fn();
  const addKeyboard=jest.spyOn(Keyboard,'addListener').mockImplementation(name=>({remove:name==='keyboardWillShow'?removeShow:removeHide}));
  jest.replaceProperty(Platform,'OS','ios');
  act(()=>{root=create(tree({open:false,presentation:'inline'}));});
  expect(addKeyboard).not.toHaveBeenCalled();
  act(()=>{root.update(tree({open:true,presentation:'inline'}));});
  expect(addKeyboard).toHaveBeenCalledTimes(2);
  act(()=>{root.update(tree({open:false,presentation:'inline'}));});
  expect(removeShow).toHaveBeenCalledTimes(1);
  expect(removeHide).toHaveBeenCalledTimes(1);

  // 5) GestureSheetScrollView scrollEnabled={false} and stale captured onScroll after prop removal
  act(()=>root.unmount());root=null;resetSheetMocks();
  const onScroll=jest.fn();
  act(()=>{root=create(h(GestureSheetScrollView,{scrollEnabled:false,onScroll}));});
  expect(mockSheet.animatedProps.at(-1)()).toEqual({scrollEnabled:false});
  const capturedScroll=root.root.findByType(ScrollView).props.onScroll;
  act(()=>{root.update(h(GestureSheetScrollView,{scrollEnabled:true}));});
  // Simulate an in-flight UI-thread scroll event arriving after onScroll was removed
  expect(()=>act(()=>capturedScroll({contentOffset:{y:20}}))).not.toThrow();
  expect(onScroll).not.toHaveBeenCalled();
 });
});

describe('backdrop-blur-view and sheet-header-glow coverage',()=>{
 it('covers BackdropBlur native paths (unavailable, Android missing peer, iOS available)',()=>{
  // 1) View manager unavailable -> returns null
  jest.isolateModules(()=>{
   const IsoReact=require('react');
   const {create:isoCreate,act:isoAct}=require('react-test-renderer');
   const rn=require('react-native');
   const origHasConfig=rn.UIManager.hasViewManagerConfig;
   rn.UIManager.hasViewManagerConfig=jest.fn(()=>false);
   try{
    const {BackdropBlur}=require('../../packages/hig/native/src/backdrop-blur-view');
    let isoRoot;
    isoAct(()=>{isoRoot=isoCreate(IsoReact.createElement(BackdropBlur));});
    expect(isoRoot.toJSON()).toBeNull();
    isoAct(()=>isoRoot.unmount());
   }finally{
    rn.UIManager.hasViewManagerConfig=origHasConfig;
   }
  });

  // 2) Android view manager present, optional peer throws
  jest.isolateModules(()=>{
   const IsoReact=require('react');
   const {create:isoCreate,act:isoAct}=require('react-test-renderer');
   const rn=require('react-native');
   const osDesc=Object.getOwnPropertyDescriptor(rn.Platform,'OS');
   const origHasConfig=rn.UIManager.hasViewManagerConfig;
   Object.defineProperty(rn.Platform,'OS',{value:'android',configurable:true});
   rn.UIManager.hasViewManagerConfig=jest.fn(()=>true);
   jest.doMock('@react-native-community/blur',()=>{throw new Error('not installed');},{virtual:true});
   try{
    const {BackdropBlur}=require('../../packages/hig/native/src/backdrop-blur-view');
    let isoRoot;
    isoAct(()=>{isoRoot=isoCreate(IsoReact.createElement(BackdropBlur));});
    expect(isoRoot.toJSON()).toBeNull();
    isoAct(()=>isoRoot.unmount());
   }finally{
    Object.defineProperty(rn.Platform,'OS',osDesc);
    rn.UIManager.hasViewManagerConfig=origHasConfig;
    jest.dontMock('@react-native-community/blur');
   }
  });

  // 3) iOS view manager and peer available -> renders BlurView
  jest.isolateModules(()=>{
   const IsoReact=require('react');
   const {create:isoCreate,act:isoAct}=require('react-test-renderer');
   const rn=require('react-native');
   const MockBlurView=props=>IsoReact.createElement(rn.View,{testID:'mock-blur',...props});
   const osDesc=Object.getOwnPropertyDescriptor(rn.Platform,'OS');
   const origHasConfig=rn.UIManager.hasViewManagerConfig;
   Object.defineProperty(rn.Platform,'OS',{value:'ios',configurable:true});
   rn.UIManager.hasViewManagerConfig=jest.fn(()=>true);
   jest.doMock('@react-native-community/blur',()=>({BlurView:MockBlurView}),{virtual:true});
   try{
    const {BackdropBlur}=require('../../packages/hig/native/src/backdrop-blur-view');
    let isoRoot;
    isoAct(()=>{isoRoot=isoCreate(IsoReact.createElement(BackdropBlur));});
    expect(isoRoot.root.findByProps({testID:'mock-blur'}).props).toMatchObject({blurType:'dark',blurAmount:20});
    isoAct(()=>isoRoot.unmount());
   }finally{
    Object.defineProperty(rn.Platform,'OS',osDesc);
    rn.UIManager.hasViewManagerConfig=origHasConfig;
    jest.dontMock('@react-native-community/blur');
   }
  });
 });

 it('covers BackdropBlur web paths (no matchMedia, reduced false, reduced true)',()=>{
  const {BackdropBlur:WebBackdropBlur}=require('../../packages/hig/native/src/backdrop-blur-view.web.tsx');
  const desc=Object.getOwnPropertyDescriptor(global,'matchMedia');
  try{
   delete global.matchMedia;
   act(()=>{root=create(h(WebBackdropBlur));});
   expect(root.toJSON()).not.toBeNull();
   act(()=>root.unmount());root=null;

   global.matchMedia=jest.fn(()=>({matches:false}));
   act(()=>{root=create(h(WebBackdropBlur));});
   expect(root.toJSON()).not.toBeNull();
   act(()=>root.unmount());root=null;

   global.matchMedia=jest.fn(()=>({matches:true}));
   act(()=>{root=create(h(WebBackdropBlur));});
   expect(root.toJSON()).toBeNull();
  }finally{
   if(desc)Object.defineProperty(global,'matchMedia',desc);
   else delete global.matchMedia;
  }
 });

 it('covers SheetHeaderScrim unique gradient IDs, useBlockHorizontalInset, and sheetGripStyle',()=>{
  const {LinearGradient,Rect}=require('react-native-svg');
  const {GestureSheetHeaderContext,SheetHeaderScrim,sheetGripStyle,useBlockHorizontalInset}=require('../../packages/hig/native/src/sheet-header-glow');
  expect(sheetGripStyle('#00ff3f').backgroundColor).toBe('#00ff3f');
  const insets=[];
  function InsetProbe(){insets.push(useBlockHorizontalInset());return null;}
  act(()=>{
   root=create(h(React.Fragment,null,
    h(InsetProbe),
    h(GestureSheetHeaderContext.Provider,{value:'default'},h(InsetProbe)),
    h(SheetHeaderScrim,{backdrop:'#0a0a0a'}),
    h(SheetHeaderScrim,{backdrop:'#111111'}),
   ));
  });
  expect(insets).toEqual([8,0]);
  const gradients=root.root.findAllByType(LinearGradient);
  const rects=root.root.findAllByType(Rect);
  expect(gradients).toHaveLength(2);
  expect(gradients[0].props.id).not.toBe(gradients[1].props.id);
  expect(rects[0].props.fill).toBe(`url(#${gradients[0].props.id})`);
  expect(rects[1].props.fill).toBe(`url(#${gradients[1].props.id})`);
 });

 it('toggles Android hardware texture only while traveling and hides parked closed inline sheets with opacity 0',()=>{
  jest.replaceProperty(Platform,'OS','android');
  act(()=>{
   root=create(tree({open:false,presentation:'inline',snapPoints:['50%']}));
  });
  layoutRoom(root.root,800);
  // Parked closed inline sheet starts off-screen with opacity 0 and hardware layer off.
  expect(all(root.root,'sheet-surface')[0].props.renderToHardwareTextureAndroid).toBe(false);
  expect(mockSheet.styles[0]().opacity).toBe(0);

  // Open on Android -> travels with renderToHardwareTextureAndroid=true, then releases it once settled.
  act(()=>{root.update(tree({open:true,presentation:'inline',snapPoints:['50%']}));});
  frameQueue.clear();
  act(()=>{
   react();
   stepFrame();
   stepFrame();
  });
  expect(all(root.root,'sheet-surface')[0].props.renderToHardwareTextureAndroid).toBe(true);
  expect(mockSheet.styles[0]().opacity).toBe(1);
  // Duplicate in-flight trigger (pan start while already in flight) hits inFlightRef.current===next fast path.
  act(()=>mockSheet.pan.onStart());
  expect(all(root.root,'sheet-surface')[0].props.renderToHardwareTextureAndroid).toBe(true);
  const openTiming=mockSheet.timings.at(-1);
  act(()=>openTiming.done(true));
  expect(all(root.root,'sheet-surface')[0].props.renderToHardwareTextureAndroid).toBe(false);
 });
});
