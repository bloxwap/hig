import React,{useEffect,useMemo,useRef,useState} from 'react';
import type {ChoicesProps} from './selection-controls.js';

import {rowMeasurements} from './row-measurements.js';

const overscan=4;
const estimate=48;

/** Keep the active descendant mounted even when a keyboard jump or manual scroll takes it outside the window. */
export function SelectWindow({options,active,list,renderOption}:{
 options:ChoicesProps['options'];active:number;list:React.RefObject<HTMLDivElement|null>;
 renderOption:(option:ChoicesProps['options'][number],index:number)=>React.ReactElement;
}){
 const rows=useMemo(()=>rowMeasurements(options.length,estimate),[options]);
 const [range,setRange]=useState({start:0,end:12});
 const [,refresh]=useState(0);
 const start=Math.min(range.start,options.length),end=Math.min(range.end,options.length);
 const rowObs=useRef<ResizeObserver|null>(null);
 useEffect(()=>{
  const popup=list.current;if(!popup)return;
  let frame=0;
  const sample=()=>{
   frame=0;
   const top=Math.max(0,popup.scrollTop-popup.clientTop),h=popup.clientHeight||320;
   const s=Math.max(0,rows.rowAt(top)-overscan),e=Math.min(options.length,rows.rowAt(top+h)+1+overscan);
   setRange(p=>p.start===s&&p.end===e?p:{start:s,end:e});
  };
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(sample);};
  popup.addEventListener('scroll',schedule,{passive:true});
  const hasRO=typeof ResizeObserver!=='undefined';
  const observer=hasRO?new ResizeObserver(schedule):undefined;
  observer?.observe(popup);sample();
  const ro=hasRO?new ResizeObserver(entries=>{
   let changed=false;
   for(const e of entries){const i=Number(e.target.getAttribute('aria-posinset'))-1,h=e.borderBoxSize[0]?.blockSize;if(h>0&&options[i]&&rows.measure(i,h))changed=true;}
   if(changed)refresh(v=>v+1);
  }):null;
  rowObs.current=ro;
  return ()=>{cancelAnimationFrame(frame);observer?.disconnect();ro?.disconnect();rowObs.current=null;popup.removeEventListener('scroll',schedule);};
 },[list,options,rows]);
 const pinned=active>=0&&active<options.length&&(active<start||active>=end)?active:-1;
 useEffect(()=>{
  const o=rowObs.current,box=list.current;if(!o||!box)return;
  o.disconnect();box.querySelectorAll('[role="option"]').forEach(n=>o.observe(n));
 },[list,options,start,end,pinned]);
 const indices=Array.from({length:end-start},(_,index)=>start+index);
 if(pinned>=0&&pinned<start)indices.unshift(pinned);
 if(pinned>=end)indices.push(pinned);
 const children:React.ReactNode[]=[];
 let previous=0;
 for(const index of indices){
  if(index>previous)children.push(<div key={'gap-'+index} aria-hidden style={{height:rows.offset(index)-rows.offset(previous)}}/>);
  children.push(<React.Fragment key={'option-'+options[index].value}>{renderOption(options[index],index)}</React.Fragment>);
  previous=index+1;
 }
 if(previous<options.length)children.push(<div key='last-gap' aria-hidden style={{height:rows.offset(options.length)-rows.offset(previous)}}/>);
 return <>{children}</>;
}
