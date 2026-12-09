// Web GestureSheet benchmark: what opening, dragging, releasing and closing the sheet costs in a real engine, and whether
// any of it re-renders React, lays the page out or leaves anything behind.
// Run after `node scripts/build.mjs`: node scripts/perf/gesture-sheet-web.mjs. Prints one JSON object; progress goes to stderr.
// The page is a scaled background ([data-hig-sheet-wrapper]) holding HIG_PERF_ROWS rows (default 1000) in one React.Profiler,
// and a GestureSheet whose content is HIG_PERF_SHEET_ROWS rows (default 200) in another, so a commit of either during a drag is a re-render the drag caused.
// Each case runs unthrottled and with the CPU slowed 4x. HIG_PERF_RATES=1 narrows a run.
// The counts (commits, layouts, style recalculations, listeners, nodes, timers) repeat exactly from run to run and are what
// scripts/perf/check.mjs holds to a budget. Milliseconds are headless Chromium on this machine: read them against each other.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../browser-launcher.mjs';
const root=fileURLToPath(new URL('../..',import.meta.url));
const require=createRequire(`${root}/package.json`);
const {build}=require('esbuild');const {chromium}=require('@playwright/test');
const rows=Number(process.env.HIG_PERF_ROWS??1000),sheetRows=Number(process.env.HIG_PERF_SHEET_ROWS??200),rates=(process.env.HIG_PERF_RATES??'1,4').split(',').map(Number);
const variants=(process.env.HIG_PERF_VARIANTS??'default,snap,dynamic').split(',');
// HIG_PERF_PROFILE=<file> writes a CPU profile of the open/close cycles (open it in Chrome DevTools).
// To find where a cost comes from: HIG_PERF_SCALE=0 leaves the page unscaled behind the sheet, and HIG_PERF_CSS appends a
// stylesheet (for example `.hig-gesture-backdrop{backdrop-filter:none}`) to try one change without editing the package.
const profileTo=process.env.HIG_PERF_PROFILE,scale=process.env.HIG_PERF_SCALE!=='0',extraCss=process.env.HIG_PERF_CSS??'';
const source=`import React,{Profiler,useState} from 'react';import {createRoot} from 'react-dom/client';
import {HIGProvider} from './packages/hig/react/src/provider';
import {GestureSheet} from './packages/hig/react/src/gesture-sheet';
const variant=window.benchVariant;
const count={page:0,sheet:0,host:0};
const onRender=id=>{count[id]++;};
const Rows=React.memo(function Rows({length,prefix}){return <ul className='rows'>{Array.from({length},(_,index)=><li key={index}><span>{prefix} {index}</span> <button type='button'>Open</button></li>)}</ul>;});
function Sheet({open,setOpen}){
 const backendProps={shouldScaleBackground:window.benchScale,...(variant==='snap'?{snapPoints:[.5,1]}:{})};
 return <GestureSheet open={open} onOpenChange={setOpen} title='Markets' enableDynamicSizing={variant==='dynamic'} closeButton={null} backendProps={backendProps}
  contentProps={{className:'bench-sheet'}}>
  <Profiler id='sheet' onRender={onRender}><div className='bench-scroll' data-testid='scroll'><Rows length={window.benchSheetRows} prefix='Market'/></div></Profiler>
 </GestureSheet>;
}
// The page is memoised behind its own Profiler, so a commit counted there is the page re-rendering, not a bailout.
const Page=React.memo(function Page(){return <Profiler id='page' onRender={onRender}><Rows length={window.benchRows} prefix='Row'/></Profiler>;});
function App(){
 const [open,setOpen]=useState(false);
 window.bench.setOpen=setOpen;
 return <HIGProvider>
  <Profiler id='host' onRender={onRender}><Sheet open={open} setOpen={setOpen}/></Profiler>
  <div data-hig-sheet-wrapper><Page/></div>
 </HIGProvider>;
}
const sleep=ms=>new Promise(done=>setTimeout(done,ms));
const frame=()=>new Promise(done=>requestAnimationFrame(()=>done()));
let stamps=null;const tick=now=>{if(stamps===null)return;stamps.push(now);requestAnimationFrame(tick);};
window.bench={count,sleep,frame,
 reset(){count.page=count.sheet=count.host=0;},
 record(){stamps=[];requestAnimationFrame(tick);},
 stop(){const all=stamps;stamps=null;return all.slice(1).map((stamp,index)=>stamp-all[index]);},
 sheet:()=>document.querySelector('.bench-sheet'),
 settled:()=>{const sheet=document.querySelector('.bench-sheet');return !!sheet&&!sheet.style.transition&&sheet.getAnimations().length===0;},
 elements:()=>document.getElementsByTagName('*').length};
createRoot(document.getElementById('root')).render(<App/>);`;
const bundle=await build({stdin:{contents:source,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',alias:{'react-dom/client':'react-dom/profiling'},define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
const css=readFileSync(`${root}/packages/hig/tokens/dist/tokens.css`,'utf8')+readFileSync(`${root}/packages/hig/react/src/styles.css`,'utf8')+
 'body{margin:0;background:var(--hig-background);color:var(--hig-text);font-family:system-ui}.rows{margin:0;padding:0 16px;list-style:none}.rows li{display:flex;justify-content:space-between;align-items:center;height:44px}'+
 '.bench-sheet:not([data-hig-dynamic]){height:70vh}.bench-scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain}[data-hig-dynamic] .bench-scroll{max-height:50vh}'+extraCss;
// Timers still waiting to fire, counted by wrapping the page's own setTimeout before anything else runs.
const timers=`(()=>{const pending=new Set(),set=window.setTimeout,clear=window.clearTimeout;window.setTimeout=(run,delay,...rest)=>{const id=set(()=>{pending.delete(id);run(...rest);},delay);pending.add(id);return id;};window.clearTimeout=id=>{pending.delete(id);clear(id);};window.pendingTimers=()=>pending.size;})();`;
const round=(value,places=2)=>Math.round(value*10**places)/10**places;
const TRAVEL_MS=900,MOVES=40,STEP=6,CYCLES=Number(process.env.HIG_PERF_CYCLES??10);
const result={checkedAt:new Date().toISOString(),rows,sheetRows,moves:MOVES,note:'Frame intervals are headless Chromium on this machine, not a device. Per-move figures are the CDP Performance.getMetrics delta over the drag divided by its pointer moves.',runs:{}};
const browser=await launchBrowser(chromium,{headless:true});
result.chromium=browser.version();
try{
 for(const variant of variants)for(const rate of rates){
  const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.setContent(`<html><head><style>${css}</style><script>window.benchVariant=${JSON.stringify(variant)};window.benchRows=${rows};window.benchScale=${scale};window.benchSheetRows=${sheetRows};${timers}</script></head><body><div id='root'></div></body></html>`);
  await page.addScriptTag({content:bundle.outputFiles[0].text});await page.locator('.rows').first().waitFor();
  const cdp=await page.context().newCDPSession(page);await cdp.send('Performance.enable');await cdp.send('HeapProfiler.enable');await cdp.send('Emulation.setCPUThrottlingRate',{rate});
  const metrics=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(metric=>[metric.name,metric.value]));
  // The travel is left to run before it is checked: polling getAnimations() every frame would force a style recalculation each time.
  const settle=async()=>{await page.waitForTimeout(TRAVEL_MS);await page.waitForFunction(()=>window.bench.settled(),null,{timeout:30000,polling:100});};
  /** What is in the page at rest, after garbage collection. */
  const rest=async()=>{await page.waitForTimeout(300);await cdp.send('HeapProfiler.collectGarbage');await cdp.send('HeapProfiler.collectGarbage');
   const now=await metrics();return {elements:await page.evaluate(()=>window.bench.elements()),nodes:now.Nodes,listeners:now.JSEventListeners,timers:await page.evaluate(()=>window.pendingTimers()),heapKB:round(now.JSHeapUsedSize/1024,0)};};
  /** One measured window around `run` (in Node), its CDP deltas divided by `calls`. */
  const measure=async(calls,run)=>{
   await page.evaluate(()=>{window.bench.reset();window.bench.record();});const before=await metrics();
   await run();
   const gaps=await page.evaluate(()=>window.bench.stop()),after=await metrics(),count=await page.evaluate(()=>({...window.bench.count}));
   const per=name=>(after[name]-before[name])/calls;
   return {calls,frames:gaps.length,over16_7:gaps.filter(gap=>gap>16.7).length,over33:gaps.filter(gap=>gap>33).length,worstFrameMs:round(Math.max(0,...gaps),1),
    scriptMsPerCall:round(per('ScriptDuration')*1000,3),taskMsPerCall:round(per('TaskDuration')*1000,3),layoutMsPerCall:round(per('LayoutDuration')*1000,3),styleMsPerCall:round(per('RecalcStyleDuration')*1000,3),
    layoutsPerCall:round(per('LayoutCount')),styleRecalcsPerCall:round(per('RecalcStyleCount')),
    pageCommits:count.page,sheetCommits:count.sheet,hostCommits:count.host};
  };
  const open=async()=>{await page.evaluate(()=>window.bench.setOpen(true));await page.locator('.bench-sheet').waitFor();await settle();};
  const close=async()=>{await page.evaluate(()=>window.bench.setOpen(false));await page.waitForTimeout(TRAVEL_MS);await page.waitForFunction(()=>!window.bench.sheet(),null,{timeout:30000,polling:100});};
  /** A drag on the handle, one pointer move per frame: `MOVES` moves of `step` px, down only or down then back up. */
  const drag=async(step,{release=true,back=false}={})=>{
   const box=await page.locator('.bench-sheet [data-hig-sheet-handle]').boundingBox(),x=box.x+box.width/2;let y=box.y+box.height/2;
   await page.mouse.move(x,y);await page.mouse.down();
   for(let index=0;index<MOVES;index++){y+=back&&index>=MOVES/2?-step:step;await page.mouse.move(x,y);await page.evaluate(()=>window.bench.frame());}
   if(release)await page.mouse.up();
  };
  const run={};process.stderr.write(`gesture-sheet ${variant} at ${rate}x\n`);
  const start=await rest();
  // 1. Open: from the host setting `open` to the sheet at rest on its detent.
  run.open=await measure(1,open);
  // 2. A drag down and back up, so it ends where it began: what one pointer move costs. Measured without the release.
  run.drag=await measure(MOVES,()=>drag(STEP,{release:false,back:true}));
  // 3. The release and the travel back to the detent.
  run.release=await measure(1,async()=>{await page.mouse.up();await settle();});
  // 4. A flick past the closing line: the release closes the sheet through the host.
  run.dismiss=await measure(1,async()=>{await drag(STEP*3);await page.waitForTimeout(TRAVEL_MS);await page.waitForFunction(()=>!window.bench.sheet(),null,{timeout:30000,polling:100});});
  // 5. Ten open/close cycles: is anything left behind?
  await open();await close();const warm=await rest();
  if(profileTo){await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:100});await cdp.send('Profiler.start');}
  run.cycles10=await measure(CYCLES,async()=>{for(let index=0;index<CYCLES;index++){await open();await close();}});
  if(profileTo){const {profile}=await cdp.send('Profiler.stop');(await import('node:fs')).writeFileSync(`${profileTo}.${variant}@${rate}x.cpuprofile`,JSON.stringify(profile));}
  const end=await rest();
  run.cycles10.leftBehind={elements:end.elements-warm.elements,nodes:end.nodes-warm.nodes,listeners:end.listeners-warm.listeners,timers:end.timers-warm.timers,heapKB:end.heapKB-warm.heapKB};
  run.atRest={start,warm,end};
  if(errors.length)throw new Error(`${variant} at ${rate}x: ${errors.join('; ')}`);
  result.runs[`${variant}@${rate}x`]=run;await page.close();
 }
}finally{await browser.close();}
console.log(JSON.stringify(result,null,1));
