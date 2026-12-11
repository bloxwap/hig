import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import {SegmentedControl} from '@bloxwap/hig/react/selection';
import {ExampleFrame,type FrameProps} from './example-frame';
import {stateLabel} from './example-state-links';
import type {PreviewComponent} from './demo';
const ToastAlternatives=lazy(()=>import('./toast-alternatives/gallery'));
function DeferredToastAlternatives(){
 const host=useRef<HTMLDivElement>(null);
 const [visible,setVisible]=useState(false);
 useEffect(()=>{
  if(visible||!host.current)return;
  if(typeof IntersectionObserver==='undefined'){setVisible(true);return;}
  const observer=new IntersectionObserver(([entry])=>{if(entry.isIntersecting){setVisible(true);observer.disconnect();}},{rootMargin:'320px'});
  observer.observe(host.current);
  return ()=>observer.disconnect();
 },[visible]);
 return <div ref={host}>{visible?<Suspense fallback={<p>Loading alternatives…</p>}><ToastAlternatives/></Suspense>:null}</div>;
}
const addressChains=['ethereum','solana','bitcoin'].map(value=>({value,label:stateLabel(value)}));
const addressOrientations=['vertical','horizontal'].map(value=>({value,label:stateLabel(value)}));
function AddressLockupControls({state,onChange}:{state:string;onChange:(state:string)=>void}){
 const [chain,orientation]=(state==='default'?'solana-vertical':state).split('-');
 const select=(chain:string,orientation:string)=>onChange(chain==='solana'&&orientation==='vertical'?'default':chain+'-'+orientation);
 return <div className='example-toolbar'>
  <SegmentedControl label='Orientation' options={addressOrientations} value={orientation} onValueChange={value=>select(chain,value)}/>
  <SegmentedControl label='Chain' options={addressChains} value={chain} onValueChange={value=>select(value,orientation)}/>
 </div>;
}
export function ComponentPreview({Preview,...props}:FrameProps & {Preview:PreviewComponent}){
 const {entry,state,onStateChange}=props;
 const controls=entry.name==='AddressLockup'?<AddressLockupControls state={state} onChange={onStateChange}/>:undefined;
 return <>
  <ExampleFrame {...props} controls={controls}>
   <div className="example-canvas" data-component={entry.name} data-state={state}>
    <Suspense fallback={<p role="status">Loading preview…</p>}><Preview key={state} name={entry.name} state={state}/></Suspense>
   </div>
  </ExampleFrame>
  {entry.name==='Toast'&&<DeferredToastAlternatives/>}
 </>;
}
