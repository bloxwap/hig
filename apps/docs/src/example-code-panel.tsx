'use client';
import {useEffect,useState} from 'react';
import {Button} from '@bloxwap/hig/react/button';
import type {Entry,ExampleSource} from './example-code';
export function ExampleCode({platform,density,state,source}:{
 entry:Entry;platform:'react'|'native';density:string;state:string;source:ExampleSource;
}){
 const snippet=(source[platform][state]??source[platform].default).replace('density="comfortable"',`density="${platform==='native'?'comfortable':density}"`);
 return <Code code={snippet}/>;
}
function Code({code}:{code:string}){
 const [status,setStatus]=useState('');
 useEffect(()=>{
  setStatus('');
 },[code]);
 useEffect(()=>{
  if(!status)return;
  const timer=setTimeout(()=>setStatus(''),status==='Copied'?2000:5000);
  return ()=>clearTimeout(timer);
 },[status]);
 async function copy(){
  try{
   await navigator.clipboard.writeText(code);
   setStatus('Copied');
  }catch{
   setStatus('Could not copy. Select the code and copy it manually.');
  }
 }
 return <div className="code-window">
  <div className="code-toolbar"><span>TypeScript</span><Button intent="ghost" onClick={copy}>Copy code</Button></div>
  <pre tabIndex={0}><code>{code}</code></pre>
  <p role="status" className="copy-status">{status}</p>
 </div>;
}
