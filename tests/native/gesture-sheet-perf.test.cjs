/**
 * Deterministic React.Profiler, worklet, and resource-leak budgets for native GestureSheet:
 * verifies zero commits on sibling screens and GestureSheetHost's root View during sheet lifecycle,
 * zero HostLayers renders on closed modal re-renders, zero scroll handler rebuilds on inline onScroll,
 * zero Surface commits on unrelated HIGProvider changes, zero contentHeight writes in fixed-detent mode,
 * zero backdrop worklets when backdropOpacity=0, and zero leaked RAFs/listeners/layers across 10 cycles.
 */
const React=require('react');
const {create,act}=require('react-test-renderer');
const {BackHandler,Keyboard,Platform,ScrollView,Text:RNText,View:RNView}=require('react-native');

const mockPerf={
 shared:[],
 reaction:null,
 pan:null,
 scrollHandlerBuilds:0,
 animatedStyles:[],
};

jest.mock('react-native-reanimated',()=>{
 const React=require('react'),RN=require('react-native');
 const shared=initial=>{
  const ref=React.useRef(null);
  if(ref.current===null){
   let current=initial;
   const record={initial,writes:0,history:[]};
   const box={
    get value(){return current;},
    set value(next){record.writes++;record.history.push(next);current=next;},
    __record:record,
   };
   ref.current=box;
   mockPerf.shared.push(box);
  }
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
  useAnimatedStyle:(fn,deps)=>React.useMemo(()=>{mockPerf.animatedStyles.push(fn);return fn();},deps??[]),
  useAnimatedProps:(fn,deps)=>React.useMemo(()=>fn(),deps??[]),
  useAnimatedScrollHandler:(handler,deps)=>React.useMemo(()=>{mockPerf.scrollHandlerBuilds++;return handler;},deps??[handler]),
  useAnimatedReaction:(prepare,react)=>{mockPerf.reaction={prepare,react};},
  useAnimatedRef:()=>{
   const ref=React.useRef(null);
   if(ref.current===null){const set=node=>{set.current=node;};set.current=null;ref.current=set;}
   return ref.current;
  },
  scrollTo:jest.fn(),
  withTiming:(to,config,done)=>({timing:true,to,config,done}),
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
    mockPerf.pan=handlers;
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

const {GestureSheet,GestureSheetHost,GestureSheetScrollView}=require('../../packages/hig/native/src/gesture-sheet');
const {HIGProvider}=require('../../packages/hig/native/src/provider');

const h=React.createElement;
const ROWS=Array.from({length:200},(_,index)=>index);
const all=(view,id)=>view.findAll(node=>node.props.testID===id&&typeof node.type==='string');

let root,pendingRafs,nextRafId,previousReaction;

function resetPerf(){
 mockPerf.shared.length=0;
 mockPerf.reaction=null;
 mockPerf.pan=null;
 mockPerf.scrollHandlerBuilds=0;
 mockPerf.animatedStyles.length=0;
 pendingRafs=new Map();
 nextRafId=1;
 previousReaction=null;
}

function flushRafs(){
 const due=Array.from(pendingRafs.entries());
 pendingRafs.clear();
 act(()=>{for(const [,cb] of due)cb(0);});
}

function positionBox(){
 return mockPerf.shared.find(box=>box.__record.initial===100000);
}

function stepReaction(){
 if(!mockPerf.reaction)return;
 const next=mockPerf.reaction.prepare();
 mockPerf.reaction.react(next,previousReaction);
 previousReaction=next;
}

function stepFrame(){
 flushRafs();
 stepReaction();
}

function landPosition(){
 const box=positionBox();
 const travel=box.value;
 if(travel&&travel.timing){
  box.value=travel.to;
  act(()=>{travel.done?.(true);});
 }
}

beforeEach(()=>{
 resetPerf();
 jest.spyOn(global,'requestAnimationFrame').mockImplementation(cb=>{
  const id=nextRafId++;
  pendingRafs.set(id,cb);
  return id;
 });
 jest.spyOn(global,'cancelAnimationFrame').mockImplementation(id=>{
  pendingRafs.delete(id);
 });
});

afterEach(()=>{
 if(root)act(()=>root.unmount());
 root=null;
 pendingRafs.clear();
 jest.restoreAllMocks();
});

it('opening, updating, dragging, releasing, and closing a modal sheet commits a 200-row sibling screen 0 times and GestureSheetHost root View 0 times',()=>{
 const HOST_SENTINEL={opacity:1};
 const jsxRuntime=require('react/jsx-runtime');
 const origJsxs=jsxRuntime.jsxs;
 let hostRootViewRenders=0;
 jest.spyOn(jsxRuntime,'jsxs').mockImplementation((type,props,key)=>{
  if(type===RNView&&props&&Array.isArray(props.style)&&props.style.includes(HOST_SENTINEL))hostRootViewRenders++;
  return origJsxs(type,props,key);
 });

 const commits={screen:0};
 const onRender=id=>{commits[id]++;};
 function SiblingScreen(){
  return h(RNView,null,ROWS.map(index=>h(RNText,{key:index},`Row ${index}`)));
 }

 let setSheetState;
 function SheetController(){
  const [state,setState]=React.useState({open:false,label:'Initial'});
  setSheetState=setState;
  return h(GestureSheet,{
   testID:'sheet',
   open:state.open,
   onOpenChange:open=>setState(prev=>({...prev,open})),
   title:'Order',
   contentMode:'custom',
   snapPoints:['50%','90%'],
  },h(RNText,{testID:'sheet-label'},state.label));
 }

 act(()=>{
  root=create(h(HIGProvider,{reducedMotion:true},
   h(GestureSheetHost,{style:HOST_SENTINEL},
    h(React.Profiler,{id:'screen',onRender},h(SiblingScreen)),
    h(SheetController),
   ),
  ));
 });
 // Measure host once so modal opens with known room.
 const hostView=root.root.findAll(node=>typeof node.type==='string'&&typeof node.props.onLayout==='function')[0];
 act(()=>hostView.props.onLayout({nativeEvent:{layout:{height:800}}}));
 expect(commits.screen).toBe(1);
 expect(hostRootViewRenders).toBe(1);

 commits.screen=0;
 hostRootViewRenders=0;

 // 1) Open
 act(()=>setSheetState({open:true,label:'Initial'}));
 previousReaction=null;
 stepReaction();stepFrame();stepFrame();landPosition();
 expect(all(root.root,'sheet')).toHaveLength(1);

 // 2) Update modal content
 act(()=>setSheetState({open:true,label:'Updated'}));
 expect(root.root.findByProps({testID:'sheet-label'}).props.children).toBe('Updated');

 // 3) Drag & release
 act(()=>{
  mockPerf.pan.onStart();
  mockPerf.pan.onChange({translationY:80});
  mockPerf.pan.onEnd({velocityY:50},true);
  mockPerf.pan.onFinalize();
 });
 landPosition();

 // 4) Close & unmount modal layer
 act(()=>setSheetState({open:false,label:'Updated'}));
 stepReaction();stepFrame();stepFrame();landPosition();flushRafs();
 expect(all(root.root,'sheet')).toHaveLength(0);

 // Strict 0-commit budgets on sibling screen and GestureSheetHost root View across entire lifecycle.
 expect(commits.screen).toBe(0);
 expect(hostRootViewRenders).toBe(0);
});

it('re-rendering a closed modal sheet with fresh inline callbacks commits 0 HostLayers renders',()=>{
 const jsxRuntime=require('react/jsx-runtime');
 const origJsx=jsxRuntime.jsx;
 let hostLayersRenders=0;
 jest.spyOn(jsxRuntime,'jsx').mockImplementation((type,props,key)=>{
  if(type===jsxRuntime.Fragment)hostLayersRenders++;
  return origJsx(type,props,key);
 });

 let tickParent,setOpen;
 function Screen(){
  const [tick,setTick]=React.useState(0);
  const [open,set]=React.useState(false);
  tickParent=()=>setTick(n=>n+1);
  setOpen=set;
  return h(GestureSheet,{
   testID:'sheet',
   open,
   onOpenChange:()=>{},
   onDismiss:()=>{},
   onChange:()=>{},
   title:`Closed ${tick}`,
   snapPoints:['50%'],
  },h(RNText,null,String(tick)));
 }

 act(()=>{
  root=create(h(HIGProvider,{reducedMotion:true},h(GestureSheetHost,null,h(Screen))));
 });
 expect(hostLayersRenders).toBe(1);
 hostLayersRenders=0;

 // Re-render parent 10 times with fresh inline callbacks while modal sheet stays closed.
 for(let i=0;i<10;i++)act(()=>tickParent());
 expect(hostLayersRenders).toBe(0);
 expect(all(root.root,'sheet')).toHaveLength(0);

 // Sanity check: actually opening the modal sheet DOES render HostLayers once.
 act(()=>setOpen(true));
 expect(hostLayersRenders).toBe(1);
 expect(all(root.root,'sheet')).toHaveLength(1);
});

it('inline onScroll changes on GestureSheetScrollView cause 0 useAnimatedScrollHandler rebuilds',()=>{
 const seen=[];
 act(()=>{
  root=create(h(GestureSheetScrollView,{testID:'scroller',onScroll:e=>seen.push(['v0',e.nativeEvent.contentOffset.y])}));
 });
 expect(mockPerf.scrollHandlerBuilds).toBe(1);

 for(let i=1;i<=5;i++){
  const tag=`v${i}`;
  act(()=>{
   root.update(h(GestureSheetScrollView,{testID:'scroller',onScroll:e=>seen.push([tag,e.nativeEvent.contentOffset.y])}));
  });
 }
 expect(mockPerf.scrollHandlerBuilds).toBe(1);

 // Latest inline callback still receives events.
 const scroller=root.root.findByType(ScrollView);
 act(()=>scroller.props.onScroll({contentOffset:{y:42}}));
 expect(seen).toEqual([['v5',42]]);
});

it('unrelated HIGProvider prop changes (density, locale, feedback) cause 0 Surface commits',()=>{
 const safeArea=require('react-native-safe-area-context');
 const insetsSpy=jest.spyOn(safeArea,'useSafeAreaInsets');

 const commits={body:0};
 const StableBody=React.memo(function StableBody(){
  return h(RNText,{testID:'body'},'Body');
 });
 const StableSheetTree=React.memo(function StableSheetTree(){
  return h(GestureSheetHost,null,
   h(GestureSheet,{
    testID:'sheet',
    open:true,
    onOpenChange:()=>{},
    title:'Review',
    contentMode:'custom',
    snapPoints:['50%'],
   },h(React.Profiler,{id:'body',onRender:id=>{commits[id]++;}},h(StableBody))),
  );
 });

 const renderProvider=extra=>h(HIGProvider,{reducedMotion:true,...extra},h(StableSheetTree));
 act(()=>{root=create(renderProvider({density:'comfortable',locale:'en-US',feedback:{emit:()=>{}}}));});
 const hostView=root.root.findAll(node=>typeof node.type==='string'&&typeof node.props.onLayout==='function')[0];
 act(()=>hostView.props.onLayout({nativeEvent:{layout:{height:800}}}));
 act(()=>{all(root.root,'sheet')[0].props.onLayout({nativeEvent:{layout:{height:800}}});});

 expect(insetsSpy.mock.calls.length).toBeGreaterThan(0);
 insetsSpy.mockClear();
 commits.body=0;

 act(()=>{root.update(renderProvider({density:'compact',locale:'en-US',feedback:{emit:()=>{}}}));});
 act(()=>{root.update(renderProvider({density:'compact',locale:'fr-FR',feedback:{emit:()=>{}}}));});
 act(()=>{root.update(renderProvider({density:'comfortable',locale:'de-DE',feedback:{emit:jest.fn()}}));});

 expect(insetsSpy).toHaveBeenCalledTimes(0);
 expect(commits.body).toBe(0);
});

it('fixed-detent content layout changes cause 0 contentHeight writes',()=>{
 const renderFixed=label=>h(HIGProvider,{reducedMotion:true},
  h(GestureSheet,{
   testID:'sheet',
   open:true,
   presentation:'inline',
   contentMode:'custom',
   title:'Fixed',
   snapPoints:['50%','90%'],
   onOpenChange:()=>{},
  },h(RNText,null,label)),
 );

 act(()=>{root=create(renderFixed('A'));});
 act(()=>{all(root.root,'sheet')[0].props.onLayout({nativeEvent:{layout:{height:800}}});});

 // In fixed-detent mode the content box attaches no onLayout handler at all.
 const surface=all(root.root,'sheet-surface')[0];
 expect(surface.findAll(node=>typeof node.type==='string'&&typeof node.props.onLayout==='function')).toHaveLength(0);

 const writesBefore=mockPerf.shared.map(box=>box.__record.writes);
 act(()=>{root.update(renderFixed('B'));});
 act(()=>{root.update(renderFixed('C'));});
 const writesAfter=mockPerf.shared.map(box=>box.__record.writes);
 expect(writesAfter).toEqual(writesBefore);
});

it('backdropOpacity=0 registers 0 backdrop useAnimatedStyle worklets',()=>{
 act(()=>{
  root=create(h(HIGProvider,{reducedMotion:true},
   h(GestureSheet,{
    testID:'sheet',
    open:true,
    presentation:'inline',
    contentMode:'custom',
    title:'No Backdrop',
    snapPoints:['50%'],
    backdropOpacity:0,
    onOpenChange:()=>{},
   },h(RNText,null,'Pane')),
  ));
 });
 expect(all(root.root,'sheet-backdrop')).toHaveLength(0);
 expect(mockPerf.animatedStyles).toHaveLength(1);
 // Only the surface transform/visibility worklet is registered; zero backdrop-only opacity worklets exist.
 expect(mockPerf.animatedStyles.filter(fn=>'opacity' in fn()&&!('transform' in fn()))).toHaveLength(0);
});

it('10 open/close cycles leave 0 pending RAFs, 0 BackHandler/Keyboard listeners, and 0 host layers',()=>{
 jest.replaceProperty(Platform,'OS','ios');
 const activeBack=new Set();
 jest.spyOn(BackHandler,'addEventListener').mockImplementation((name,cb)=>{
  const token={name,cb};
  activeBack.add(token);
  return {remove:()=>{activeBack.delete(token);}};
 });
 const activeKeyboard=new Set();
 jest.spyOn(Keyboard,'addListener').mockImplementation((name,cb)=>{
  const token={name,cb};
  activeKeyboard.add(token);
  return {remove:()=>{activeKeyboard.delete(token);}};
 });

 let setOpen;
 function CycleController(){
  const [open,set]=React.useState(false);
  setOpen=set;
  return h(GestureSheet,{
   testID:'sheet',
   open,
   onOpenChange:set,
   title:'Cycle',
   contentMode:'custom',
   snapPoints:['50%'],
  },h(RNText,null,'Body'));
 }

 act(()=>{
  root=create(h(HIGProvider,{reducedMotion:true},
   h(GestureSheetHost,null,h(CycleController)),
  ));
 });
 const hostView=root.root.findAll(node=>typeof node.type==='string'&&typeof node.props.onLayout==='function')[0];
 act(()=>hostView.props.onLayout({nativeEvent:{layout:{height:800}}}));

 for(let cycle=0;cycle<10;cycle++){
  mockPerf.shared.length=0;
  previousReaction=null;
  act(()=>setOpen(true));
  expect(all(root.root,'sheet')).toHaveLength(1);
  stepReaction();
  stepFrame();
  stepFrame();
  landPosition();
  flushRafs();

  act(()=>setOpen(false));
  stepReaction();
  stepFrame();
  stepFrame();
  landPosition();
  flushRafs();
  expect(all(root.root,'sheet')).toHaveLength(0);
 }

 expect(pendingRafs.size).toBe(0);
 expect(activeBack.size).toBe(0);
 expect(activeKeyboard.size).toBe(0);
 expect(all(root.root,'sheet')).toHaveLength(0);
});
