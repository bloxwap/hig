import {lazy,Suspense} from 'react';
import type {PreviewComponent} from './demo';
import {ExampleFrame,type FrameProps} from './example-frame';
const FeedbackBlock=lazy(()=>import('./feedback-block'));

export function BlockPreview({Preview,...props}:FrameProps & {Preview:PreviewComponent}){
 const {entry,state}=props;
 return <ExampleFrame {...props}>
  <div className="block-canvas"><div className="example-canvas block-card" data-component={entry.name} data-state={state}>
   <Suspense fallback={<p role="status">Loading preview…</p>}>
    {entry.name==='FeedbackBlock'?<FeedbackBlock key={state} state={state}/>:<Preview key={state} name={entry.name} state={state}/>}
   </Suspense>
  </div></div>
 </ExampleFrame>;
}
