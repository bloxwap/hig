import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './fonts.css';
import '@bloxwap/hig/tokens/css';
import '@bloxwap/hig/react/css/base';
import '@bloxwap/hig/react/css';
import {HIGProvider} from '@bloxwap/hig/react/provider';
import {AltimeterChart} from '@bloxwap/hig/chart';
import {NumberFlow} from '@bloxwap/hig/react/animated-number';

// Preview only: a price that jumps several ladder rows at a time, so the blur has something to smear.
function useJumpyPrice(auto:boolean){
 const [price,setPrice]=useState(100);
 useEffect(()=>{if(!auto)return;const id=setInterval(()=>setPrice(p=>Math.max(50,+(p+(Math.random()-.5)*(Math.random()<.3?1.6:.3)).toFixed(2))),700);return ()=>clearInterval(id);},[auto]);
 return [price,setPrice] as const;
}
function Root(){
 const [auto,setAuto]=useState(true);
 const [price,setPrice]=useJumpyPrice(auto);
 const usd={style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:2} as const;
 return <HIGProvider><main style={{maxWidth:1100,margin:'auto',padding:24,display:'grid',gap:16,color:'var(--hig-text)'}}>
  <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
   <button onClick={()=>setPrice(p=>+(p+1.2).toFixed(2))}>Jump up</button>
   <button onClick={()=>setPrice(p=>+(p-1.2).toFixed(2))}>Jump down</button>
   <button onClick={()=>setPrice(p=>+(p+9.87).toFixed(2))}>Big jump</button>
   <button onClick={()=>setAuto(a=>!a)}>{auto?'Stop':'Start'} auto</button>
  </div>
  <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:16}}>
   <section data-testid="blur-on"><h2 style={{margin:'0 0 8px'}}>Motion blur on</h2><AltimeterChart summary="Preview, blur on" price={price} height={360}/>
    <p style={{fontSize:56,margin:'12px 0',fontWeight:600}}><NumberFlow value={price*137} options={usd}/></p></section>
   <section data-testid="blur-off"><h2 style={{margin:'0 0 8px'}}>Motion blur off</h2><AltimeterChart summary="Preview, blur off" price={price} height={360} motionBlur={false}/>
    <p style={{fontSize:56,margin:'12px 0',fontWeight:600}}><NumberFlow value={price*137} options={usd} motionBlur={false}/></p></section>
  </div>
 </main></HIGProvider>;
}
createRoot(document.getElementById('root')!).render(<Root/>);
