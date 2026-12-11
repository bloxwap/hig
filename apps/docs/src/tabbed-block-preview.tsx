import React,{lazy,Suspense,useState} from 'react';
import {Tabs} from '@bloxwap/hig/react/navigation';
import type {PreviewComponent} from './demo';
import {ExampleFrame,type FrameProps} from './example-frame';
const LazyModalPreview=lazy(()=>import('./modal-preview'));
function ModalPreview(props:React.ComponentProps<typeof LazyModalPreview>){return <LazyModalPreview {...props}/>;}
const NativeLoginPreview=lazy(()=>import('./native-login-preview'));
export function LoginPlatformPreview({Preview,...props}:FrameProps & {Preview:PreviewComponent}){
 const [platform,setPlatform]=useState('web');
 return <ExampleFrame {...props}><div className='login-preview'><Tabs label='LoginBlock platform' value={platform} onValueChange={setPlatform}
  items={[{value:'web',label:'Web'},{value:'native',label:'React Native'}].map(item=>({...item,
   content:platform===item.value?<div className='block-canvas'><div className='example-canvas block-card' data-component='LoginBlock'>
    <Suspense fallback={<p role='status'>Loading preview…</p>}>{item.value==='web'?<Preview name="LoginBlock"/>:<NativeLoginPreview/>}</Suspense>
   </div></div>:null,
  }))}/></div></ExampleFrame>;
}
export function ModalBlockPreview({Preview,...props}:FrameProps & {Preview:PreviewComponent}){
 const {entry,state}=props;
 return <ExampleFrame {...props}>
  <div className="example-canvas block-canvas modal-canvas" data-component={entry.name} data-state={state}>
   <Suspense fallback={<p role="status">Loading preview…</p>}>
    <Preview key={state} name={entry.name} state={state} previewDialog={ModalPreview}/>
   </Suspense>
  </div>
 </ExampleFrame>;
}
