'use client';
import React, {lazy, Suspense, useEffect, useRef, useState, type ReactNode} from 'react';
import {Clock, Copy, Loader2, RefreshCw, Trophy, X} from 'lucide-react';
import {NumberReadout} from '@bloxwap/hig/react/data';
import {InfoCard, InfoPanel, NotificationCard} from './notification-card';
import {AppleLogo, GoogleLogo, XLogo} from './provider-logos';
import {ClosePayoutCard} from './close-payout-card';
import {VibeTradeCard} from './vibe-trade-card';
import {SwingSignalCard} from './swing-signal-card';
import {toastWidth} from './toast-layout';

function Preview({name, children}:{name:string;children:(dismiss:()=>void)=>ReactNode}) {
 const [visible,setVisible]=useState(true);
 const dismissButton=useRef<HTMLButtonElement>(null);
 const resetButton=useRef<HTMLButtonElement>(null);
 const wasVisible=useRef(visible);
 useEffect(()=>{
  if(wasVisible.current===visible)return;
  wasVisible.current=visible;
  (visible?dismissButton:resetButton).current?.focus();
 },[visible]);
 return <article style={{minWidth:0}}><h3>{name}</h3><div style={{padding:'20px 0',minHeight:100}}>{visible?children(()=>setVisible(false)):<p>Dismissed</p>}</div><button ref={dismissButton} type="button" className="min-h-(--docs-target-size) min-w-(--docs-target-size)" onClick={()=>setVisible(false)}>Dismiss preview</button>{' · '}<button ref={resetButton} type="button" className="min-h-(--docs-target-size) min-w-(--docs-target-size)" onClick={()=>setVisible(true)}>Reset preview</button></article>;
}
const NumberFlow=lazy(()=>import('@bloxwap/hig/react/animated-number').then(module=>({default:module.NumberFlow})));
function Countdown({dismiss}:{dismiss:()=>void}) {
 const [seconds,setSeconds]=useState(120),[end,setEnd]=useState<number|null>(null);
 const [started,setStarted]=useState(false);
 useEffect(()=>{
  if(end===null)return;
  const timer=setInterval(()=>{
   const left=Math.max(0,Math.ceil((end-Date.now())/1000));
   setSeconds(left);
   if(left===0)setEnd(null);
  },1000);
  return ()=>clearInterval(timer);
 },[end]);
 const minutes=Math.floor(seconds/60),remainder=String(seconds%60).padStart(2,'0');
 const reading=<><NumberReadout value={minutes}/>:<span className="hig-number">{remainder}</span></>;
 function toggle(){
  if(end!==null){setEnd(null);return;}
  setStarted(true);
  setEnd(Date.now()+seconds*1000);
 }
 return <><InfoCard tone="info" icon={<Clock size={16}/>} title={<><span aria-hidden="true">{seconds===0?'Market is open':<>Market opens in {started?<Suspense fallback={reading}>
  <NumberFlow value={minutes} trend={-1}/>:<NumberFlow value={seconds%60} trend={-1} digits={{1:{max:5}}} formattedValue={remainder} animateFormatted/>
 </Suspense>:reading}</>}</span><span className="sr-only" role="timer" aria-live="off">{seconds===0?'Market is open.':`Market opens in ${minutes} minutes and ${seconds%60} seconds. ${end===null?(started?'Paused.':'Not started.'):'Running.'}`}</span></>} onClose={dismiss}/>
 <div style={{marginTop:16}}><button type="button" className="min-h-(--docs-target-size) min-w-(--docs-target-size)" onClick={toggle}>{end===null?'Start':'Pause'} countdown</button>{' · '}
 <button type="button" className="min-h-(--docs-target-size) min-w-(--docs-target-size)" onClick={()=>{setEnd(null);setSeconds(120);}}>Reset timer</button></div></>;
}
export default function SpecializedToasts(){
 const [action,setAction]=useState('');const act=(label:string)=>({label,onClick:()=>setAction(`${label} selected (demo)`)});
 return <section aria-label="Specialized toast previews"><h2>Product toast alternatives</h2><p>Demo data and local actions. Countdown uses HIG number animation; mobile-only update states are represented with the web card.</p>
 <div style={{display:'grid',gap:28}}>
 <Preview name="Vibe Trade">{dismiss=><VibeTradeCard shortAssets={['BTC', 'ETH']} longAssets={['SOL', 'HYPE']} onTrade={act('Trade').onClick} onClose={dismiss}/>}</Preview>
 <Preview name="Restricted jurisdiction">{dismiss=><InfoPanel tone="warning" title="Restricted jurisdiction" description="Trading is unavailable in your region." onClose={dismiss}/>}</Preview>
 <Preview name="Papertrade minimums">{dismiss=><InfoPanel tone="warning" title="Minimum $10 margin and $1,000 position (margin × leverage)." onClose={dismiss}/>}</Preview>
 <Preview name="Copy confirmation">{dismiss=><NotificationCard tone="success" icon={<Copy size={16}/>} title="Copied" onClick={dismiss}/>}</Preview>
 {[
  {name:'Checking transfer',title:'Verifying this Solana transfer',description:'Checking the Solana network…',button:'Check again'},
  {name:'Transfer still pending',title:'Verifying this Solana transfer',description:'This transfer could still go through. Check again in a minute.',button:'Check again'},
  {name:'Transfer check unreachable',title:'Verifying this Solana transfer',description:"Can't reach the Solana network to verify whether this transfer can still go through. Check again.",button:'Check again'},
  {name:'Transfer ready for acknowledgment',title:'Check this transfer before retrying',description:'If your balance and activity show it did not go through, you can start a new one.',button:'I checked, allow a new one'},
 ].map(recovery=><Preview key={recovery.name} name={`Mobile recovery — ${recovery.name}`}>{dismiss=>recovery.button?<InfoCard tone="warning" actionLayout="stacked" title={recovery.title} description={`An earlier transfer was never confirmed, and it may have gone through. ${recovery.description}`} action={act(recovery.button)} secondaryAction={{label:'Close',onClick:dismiss}}/>:<InfoPanel tone="warning" title={recovery.title} description={`An earlier transfer was never confirmed, and it may have gone through. ${recovery.description}`} onClose={dismiss}/>}</Preview>)}
 <Preview name="Optional store update">{dismiss=><InfoCard tone="info" title="New version available" action={{...act('Update'), appearance:'badge', icon:<RefreshCw size={16}/>}} onClose={dismiss}/>}</Preview>
 <Preview name="Solana send in progress">{dismiss=><InfoCard tone="info" icon={<Loader2 size={16} className="motion-safe:animate-spin"/>} title={<span>Solana <span className="opacity-40">→</span> Base</span>} onClose={dismiss}/>}</Preview>

 {([{name:'Successful payout — Share Win',pnlUsd:125.50,liquidated:false},{name:'Closed position — loss',pnlUsd:-24.75,liquidated:false},{name:'Liquidated position',pnlUsd:-100,liquidated:true}]).map(payout=><Preview key={payout.name} name={payout.name}>{dismiss=> <ClosePayoutCard pnlUsd={payout.pnlUsd} liquidated={payout.liquidated} onDismiss={dismiss} onShare={()=>setAction(`Share BTC payout ${payout.pnlUsd.toFixed(2)} selected (demo)`)}/>}</Preview>)}
 <Preview name="Market opening countdown">{dismiss=><Countdown dismiss={dismiss}/>}</Preview>
 <Preview name="Sign up / Sign in — Apple, Google, X">{dismiss=><InfoCard tone="info" icon={null} onClose={dismiss} title={<button type="button" className="toast-tone-button flex min-h-(--docs-target-size) w-full items-center gap-2.5 rounded-full px-3 text-left font-bold" onClick={()=>setAction('Sign-in selected (demo)')}><span className="flex items-center pr-0.5">{[AppleLogo,GoogleLogo,XLogo].map((Logo,i)=><span key={i} className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-background bg-muted text-foreground" style={{marginLeft:i?-8:0,zIndex:i+1}}><Logo className="h-4.5 w-4.5"/></span>)}</span><span>Sign up / Sign in</span></button>}/>}</Preview>
 {(['LONG','SHORT'] as const).map(direction=><Preview key={direction} name={`Trend alert — ${direction}`}>{dismiss=><div className={`relative ${toastWidth}`}><button type="button" className="w-full" onClick={()=>setAction(`${direction} signal selected (demo)`)}><SwingSignalCard coin="BTC" leverage={10} direction={direction} confidence={0.8} closeInset label={`BTC ${direction}, 10× leverage, confidence 80%`}/></button><button type="button" onClick={dismiss} aria-label={`Dismiss ${direction} alert`} className="absolute right-3 top-1/2 flex min-h-(--docs-target-size) min-w-(--docs-target-size) -translate-y-1/2 items-center justify-center"><X size={16}/></button></div>}</Preview>)}
 <Preview name="First deposit in Advanced settings">{dismiss=><InfoCard tone="info" title="Deposit $10 to get started" description="Hyperliquid opens your account with your first deposit. Add at least $10 to finish setting up trading." action={{label:'Deposit',onClick:()=>{dismiss();setAction('Deposit selected (demo)');}}} secondaryAction={{label:'Close',onClick:dismiss}}/>}</Preview>
 <Preview name="Deposit to exchange">{dismiss=><InfoCard tone="warning" title="Start Trading" action={{...act('Deposit to exchange'),appearance:'badge'}} onClose={dismiss}/>}</Preview>
 <Preview name="Bridge to exchange">{dismiss=><InfoCard tone="info" title="Start Trading" action={{...act('Bridge to Exchange'),appearance:'badge'}} onClose={dismiss}/>}</Preview>
 <Preview name="Deposits unavailable">{dismiss=><InfoCard tone="info" title="Deposits are temporarily unavailable. Try again shortly." onClose={dismiss}/>}</Preview>
 <Preview name="Deposit detected">{dismiss=><NotificationCard tone="success" title="Deposit detected" description="Your USDC arrived and is being credited to your Exchange." onClick={dismiss}/>}</Preview>
 <Preview name="Funds in an open position">{dismiss=><InfoCard tone="warning" title="Your balance is in your open position — close it to free up funds" onClose={dismiss}/>}</Preview>
 <Preview name="Wallet setup retry">{dismiss=><InfoCard tone="warning" title="Wallet setup didn't finish — retry to start trading" action={{...act('Retry'),appearance:'badge'}} onClose={dismiss}/>}</Preview>
 <Preview name="Withdrawal in progress">{dismiss=><InfoCard tone="info" icon={<Loader2 size={16} className="motion-safe:animate-spin"/>} title={<span>Hyperliquid <span className="opacity-40">→</span> Base</span>} onClose={dismiss}/>}</Preview>
 <Preview name="Stop-loss fee warning">{dismiss=><InfoPanel tone="info" title="Some stops disabled" description="Fees exceed a 5–10% loss. Pick a wider stop or lower leverage." onClose={dismiss}/>}</Preview>
 <Preview name="Tournament started">{dismiss=><NotificationCard tone="success" icon={<Trophy size={16}/>} title="It's live" description="Demo tournament" onClick={dismiss}/>}</Preview>
 <Preview name="Deposit returned">{dismiss=><InfoPanel tone="error" title="Deposit returned" description="The deposit couldn't complete, so it was sent back to your wallet minus network fees." onClose={dismiss}/>}</Preview>
 <Preview name="Ready to trade">{dismiss=><NotificationCard tone="success" title="You're ready to trade" description="Approvals done. Pick a market and tap." onClick={dismiss}/>}</Preview>
 <Preview name="Unconfirmed transfer recovery">{dismiss=><InfoCard tone="error" actionLayout="stacked" title="Check this transfer before retrying" description="An earlier transfer was never confirmed, and it may have gone through. Check your Solana balance and history before sending again." action={act('I checked, allow a new one')} secondaryAction={{label:'Close',onClick:dismiss}}/>}</Preview>
 <Preview name="Network unavailable">{dismiss=><InfoCard tone="error" actionLayout="stacked" title="Can't reach the Solana network" description="Can't reach the Solana network to verify your last send. Check again in a moment." action={act('Check again')} secondaryAction={{label:'Close',onClick:dismiss}}/>}</Preview>
 <Preview name="New version available">{dismiss=><InfoCard tone="info" title="New version available" action={act('Refresh')} onClose={dismiss}/>}</Preview>
 <Preview name="Update downloading">{dismiss=><InfoPanel tone="info" title="Downloading update" description="45% downloaded" onClose={dismiss}/>}</Preview>
 <Preview name="Required update">{dismiss=><InfoPanel tone="warning" title="Update required" description="This version can no longer trade. Update to keep trading." action={act('Update')} onClose={dismiss}/>}</Preview>
 </div><p role="status">{action}</p></section>;
}
