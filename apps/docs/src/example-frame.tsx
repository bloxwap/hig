import {useState, type ReactNode} from 'react';
import {Tabs} from '@bloxwap/hig/react/navigation';
import {ExampleCode, type Entry} from './example-code';
import {StateLinks} from './example-state-links';

export interface FrameProps {
 entry:Entry;
 state:string;
 density:string;
 onStateChange:(state:string)=>void;
}

/** The state applies to both the live preview and the two copyable examples. */
export function ExampleFrame({children,controls,entry,state,density,onStateChange}:FrameProps & {
 children:ReactNode;
 controls?:ReactNode;
}){
 const [view,setView]=useState('preview');
 const code=(platform:'react'|'native')=>view===platform&&<>
  {platform==='native'&&<p className="example-note">
   {entry.nativeSupport==='renderer'?'Run this example in the Expo gallery.':'This example shows the native alternative.'} Physical-device review is pending.
  </p>}
  <ExampleCode entry={entry} platform={platform} density={density} state={state}/>
 </>;
 return <section className="component-demo not-prose" aria-label={`${entry.name} examples`}>
  {controls??(entry.states.length>1&&<StateLinks entry={entry} state={state} onStateChange={onStateChange}/>)}
  <div className="example-frame">
   <Tabs label="Preview and code" value={view} onValueChange={setView} items={[
    {value:'preview',label:'Preview',content:children},
    {value:'react',label:'React code',content:code('react')},
    {value:'native',label:'Native code',content:code('native')},
   ]}/>
  </div>
 </section>;
}
