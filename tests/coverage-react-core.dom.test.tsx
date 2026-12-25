// @vitest-environment jsdom
import React,{useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {NumberFlow} from '../packages/hig/react/src/animated-number';
import {NumberFlowEngine,numberFlowBlurFrames,numberFlowWebMotion} from '../packages/hig/react/src/animated-number-flow';
import {AssetBalanceRow} from '../packages/hig/react/src/asset-balance-row';
import {BarPnl} from '../packages/hig/react/src/bar-pnl';
import {BrandMark,CheckIcon} from '../packages/hig/react/src/brand';
import {Button} from '../packages/hig/react/src/button';
import {Confetti,confetti} from '../packages/hig/react/src/confetti';
import {HorizontalAddress,List,Metric,NumberReadout,Row,Table} from '../packages/hig/react/src/data';
import {AlertDialog,Dialog} from '../packages/hig/react/src/dialog';
import {Label,SearchInput,TextArea} from '../packages/hig/react/src/field';
import {ListGroup,ListRow} from '../packages/hig/react/src/list-group';
import {Menu} from '../packages/hig/react/src/menu';
import {Breadcrumb,Navigation,Pagination,Search,Tabs} from '../packages/hig/react/src/navigation';
import {HIGProvider,PressDecoration,useControllable} from '../packages/hig/react/src/provider';
import {RowWindow} from '../packages/hig/react/src/row-window';
import {Select} from '../packages/hig/react/src/select';
import {SelectWindow} from '../packages/hig/react/src/select-window';
import {Filter,SegmentedControl} from '../packages/hig/react/src/selection';
import {Slider} from '../packages/hig/react/src/slider';
import {Alert,Progress,Skeleton,Spinner,StatusIndicator,Toast,ToastAction,ToastNotice} from '../packages/hig/react/src/status';
import {Inline,Separator} from '../packages/hig/react/src/surface';
import {Tooltip} from '../packages/hig/react/src/tooltip';
import {WalletAddress} from '../packages/hig/react/src/wallet-address';
import {resolveNumberFlowTimings} from '@bloxwap/hig/contracts/number-flow';

const restore:(()=>void)[]=[];
function setProp(target:object,key:PropertyKey,value:unknown){
 const had=Object.prototype.hasOwnProperty.call(target,key);
 const desc=Object.getOwnPropertyDescriptor(target,key);
 Object.defineProperty(target,key,{configurable:true,writable:true,value});
 restore.push(()=>{
  if(had&&desc)Object.defineProperty(target,key,desc);
  else delete (target as Record<PropertyKey,unknown>)[key];
 });
}

afterEach(()=>{
 confetti.reset();
 cleanup();
 for(const undo of restore.splice(0).reverse())undo();
 vi.useRealTimers();
 vi.unstubAllGlobals();
 vi.restoreAllMocks();
});

describe('Brand, Surface, Tooltip, Slider, Button, AssetBalanceRow, BarPnl, Data, Field, ListGroup, WalletAddress',()=>{
 it('renders BrandMark, CheckIcon, Inline, Separator, Tooltip, Slider and keyboard Button feedback',()=>{
  const emit=vi.fn();
  render(
   <HIGProvider feedback={{emit}}>
    <BrandMark/>
    <BrandMark size={48} label='Bloxwap'/>
    <CheckIcon/>
    <Inline>A</Inline>
    <Inline className='extra'>B</Inline>
    <Separator/>
    <Separator className='line'/>
    <Tooltip content='Hint'><button type='button'>TipTarget</button></Tooltip>
    <Slider label='Fixed' min={10} max={10}/>
    <Button>KeyboardBtn</Button>
   </HIGProvider>,
  );
  expect(screen.getByRole('img',{name:'Bloxwap'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'KeyboardBtn'}),{detail:0});
  expect(emit).toHaveBeenCalledWith(expect.objectContaining({origin:'keyboard'}));
 });

 it('covers AssetBalanceRow, BarPnl NaN, Data helpers, Field controls, ListGroup and WalletAddress',async()=>{
  const copy=vi.fn();
  const refSeen:(HTMLInputElement|null)[]=[];
  const cbRef=(el:HTMLInputElement|null)=>{refSeen.push(el);};
  const onSelect=vi.fn(),onToggle=vi.fn();
  const view=render(
   <HIGProvider>
    <AssetBalanceRow name='Bitcoin' symbol='BTC' value={100} className='custom-row' onSelect={onSelect} trailingInteractive trailing={<button type='button'>Act</button>}/>
    <BarPnl entry={Number.NaN} labels={{liquidation:'Liq',mark:'Mark',entry:'Entry'}}/>
    <NumberReadout value={12} label='Price'/>
    <HorizontalAddress address='0x1234567890abcdef1234567890abcdef12345678' className='addr-extra'/>
    <Metric label='TVL' value='$1M'/>
    <Row>R1</Row>
    <Row className='r2'>R2</Row>
    <List items={[]} keyFor={(x:string)=>x} render={x=>x}/>
    <List items={[]} keyFor={(x:string)=>x} render={x=>x} empty='Custom empty'/>
    <Table caption='T' rows={[{id:'1'}]} keyFor={r=>r.id} columns={[{key:'a',label:'ColA',render:r=>r.id,onSort:()=>{}}]}/>
    <Label htmlFor='ta'>Notes</Label>
    <TextArea id='ta' required disabled aria-describedby='ext'/>
    <SearchInput value='abc' readOnly onClear={copy} ref={cbRef}/>
    <ListGroup>{'plain text row'}</ListGroup>
    <ListRow label='Styled' className='lr-extra'/>
    <ListRow label='BusySwitch' defaultChecked busy onCheckedChange={onToggle}/>
    <ListRow label='PreventedSwitch' defaultChecked onClick={e=>e.preventDefault()} onCheckedChange={onToggle}/>
    <WalletAddress address='0x1234567890abcdef1234567890abcdef12345678' orientation='vertical' className='wa-extra'/>
   </HIGProvider>,
  );
  expect(screen.getByText('TVL')).toBeTruthy();
  expect(screen.getByText('Custom empty')).toBeTruthy();
  // Fire change on busy switch input (blocked by !busy guard).
  const busySwitch=screen.getByRole('switch',{name:'BusySwitch'});
  fireEvent.click(busySwitch);
  // Click prevented switch row (blocked by !event.defaultPrevented).
  fireEvent.click(screen.getByText('PreventedSwitch'));
  expect(onToggle).not.toHaveBeenCalled();

  // Also test List empty with provider messages.noItems override.
  view.rerender(<HIGProvider messages={{noItems:'Aucun'}}><List items={[]} keyFor={(x:string)=>x} render={x=>x}/></HIGProvider>);
  expect(screen.getByText('Aucun')).toBeTruthy();
  // Unmounting SearchInput calls callback ref with null.
  expect(refSeen).toContain(null);
  view.unmount();

  // WalletAddress rejected copy after unmount exercises catch `if (current())` false branch.
  let rejectCopy!:()=>void;
  const wa=render(
   <WalletAddress
    address='0x1234567890abcdef1234567890abcdef12345678'
    onCopy={()=>new Promise<void>((_res,rej)=>{rejectCopy=()=>rej(new Error('denied'));})}
   />,
  );
  fireEvent.click(screen.getByRole('button'));
  await Promise.resolve();
  wa.unmount();
  rejectCopy();
  await Promise.resolve();
  await Promise.resolve();
 });
});

describe('Dialog, AlertDialog, Menu, Provider, Selection and Status coverage',()=>{
 it('covers Dialog app-modal motion, AlertDialog outside-pointer prevent and cancel messages',()=>{
  vi.useFakeTimers();
  const outside=vi.fn();
  const d1=render(
   <HIGProvider reducedMotion={false}>
    <Dialog open onOpenChange={()=>{}} title='AppModal' contentProps={{className:'hig-app-modal',onPointerDownOutside:outside}}>Body</Dialog>
   </HIGProvider>,
  );
  expect(screen.getByRole('dialog').getAttribute('data-modal-motion')).toBe('full');
  act(()=>{vi.runOnlyPendingTimers();});
  fireEvent.pointerDown(document.body);
  expect(outside).toHaveBeenCalledTimes(1);
  d1.rerender(
   <HIGProvider reducedMotion>
    <Dialog open onOpenChange={()=>{}} title='AppModal' contentProps={{className:'hig-app-modal'}}>Body</Dialog>
   </HIGProvider>,
  );
  expect(screen.getByRole('dialog').getAttribute('data-modal-motion')).toBe('reduced');
  d1.unmount();

  const alertOutside=vi.fn();
  const a1=render(
   <HIGProvider>
    <AlertDialog open onOpenChange={()=>{}} title='Confirm' contentProps={{onPointerDownOutside:alertOutside}}>Sure?</AlertDialog>
   </HIGProvider>,
  );
  act(()=>{vi.runOnlyPendingTimers();});
  fireEvent.pointerDown(document.body);
  expect(alertOutside).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button',{name:'Cancel'})).toBeTruthy();
  a1.rerender(
   <HIGProvider messages={{cancel:'Annuler'}}>
    <AlertDialog open onOpenChange={()=>{}} title='Confirm'>Sure?</AlertDialog>
   </HIGProvider>,
  );
  expect(screen.getByRole('button',{name:'Annuler'})).toBeTruthy();
  a1.rerender(
   <HIGProvider>
    <AlertDialog open onOpenChange={()=>{}} title='Confirm' cancelLabel='Nope'>Sure?</AlertDialog>
   </HIGProvider>,
  );
  expect(screen.getByRole('button',{name:'Nope'})).toBeTruthy();
  a1.unmount();
 });

 it('covers Menu keyboard origin and disabled selection',async()=>{
  const user=userEvent.setup();
  const picked=vi.fn();
  const emit=vi.fn();
  render(
   <HIGProvider feedback={{emit}}>
    <Menu label='Actions' items={[{label:'First',onSelect:picked},{label:'Blocked',disabled:true,onSelect:vi.fn()}]}/>
   </HIGProvider>,
  );
  await user.click(screen.getByRole('button',{name:'Actions'}));
  const item=screen.getByRole('menuitem',{name:'First'});
  fireEvent.keyDown(item,{key:'Enter'});
  await user.keyboard('{Enter}');
  expect(picked).toHaveBeenCalled();
  expect(emit).toHaveBeenCalledWith(expect.objectContaining({origin:'keyboard'}));
 });

 it('covers Provider null pressDecoration input, single marketColors and production useControllable',()=>{
  function Probe({value}:{value?:string}){
   const [v]=useControllable(value,'init');
   return <span>{v}</span>;
  }
  function NullInputPress(){
   const ref=useRef<HTMLInputElement|null>(null);
   return <div><PressDecoration kind='switch' input={ref}/></div>;
  }
  const view=render(
   <HIGProvider marketColors={{up:'#00ff00'}} pressDecoration={()=><button type='button'>Deco</button>}>
    <NullInputPress/>
   </HIGProvider>,
  );
  // Clicking Deco with null input ref returns cleanly without throwing.
  fireEvent.click(screen.getByRole('button',{name:'Deco'}));
  view.rerender(<HIGProvider marketColors={{down:'#ff0000'}}><span>D</span></HIGProvider>);

  const prevEnv=process.env.NODE_ENV;
  process.env.NODE_ENV='production';
  try{
   const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
   const p=render(<Probe value='a'/>);
   p.rerender(<Probe value={undefined}/>);
   expect(warn).not.toHaveBeenCalled();
   p.unmount();
  }finally{
   process.env.NODE_ENV=prevEnv;
  }
 });

 it('covers disabled SegmentedControl and Filter onChange guards',()=>{
  const onSeg=vi.fn(),onFilt=vi.fn();
  render(
   <>
    <SegmentedControl disabled label='Seg' options={[{value:'a',label:'A'},{value:'b',label:'B'}]} defaultValue='a' onValueChange={onSeg}/>
    <Filter disabled label='Filt' options={[{value:'a',label:'A'},{value:'b',label:'B'}]} defaultValue='a' onValueChange={onFilt}/>
   </>,
  );
  // Programmatically toggle disabled radio inputs to exercise the defensive !blocked guard in onChange.
  const segB=screen.getAllByRole('radio',{name:'B'})[0] as HTMLInputElement;
  const filtB=screen.getAllByRole('radio',{name:'B'})[1] as HTMLInputElement;
  segB.disabled=false;filtB.disabled=false;
  fireEvent.click(segB);
  fireEvent.click(filtB);
  expect(onSeg).not.toHaveBeenCalled();
  expect(onFilt).not.toHaveBeenCalled();
 });

 it('covers Alert, ToastNotice, Toast, Progress, Spinner, Skeleton and StatusIndicator',()=>{
  vi.useFakeTimers();
  const dismiss=vi.fn();
  const view=render(
   <HIGProvider>
    <Alert title='Info'>Normal</Alert>
    <Alert title='Quiet' announce={false} action={<button type='button'>Fix</button>}>Details</Alert>
    <ToastNotice message='Stacked both' severity={'unknown' as 'info'} layout='stacked' action={<ToastAction icon={<span>!</span>}>Primary</ToastAction>} secondaryAction={<ToastAction>Secondary</ToastAction>}/>
    <ToastNotice message='Stacked second only' layout='stacked' secondaryAction={<ToastAction>OnlySecond</ToastAction>}/>
    <ToastNotice message='Stacked none' layout='stacked'/>
    <Progress label='Upload'/>
    <Progress label='Download' value={40} max={100}/>
    <Spinner/>
    <Skeleton/>
    <Skeleton label='Custom skeleton'/>
    <StatusIndicator label='API' state='online'/>
    <StatusIndicator label='Feed' state='offline'/>
    <StatusIndicator label='Quote' state='stale'/>
    <StatusIndicator label='Other' state={'custom' as 'online'}/>
   </HIGProvider>,
  );
  view.rerender(
   <HIGProvider messages={{loading:'Chargement',loadingContent:'Chargement…',statusOnline:'En ligne',statusOffline:'Hors ligne',statusStale:'Obsolète'}}>
    <Spinner/>
    <Skeleton/>
    <StatusIndicator label='API' state='online'/>
    <StatusIndicator label='Feed' state='offline'/>
    <StatusIndicator label='Quote' state='stale'/>
   </HIGProvider>,
  );
  view.unmount();

  // Dedicated Toast instance so pending.current persists across rerenders within 25ms.
  const toast=render(<Toast notices={[{id:'e1',message:'Boom',severity:'error'}]} onDismiss={dismiss}/>);
  // Error 'e1' stays unchanged while info 'i1' arrives -> some() returns true, keeps pending error.
  toast.rerender(<Toast notices={[{id:'e1',message:'Boom',severity:'error'},{id:'i1',message:'Saved',severity:'info'}]} onDismiss={dismiss}/>);
  // Update 'e1' message before timer fires -> pending error no longer matches (some() returns false).
  toast.rerender(<Toast notices={[{id:'e1',message:'Boom2',severity:'error'},{id:'i1',message:'Saved',severity:'info'}]} onDismiss={dismiss}/>);
  // Remove all notices before 25ms timer fires -> timer skips announcement.
  toast.rerender(<Toast notices={[]} onDismiss={dismiss}/>);
  act(()=>{vi.advanceTimersByTime(30);});
  // Trigger another notice then unmount before timer fires to exercise cleanup clearTimeout.
  toast.rerender(<Toast notices={[{id:'e2',message:'Later',severity:'info'}]} onDismiss={dismiss}/>);
  toast.unmount();
 });
});

describe('Navigation coverage',()=>{
 it('covers Tabs focusable scanner, MutationObserver, disabled tablist, Breadcrumb, compact Navigation, Pagination and Search',()=>{
  const onPage=vi.fn(),onQuery=vi.fn();
  const moCbs:MutationCallback[]=[];
  const OrigMO=window.MutationObserver;
  class FakeMO{
   constructor(cb:MutationCallback){moCbs.push(cb);}
   observe(){}
   disconnect(){}
  }
  vi.stubGlobal('MutationObserver',FakeMO);

  const tabs=render(
   <Tabs
    label='Docs'
    items={[
     {value:'btn',label:'Btn',content:<><span hidden>H</span><span aria-hidden='true'>A</span>{'   '}<button type='button'>Go</button></>},
     {value:'img',label:'Img',content:<img alt='x' src='x'/>},
     {value:'empty',label:'Empty',content:null},
    ]}
   />,
  );
  const panel=screen.getByRole('tabpanel');
  expect(panel.hasAttribute('tabindex')).toBe(false);

  // MutationObserver: record only changing panel tabindex returns early; content change restores tabIndex=0.
  act(()=>{moCbs.at(-1)?.([{target:panel,attributeName:'tabindex'} as unknown as MutationRecord],{} as MutationObserver);});
  expect(panel.hasAttribute('tabindex')).toBe(false);
  panel.replaceChildren(document.createTextNode('Plain text'));
  act(()=>{moCbs.at(-1)?.([{target:panel,attributeName:'class'} as unknown as MutationRecord],{} as MutationObserver);});
  expect(panel.getAttribute('tabindex')).toBe('0');

  // Switch to img panel (contentSelector returns false) and empty panel (loop end returns false).
  fireEvent.click(screen.getByRole('tab',{name:'Img'}));
  expect(screen.getByRole('tabpanel').getAttribute('tabindex')).toBe('0');
  fireEvent.click(screen.getByRole('tab',{name:'Empty'}));
  expect(screen.getByRole('tabpanel').getAttribute('tabindex')).toBe('0');

  // ArrowLeft when target is the tablist itself (index < 0 -> wraps to enabled.length - 1).
  fireEvent.keyDown(screen.getByRole('tablist'),{key:'ArrowLeft'});
  tabs.unmount();

  // Tabs with MutationObserver === undefined (with enabled panel) and all-disabled items.
  vi.stubGlobal('MutationObserver',undefined);
  const noMoTabs=render(<Tabs label='NoMO' items={[{value:'a',label:'A',content:'C'}]}/>);
  noMoTabs.unmount();
  const disabledTabs=render(<Tabs label='Off' items={[{value:'a',label:'A',content:'C',disabled:true}]}/>);
  fireEvent.keyDown(screen.getByRole('tablist'),{key:'ArrowRight'});
  disabledTabs.unmount();
  vi.stubGlobal('MutationObserver',OrigMO);

  // Breadcrumb without hrefs, compact windowed Navigation, Pagination previous + default & custom messages.pageOf, Search states.
  const navItems=Array.from({length:55},(_,i)=>({label:`Item ${i}`,href:`#${i}`,active:i===0}));
  const nav=render(
   <HIGProvider density='compact' messages={{pageOf:(p,t)=>`${p}/${t}`,searching:'Cherche…'}}>
    <Breadcrumb items={[{label:'Root'},{label:'Current'}]}/>
    <Navigation label='Nav' items={navItems}/>
    <Pagination page={2} total={5} onPageChange={onPage}/>
    <Search query='bt' onQueryChange={onQuery} results={[]} loading/>
   </HIGProvider>,
  );
  fireEvent.click(screen.getByRole('button',{name:'Previous'}));
  expect(onPage).toHaveBeenCalledWith(1);
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'eth'}});
  expect(onQuery).toHaveBeenCalledWith('eth');
  nav.rerender(<HIGProvider><Pagination page={1} total={3} onPageChange={onPage}/><Search query='' onQueryChange={onQuery} results={[]} error='Failed'/></HIGProvider>);
  expect(screen.getByRole('alert').textContent).toBe('Failed');
  nav.rerender(<HIGProvider><Search query='' onQueryChange={onQuery} results={[]} loading/></HIGProvider>);
  expect(screen.getByRole('status')).toBeTruthy();
  nav.unmount();
 });
});

describe('Confetti remaining branches',()=>{
 it('handles getContext throwing, zero devicePixelRatio, null document.body, stale frame, waiting queue cap and custom/non-finite zIndex',async()=>{
  const ctx={
   globalAlpha:1,fillStyle:'',clearRect:vi.fn(),beginPath:vi.fn(),moveTo:vi.fn(),
   lineTo:vi.fn(),closePath:vi.fn(),ellipse:vi.fn(),setTransform:vi.fn(),fill:vi.fn(),
  };
  const rafs:FrameRequestCallback[]=[];
  vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>{rafs.push(cb);return rafs.length;});
  vi.stubGlobal('cancelAnimationFrame',vi.fn());

  // 1. getContext throws -> open returns null -> resolves immediately.
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(()=>{throw new Error('no canvas');});
  await expect(confetti({particleCount:2,zIndex:999})).resolves.toBeUndefined();

  // 2. devicePixelRatio === 0, document.body === null, finite zIndex & non-finite zIndex.
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  setProp(window,'devicePixelRatio',0);
  const origBody=document.body;
  Object.defineProperty(document,'body',{configurable:true,get:()=>null});
  try{
   void confetti({particleCount:2,zIndex:999,colors:['red']});
   const canvas=document.querySelector<HTMLCanvasElement>('canvas[data-hig-confetti]')!;
   expect(canvas.style.zIndex).toBe('999');
   // Fire frame, then reset and invoke stale saved frame callback (hits `if (!current) return;`).
   const saved=rafs.shift()!;
   saved(0);
   const staleFrame=rafs.shift()!;
   confetti.reset();
   staleFrame(16);
  }finally{
   Object.defineProperty(document,'body',{configurable:true,get:()=>origBody});
  }

  // Non-finite zIndex uses default.
  void confetti({particleCount:1,zIndex:Number.POSITIVE_INFINITY,colors:['red']});
  expect(document.querySelector<HTMLCanvasElement>('canvas[data-hig-confetti]')!.style.zIndex).toBe('100');
  confetti.reset();

  // Waiting queue cap (>= 8) while host waits for reduced-motion settlement.
  vi.stubGlobal('matchMedia',(q:string)=>({matches:q.includes('prefers-reduced-motion'),media:q,addEventListener(){},removeEventListener(){}}));
  let overflowDone=false;
  function Flood(){
   React.useEffect(()=>{
    for(let i=0;i<8;i++)void confetti({particleCount:1});
    void confetti({particleCount:1}).then(()=>{overflowDone=true;});
   },[]);
   return null;
  }
  render(<HIGProvider><Confetti/><Flood/></HIGProvider>);
  await Promise.resolve();
  expect(overflowDone).toBe(true);
 });
});

describe('AnimatedNumber and NumberFlowEngine remaining branches',()=>{
 it('covers SlideReadout no-animate, slideFade, missing place break, and FlowReadout busy spin with transform=0',()=>{
  // 1. SlideReadout with animate === undefined -> settles immediately (!created.length).
  const origAnimate=HTMLElement.prototype.animate;
  setProp(HTMLElement.prototype,'animate',undefined);
  const s1=render(<NumberFlow motion='slide' value={1}/>);
  s1.rerender(<NumberFlow motion='slide' value={2}/>);
  expect(document.querySelector('.hig-animated-number-visual')?.textContent).toBe('2');
  s1.unmount();

  // 2. SlideReadout with trend={0} and entering digit (9 -> 19 -> movement=0 -> slideFade) + missing place break.
  const anims:{cancel:ReturnType<typeof vi.fn>;onfinish:(()=>void)|null}[]=[];
  setProp(HTMLElement.prototype,'animate',function(){
   const a={cancel:vi.fn(),onfinish:null as (()=>void)|null};
   anims.push(a);
   return a as unknown as Animation;
  });
  const s2=render(<NumberFlow motion='slide' value={9} trend={0}/>);
  s2.rerender(<NumberFlow motion='slide' value={19} trend={0}/>);
  expect(anims.length).toBeGreaterThan(0);

  // Force querySelectorAll to return empty list so `if (!place) break` runs.
  const qsa=vi.spyOn(HTMLElement.prototype,'querySelectorAll').mockReturnValue([] as unknown as NodeListOf<Element>);
  s2.rerender(<NumberFlow motion='slide' value={29} trend={0}/>);
  qsa.mockRestore();
  s2.unmount();

  // 3. FlowReadout with transform=0, opacity=200 while a spin is ALREADY busy (hits !engine.current?.busy false!).
  const f=render(<NumberFlow value={12} transformTiming={{duration:0}} opacityTiming={{duration:200}}/>);
  f.rerender(<NumberFlow value={34} transformTiming={{duration:0}} opacityTiming={{duration:200}}/>);
  f.rerender(<NumberFlow value={56} transformTiming={{duration:0}} opacityTiming={{duration:200}}/>);
  f.unmount();
  if(origAnimate)HTMLElement.prototype.animate=origAnimate;
 });

 it('covers NumberFlowEngine motion blur, reel length change, fallback easing, join twin failure and structural edge cases',()=>{
  // 1. Direct numberFlowBlurFrames edge cases.
  const motion=numberFlowWebMotion(resolveNumberFlowTimings({duration:500}));
  expect(numberFlowBlurFrames(0,20,motion.spin)).toBeNull();
  expect(numberFlowBlurFrames(5,0,motion.spin)).toBeNull();
  expect(numberFlowBlurFrames(5,20,{...motion.spin,samples:undefined})).toBeNull();
  expect(numberFlowBlurFrames(1,1,{...motion.spin,duration:50000})).toBeNull();
  expect(numberFlowBlurFrames(6,24,motion.spin)?.length).toBeGreaterThan(0);

  // 2. NumberFlow with fontSize=24px to exercise motion blur creation, replacement, finish, slow null blur, and reel length switch.
  let mockFontSize='24px';
  const baseComputed=window.getComputedStyle.bind(window);
  vi.spyOn(window,'getComputedStyle').mockImplementation((el:Element,pseudo?:string|null)=>{
   const style=baseComputed(el,pseudo);
   return new Proxy(style,{get:(t,k)=>k==='fontSize'?mockFontSize:typeof Reflect.get(t,k,t)==='function'?(Reflect.get(t,k,t) as (...args:unknown[])=>unknown).bind(t):Reflect.get(t,k,t)});
  });
  const anims:{target:HTMLElement;keyframes:PropertyIndexedKeyframes;cancel:ReturnType<typeof vi.fn>;onfinish:(()=>void)|null;startTime:number|null;currentTime:number|null}[]=[];
  setProp(HTMLElement.prototype,'animate',function(this:HTMLElement,keyframes:PropertyIndexedKeyframes){
   const a={target:this,keyframes,cancel:vi.fn(),onfinish:null as (()=>void)|null,startTime:null,currentTime:null};
   anims.push(a);
   return a as unknown as Animation;
  });

  const flow=render(<NumberFlow value={1} digits={{0:{max:5}}}/>);
  // 1 -> 9 (exceeds max 5 -> length 10, fast spin -> creates blur).
  flow.rerender(<NumberFlow value={9} digits={{0:{max:5}}}/>);
  const firstBlur=anims.find(a=>'textShadow' in a.keyframes)!;
  expect(firstBlur).toBeTruthy();
  // While still spinning with length 10, move 9 -> 2 -> replaces active blur.
  flow.rerender(<NumberFlow value={2} digits={{0:{max:5}}}/>);
  expect(firstBlur.cancel).toHaveBeenCalled();
  // Next turn 2 -> 4 has from=2, to=4 (both <= 5 -> spin.length becomes 6 !== reel.length 10 -> settles old reel with active blur!).
  flow.rerender(<NumberFlow value={4} digits={{0:{max:5}}}/>);
  const thirdBlur=anims.filter(a=>'textShadow' in a.keyframes).at(-1)!;
  act(()=>{thirdBlur.onfinish?.();});
  // Slow tiny turn where numberFlowBlurFrames returns null -> turning.blur = null branch.
  mockFontSize='1px';
  flow.rerender(<NumberFlow value={5} duration={50000}/>);
  flow.unmount();

  // 3. Direct NumberFlowEngine structural edge cases.
  const engine=new NumberFlowEngine();
  // measure without attach returns early.
  engine.measure();

  const root=document.createElement('div');
  const p1=document.createElement('span');p1.dataset.higFlowKey='a';
  Object.defineProperty(p1,'textContent',{configurable:true,get:()=>null});
  const pNormal=document.createElement('span');pNormal.dataset.higFlowKey='digit:number:0';pNormal.textContent='9';
  const emptyPart=document.createElement('span');emptyPart.dataset.higFlowKey='empty';emptyPart.textContent='';
  const ghostPart=document.createElement('span');ghostPart.dataset.higFlowKey='ghost:1';ghostPart.textContent='x';
  root.append(p1,pNormal,emptyPart,ghostPart);
  document.body.append(root);
  restore.push(()=>root.remove());

  let rectLeft=0;
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
   return {left:rectLeft,right:rectLeft+10,top:0,bottom:20,width:10,height:20,x:rectLeft,y:0,toJSON:()=>({})} as DOMRect;
  });

  // measure/flip on root with NO .hig-number-flow-digits and NO .hig-number-flow-ghosts.
  engine.attach(root);
  engine.measure();
  // Replace every key so travel() finds no surviving anchor (returns 0), and leaving parts have no ghost layer.
  const p2=document.createElement('span');p2.dataset.higFlowKey='b';p2.textContent='2';
  root.replaceChildren(p2);
  engine.flip(motion);

  // measure(true) without .hig-number-flow-digits + shifted left.
  engine.measure(true);
  rectLeft=30;
  engine.flip(motion);

  // measure(true) then non-additive KeyframeEffect -> flip returns early.
  engine.measure(true);
  vi.stubGlobal('KeyframeEffect',{prototype:{}});
  engine.flip(motion);
  vi.unstubAllGlobals();

  // Two slides on same element + Clocked Animation with prototype startTime=null, currentTime=null + twin failure + stale landed.
  class FakeAnim{
   private _s:number|null=null;
   currentTime:number|null=null;
   onfinish:(()=>void)|null=null;
   cancel=vi.fn();
   get startTime(){return this._s;}
   set startTime(v:number|null){this._s=v;}
  }
  vi.stubGlobal('Animation',FakeAnim);
  let failAll=false;
  const fakeAnims:FakeAnim[]=[];
  setProp(HTMLElement.prototype,'animate',function(){
   if(failAll)throw new TypeError('blocked');
   const a=new FakeAnim();
   fakeAnims.push(a);
   return a as unknown as Animation;
  });

  // Clear prior slides so Slide 1 runs alone (alone=true, startTime=null, currentTime=null).
  engine.cancel();
  // Slide 1 (alone, startTime=null, currentTime=null)
  engine.measure(true);rectLeft=50;engine.flip(motion);
  // Slide 2 joins Slide 1 (exercises elapsed === null branch in join) -> 2 slides active on p2.
  engine.measure(true);rectLeft=70;engine.flip(motion);
  const firstSlideFinish=fakeAnims.at(-2)!.onfinish!;
  // Finish first slide while second stays active (rest.length > 0), then cancel and invoke captured callback (slides.get ?? []).
  firstSlideFinish();
  const secondSlideFinish=fakeAnims.at(-1)!.onfinish!;
  engine.cancel();
  secondSlideFinish();

  // Trigger twin failure in join (throws on BOTH linear and fallback -> hits inner catch return null AND twin === null!).
  engine.measure(true);rectLeft=90;engine.flip(motion);
  failAll=true;
  engine.measure(true);rectLeft=110;engine.flip(motion);
  // Second throw when sampledEasing is already false hits `if (!sampledEasing) return null;`.
  engine.measure(true);rectLeft=130;engine.flip(motion);
  failAll=false;

  // spin() with short glyphs array (hits glyphs[...] ?? ''), then attach(null) + cancel() while busy.
  const d=document.createElement('span');d.dataset.higFlowKey='digit:number:0';d.dataset.higFlowDigit='';d.textContent='0';
  root.replaceChildren(d);
  engine.spin(new Map([['digit:number:0',{delta:2,from:0,length:10}]]),['0'],motion.spin,false,false);
  engine.attach(null);
  engine.cancel();
 });
});

describe('RowWindow, Select and SelectWindow coverage',()=>{
 it('covers RowWindow resize, MutationObserver, clipAncestors, tabThrough=false, focus/blur and flushViewports',async()=>{
  const ioCbs:IntersectionObserverCallback[]=[];
  class FakeIO{
   constructor(cb:IntersectionObserverCallback){ioCbs.push(cb);}
   observe(){}
   unobserve(){}
   disconnect(){}
  }
  const roCbs:ResizeObserverCallback[]=[];
  class FakeRO{
   constructor(cb:ResizeObserverCallback){roCbs.push(cb);}
   observe(){}
   unobserve(){}
   disconnect(){}
  }
  const moCbs:MutationCallback[]=[];
  class FakeMO{
   constructor(cb:MutationCallback){moCbs.push(cb);}
   observe(){}
   disconnect(){}
  }
  const rafs:FrameRequestCallback[]=[];
  vi.stubGlobal('IntersectionObserver',FakeIO);
  vi.stubGlobal('ResizeObserver',FakeRO);
  vi.stubGlobal('MutationObserver',FakeMO);
  vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>{rafs.push(cb);return rafs.length;});
  vi.stubGlobal('cancelAnimationFrame',vi.fn());

  const items=Array.from({length:60},(_,i)=>({id:`r${i}`,label:`Row ${i}`}));
  const view=render(
   <div style={{position:'relative',overflowY:'auto'}}>
    <div style={{position:'static',transform:'translateX(1px)',overflowY:'hidden'}}>
     <div style={{position:'static',transform:'none',overflowY:'hidden'}}>
      <div style={{position:'absolute'}}>
       <RowWindow
        items={items}
        itemKey='id'
        rowHeight={40}
        tabThrough={()=>false}
        renderRow={item=><li key={item.id}><button type='button'>{item.label}</button></li>}
       />
      </div>
     </div>
    </div>
   </div>,
  );
  const ul=view.container.querySelector('ul')!;

  // Mark visible via IntersectionObserver (creates viewport ResizeObserver as roCbs[1]; row ResizeObserver is roCbs[0]).
  act(()=>{ioCbs.at(-1)?.([{target:ul,isIntersecting:true} as unknown as IntersectionObserverEntry],{} as IntersectionObserver);});

  // Viewport ResizeObserver calls subscription.resize(), scheduling pendingFrame.
  const viewportRo=roCbs[1],rowRo=roCbs[0];
  act(()=>{viewportRo?.([],{} as ResizeObserver);});
  // Dispatch transitionend on window (non-Element target -> ignored).
  window.dispatchEvent(new Event('transitionend'));

  // Row measurement ResizeObserver: foreign target, missing data-index, contentRect fallback, height=0 (no change).
  const foreign=document.createElement('li');
  const noAttr=document.createElement('li');
  ul.append(noAttr);
  const firstRow=ul.querySelector('li[data-index="0"]')!;
  act(()=>{
   rowRo?.([
    {target:foreign,contentRect:{height:50}} as unknown as ResizeObserverEntry,
    {target:noAttr,contentRect:{height:50}} as unknown as ResizeObserverEntry,
    {target:firstRow,contentRect:{height:0}} as unknown as ResizeObserverEntry,
   ],{} as ResizeObserver);
  });
  act(()=>{
   rowRo?.([
    {target:firstRow,contentRect:{height:64}} as unknown as ResizeObserverEntry,
   ],{} as ResizeObserver);
  });

  // MutationObserver on container: added/removed Element and Text nodes.
  const addedEl=document.createElement('li'),textNode=document.createTextNode('t');
  act(()=>{
   moCbs.at(-1)?.([{addedNodes:[addedEl,textNode],removedNodes:[addedEl,textNode]} as unknown as MutationRecord],{} as MutationObserver);
  });

  // Focus on element without data-index (key === undefined -> null), then focus same row twice, then blur staying inside.
  fireEvent.focus(noAttr);
  const btn0=firstRow.querySelector('button')!;
  btn0.focus();
  fireEvent.focus(btn0);
  fireEvent.focus(btn0);
  fireEvent.blur(btn0,{relatedTarget:null});
  // Active element is still btn0 inside container -> microtask leaves focused intact.
  await Promise.resolve();

  // Trigger not-intersecting so subscription stops while pendingFrame !== null (hits cancelAnimationFrame + resize after stop).
  act(()=>{ioCbs.at(-1)?.([{target:ul,isIntersecting:false} as unknown as IntersectionObserverEntry],{} as IntersectionObserver);});
  // Stale ResizeObserver callback after stop.
  act(()=>{viewportRo?.([],{} as ResizeObserver);});
  view.unmount();

  // Test flushViewports when one window unmounts another window mid-flush (L51 visibleWindows.has(sample) false).
  rafs.length=0;ioCbs.length=0;
  let hideSecond!:()=>void;
  function TwoWindows(){
   const [second,setSecond]=useState(true);
   hideSecond=()=>flushSync(()=>{setSecond(false);});
   return <>
    <RowWindow items={items} itemKey='id' rowHeight={40} renderRow={item=><li key={item.id}>{item.label}</li>}/>
    {second&&<RowWindow items={items} itemKey='id' rowHeight={40} renderRow={item=><li key={item.id}>{item.label}</li>}/>}
   </>;
  }
  const pair=render(<TwoWindows/>);
  const [u1,u2]=Array.from(pair.container.querySelectorAll('ul'));
  act(()=>{
   ioCbs.at(-1)?.([
    {target:u1,isIntersecting:true} as unknown as IntersectionObserverEntry,
    {target:u2,isIntersecting:true} as unknown as IntersectionObserverEntry,
   ],{} as IntersectionObserver);
  });
  window.dispatchEvent(new Event('resize'));
  // Synchronously unmount u2 during u1's getBoundingClientRect inside flushViewports.
  let hid=false;
  vi.spyOn(u1,'getBoundingClientRect').mockImplementation(()=>{
   if(!hid){hid=true;hideSecond();}
   return {top:0,bottom:500,left:0,right:300,width:300,height:500,x:0,y:0,toJSON:()=>({})} as DOMRect;
  });
  for(const cb of rafs.splice(0))cb(0);
  pair.unmount();
 });

 it('covers SelectWindow and Select positioning, upwards/RTL, keyboard, ResizeObserver and scrolling',()=>{
  const roCbs:ResizeObserverCallback[]=[];
  class FakeRO{
   constructor(cb:ResizeObserverCallback){roCbs.push(cb);}
   observe(){}
   disconnect(){}
  }
  const rafs:FrameRequestCallback[]=[];
  vi.stubGlobal('ResizeObserver',FakeRO);
  vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>{rafs.push(cb);return rafs.length;});
  vi.stubGlobal('cancelAnimationFrame',vi.fn());

  // 1. SelectWindow with null list ref returns early.
  const opts60=Array.from({length:60},(_,i)=>({value:`v${i}`,label:`Option ${i}`}));
  const emptyRef={current:null};
  const sw=render(<SelectWindow options={opts60} active={0} list={emptyRef} renderOption={(o,i)=><div key={o.value} role='option' aria-posinset={i+1}>{o.label}</div>}/>);
  sw.unmount();

  // 2. Large Select (60 options) in RTL near bottom edge -> upwards placement + SelectWindow RO/scroll/pinned-above/end-gap!
  setProp(window,'innerHeight',760);
  setProp(window,'innerWidth',400);
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
   if(this.getAttribute('role')==='combobox')return {top:700,bottom:740,left:200,right:360,width:160,height:40,x:200,y:700,toJSON:()=>({})} as DOMRect;
   return {top:0,bottom:200,left:0,right:160,width:160,height:200,x:0,y:0,toJSON:()=>({})} as DOMRect;
  });

  const large=render(<HIGProvider direction='rtl'><Select label='Big' options={opts60}/></HIGProvider>);
  const trigger=screen.getByRole('combobox',{name:'Big'});
  fireEvent.click(trigger);
  const popup=screen.getByRole('listbox');
  expect(popup.dataset.placement).toBe('top');

  // Schedule position twice before rAF (if !frame true & false), scroll on popup (ignored) and document (scheduled).
  window.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new Event('resize'));
  fireEvent.scroll(popup);
  fireEvent.scroll(document);
  act(()=>{for(const cb of rafs.splice(0))cb(0);});

  // Scroll popup down twice before rAF so active=0 is pinned ABOVE start (indices.unshift(pinned)),
  // then scroll to very bottom so previous === options.length (no last-gap).
  Object.defineProperty(popup,'clientHeight',{configurable:true,value:320});
  Object.defineProperty(popup,'scrollTop',{configurable:true,writable:true,value:1200});
  fireEvent.scroll(popup);
  fireEvent.scroll(popup);
  act(()=>{for(const cb of rafs.splice(0))cb(0);});
  expect(popup.querySelector('[aria-posinset="1"]')).toBeTruthy();

  // Row ResizeObserver inside SelectWindow: height change, then separate batch with no changes (hits `if (changed)` false).
  const optEl=popup.querySelector<HTMLElement>('[role="option"]')!;
  const badEl=document.createElement('div');badEl.setAttribute('aria-posinset','999');
  act(()=>{
   roCbs.at(-1)?.([{target:optEl,borderBoxSize:[{blockSize:64}]} as unknown as ResizeObserverEntry],{} as ResizeObserver);
  });
  act(()=>{
   roCbs.at(-1)?.([
    {target:optEl,borderBoxSize:[{blockSize:64}]} as unknown as ResizeObserverEntry,
    {target:optEl,borderBoxSize:[{blockSize:0}]} as unknown as ResizeObserverEntry,
    {target:badEl,borderBoxSize:[{blockSize:50}]} as unknown as ResizeObserverEntry,
   ],{} as ResizeObserver);
  });

  // Scroll to bottom so end === 60 (previous === options.length).
  popup.scrollTop=3000;
  fireEvent.scroll(popup);
  act(()=>{for(const cb of rafs.splice(0))cb(0);});

  // Click trigger while expanded closes it.
  fireEvent.click(trigger);
  expect(screen.queryByRole('listbox')).toBeNull();
  large.unmount();

  // 3. Active option scroll sync on a compact Select (all options mounted): above, below, and missing element.
  const scrollSel=render(<Select label='Scroll' options={[{value:'a',label:'A'},{value:'b',label:'B'},{value:'c',label:'C'}]}/>);
  const sTrig=screen.getByRole('combobox',{name:'Scroll'});
  fireEvent.click(sTrig);
  const sPopup=screen.getByRole('listbox');
  Object.defineProperties(sPopup,{clientHeight:{configurable:true,value:100},scrollTop:{configurable:true,writable:true,value:200}});
  const sOpts=Array.from(sPopup.querySelectorAll<HTMLElement>('[role="option"]'));
  Object.defineProperties(sOpts[1],{offsetTop:{configurable:true,value:10},offsetHeight:{configurable:true,value:40}});
  fireEvent.keyDown(sTrig,{key:'ArrowDown'});
  expect(sPopup.scrollTop).toBe(10);
  Object.defineProperties(sOpts[2],{offsetTop:{configurable:true,value:500},offsetHeight:{configurable:true,value:40}});
  fireEvent.keyDown(sTrig,{key:'ArrowDown'});
  expect(sPopup.scrollTop).toBe(440);
  const origById=document.getElementById.bind(document);
  vi.spyOn(document,'getElementById').mockReturnValueOnce(null).mockImplementation(origById);
  fireEvent.keyDown(sTrig,{key:'ArrowUp'});
  scrollSel.unmount();

  // 4. Select keyboard & disabled edge cases (all-disabled Home/End, active=-1 -> enabled ArrowDown, Space typeahead vs open, Ctrl+A, disabled keyDown, ResizeObserver=undefined).
  vi.stubGlobal('ResizeObserver',undefined);
  const allOff=[{value:'a',label:'Alpha',disabled:true},{value:'b',label:'Beta',disabled:true}];
  const sel=render(<Select label='Edge' options={allOff}/>);
  const trig=screen.getByRole('combobox',{name:'Edge'});
  fireEvent.keyDown(trig,{key:'Home'});
  fireEvent.keyDown(trig,{key:'End'});
  // Now enable options while still open with active === -1 -> ArrowDown hits enabledPosition(enabled, -1)!
  sel.rerender(<Select label='Edge' options={[{value:'a',label:'Alpha One'},{value:'b',label:'Beta Two'}]}/>);
  fireEvent.keyDown(trig,{key:'ArrowDown'});
  // Close via Escape while closed (expanded === false) & non-char / modifier keys.
  fireEvent.click(trig);
  fireEvent.keyDown(trig,{key:'Escape'});
  fireEvent.keyDown(trig,{key:'Shift'});
  fireEvent.keyDown(trig,{key:'a',ctrlKey:true});

  // Space within 700ms after typing 'a' is typeahead, space after >= 700ms opens.
  let now=1000;
  vi.spyOn(Date,'now').mockImplementation(()=>now);
  fireEvent.keyDown(trig,{key:'a'});
  now=1200;
  fireEvent.keyDown(trig,{key:' '});
  expect(screen.queryByRole('listbox')).toBeNull();
  now=2500;
  fireEvent.keyDown(trig,{key:' '});
  expect(screen.getByRole('listbox')).toBeTruthy();

  // Disabled Select ignores keyDown.
  sel.rerender(<Select label='Edge' disabled options={[{value:'a',label:'Alpha'}]}/>);
  fireEvent.keyDown(trig,{key:'ArrowDown'});
  sel.unmount();
 });
});
