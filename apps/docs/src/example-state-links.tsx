import {useEffect,useState} from 'react';
import type {Entry} from './example-code';

const labels:Record<string,string>={
 'host-qr':'Host QR','local-money':'Local currency','host-slots':'Custom content',
 'withdraw-chain':'Withdrawal network','labelled':'Labeled','all-modes':'All modes',
 'no-logout':'Hide logout','no-chain':'Without network','no-header':'Without header',
 'entry-action':'Entry action','no-search':'Without search','no-liquidation':'Without liquidation',
};

export function stateLabel(value:string,name?:string){
 if(name==='WalletAddress'){
  if(value==='default')return 'Ethereum horizontal';
  if(value==='vertical')return 'Ethereum vertical';
 }
 if(name==='ModalBlock'&&value==='default')return 'Welcome';
 return labels[value]??(value[0].toUpperCase()+value.slice(1)).replaceAll('-',' ').replace(/\bv(\d+)\b/g,'V$1');
}

export function stateSearch(search:string,value:string){
 const params=new URLSearchParams(search);
 if(value==='default')params.delete('state');
 else params.set('state',value);
 return params.size?'?'+params.toString():'';
}

/** Keep ordinary links for sharing and preserve the active preset in new tabs. */
export function StateLinks({entry,state,onStateChange}:{entry:Entry;state:string;onStateChange:(state:string)=>void}){
 const [search,setSearch]=useState('');
 useEffect(()=>setSearch(location.search),[]);
 return <nav className="example-links" aria-label="Example state">
  {entry.states.map(value=><a key={value} href={stateSearch(search,value)||'?'}
   aria-current={state===value?'true':undefined} onClick={event=>{
    if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    onStateChange(value);
   }}>{stateLabel(value,entry.name)}</a>)}
 </nav>;
}
