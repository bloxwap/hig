// Performance budget gate: runs the benchmarks, reads the figures that matter from them, and fails when one is past its budget
// in scripts/perf/budgets.json.
//
//   node scripts/perf/check.mjs              check every budget (npm run bench:check)
//   node scripts/perf/check.mjs --update     write budgets.json from this run, with the slack below (npm run bench:update)
//   node scripts/perf/check.mjs --only=bundles,gesture-sheet,number-flow
//   node scripts/perf/check.mjs --report=evidence/perf-report.json
//
// Run after `node scripts/build.mjs`. Three kinds of figure, held three ways:
//  - counts (React commits, layouts, style recalculations, listeners, nodes and timers left behind) repeat exactly from run to
//    run, so they are held to what they are now, with at most a sliver of room where Chromium varies by one;
//  - sizes (bundle and stylesheet bytes) are deterministic and held within SIZE_SLACK of now; allocation per call is read off
//    the heap between collections, which moves by a fifth from run to run, so it is held within ALLOC_SLACK;
//  - speeds (operations a second, milliseconds) depend on the machine. Each run times a fixed CPU workload first and scales
//    every speed budget by how fast this machine is against the one the budgets were written on, then allows SPEED_SLACK,
//    so a busy or slower runner passes and an algorithm that has become four times as slow does not. On a loaded machine a
//    timing moves by up to three times between runs; the counts, which do not move, are what catch the subtler regressions.
// A budget that should move (a feature that rightly costs more) is moved by `--update` in the same change, where review sees it.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const budgetsPath=resolve(root,'scripts/perf/budgets.json');
const args=process.argv.slice(2);
const update=args.includes('--update');
const reportPath=args.find(arg=>arg.startsWith('--report='))?.slice(9);
const onlyArg=args.find(arg=>arg.startsWith('--only='))?.slice(7);
const groups=['models','bundles','gesture-sheet','number-flow'];
const selected=new Set(onlyArg?onlyArg.split(',').map(value=>value.trim()).filter(Boolean):groups);
for(const group of selected)if(!groups.includes(group))throw new Error(`Unknown group ${group}: use ${groups.join(', ')}`);
const SIZE_SLACK=0.02,ALLOC_SLACK=0.6,SPEED_SLACK=0.25,MS_SLACK=4;

/**
 * Runs a second of a fixed mix of the work the benchmarks do (arithmetic, strings, arrays, maps): the fastest of seven, since
 * other work on the machine only ever slows a run down. It is taken before and after the benchmarks and the faster kept.
 */
function calibrate(){
 const run=()=>{
  let sink=0;const map=new Map(),list=[];
  for(let index=0;index<200_000;index++){
   const key=`k${index%512}`;map.set(key,(map.get(key)??0)+index);list.push(Math.sqrt(index)*1.5);
   if(list.length>256)sink+=list.splice(0,128).reduce((sum,value)=>sum+value,0);
  }
  return sink+map.size;
 };
 for(let index=0;index<3;index++)run();
 const rates=[];
 for(let round=0;round<7;round++){const start=performance.now();run();rates.push(1000/(performance.now()-start));}
 return Math.max(...rates);
}

function parseLastJson(output){
 const trimmed=output.trim();
 if(trimmed.startsWith('{')){
  try{return JSON.parse(trimmed);}catch{/* fall through to scan trailing JSON object */}
 }
 const lines=trimmed.split(/\r?\n/);
 for(let index=lines.length-1;index>=0;index--){
  if(!lines[index].trimStart().startsWith('{'))continue;
  try{return JSON.parse(lines.slice(index).join('\n'));}catch{/* keep scanning upward for the opening brace */}
 }
 throw new Error(`No JSON object found in benchmark output:\n${trimmed.slice(-400)}`);
}

function runJson(script,scriptArgs=[],env={}){
 const stdout=execFileSync(process.execPath,[resolve(root,script),...scriptArgs],{cwd:root,encoding:'utf8',maxBuffer:64*1024*1024,env:{...process.env,...env},stdio:['ignore','pipe','inherit']});
 return parseLastJson(stdout);
}

function groupOf(name){
 return /^gesture-sheet (?:default|snap|dynamic)@/.test(name)?'gesture-sheet'
  :/^number-flow (?:flow|slide)@/.test(name)?'number-flow'
  :/^(?:bundle|css) /.test(name)?'bundles'
  :'models';
}
const isPlatformSkipped=name=>process.platform!=='darwin'&&name.startsWith('confetti hermes ');

// Each figure: its value, and how it is held. `count` exact (with `room`), `size` within SIZE_SLACK above, `alloc` within
// ALLOC_SLACK above, `rate` a floor
// (higher is better), `ms` a ceiling (lower is better).
const figures=[];
const add=(name,kind,value,room=0)=>{
 if(typeof value!=='number'||!Number.isFinite(value))throw new Error(`Non-finite benchmark figure for "${name}": ${String(value)}`);
 figures.push({name,kind,value,room});
};

let calibration=calibrate();

if(selected.has('models')||selected.has('bundles')){
 const only=[...selected.has('models')?['number-flow','gesture-sheet','avatar','confetti','qr-code','toast']:[],...selected.has('bundles')?['bundles']:[]];
 process.stderr.write(`models and bundles: ${only.join(', ')}\n`);
 const report=runJson('scripts/perf/run-all.mjs',['--json',`--only=${only.join(',')}`]);
 const {numberFlow,gestureSheet,avatar,confetti,qrCode,toast}=report.models;
 if(numberFlow)for(const [name,value] of Object.entries(numberFlow.data.cases))add(`number-flow ${name} ops/s`,'rate',value.opsPerSec);
 if(gestureSheet)for(const [name,value] of Object.entries(gestureSheet.data.cases))add(`gesture-sheet-model ${name} ops/s`,'rate',value.opsPerSec);
 if(avatar){
  add('avatar beamHash ops/s','rate',avatar.data.hash.addresses.perSecond);
  add('avatar beamAvatar ops/s','rate',avatar.data.describe.tokens.addresses.perSecond);
  add('avatar beamAvatar bytes/call','alloc',avatar.data.describe.tokens.addresses.bytesPerCall);
 }
 if(confetti)for(const engine of ['node','hermes']){
  const pieces=confetti.data[engine]?.pieces300;if(!pieces)continue;
  for(const stage of ['create','flight','pose','style'])add(`confetti ${engine} 300 ${stage} pieces/s`,'rate',pieces[stage].piecesPerSecond);
  add(`confetti ${engine} 300 style bytes/piece`,'alloc',pieces.style.bytesPerPiece);
 }
 if(qrCode){
  add('qr-code wallet ops/s','rate',qrCode.data.wallet.opsPerSec);
  add('qr-code wallet path chars','count',qrCode.data.wallet.pathLength);
  const large=qrCode.data.rows?.find(row=>row.bytes===500&&row.errorCorrection==='high');
  if(large){add('qr-code 500B high encode ms','ms',large.encode.medianMs);add('qr-code 500B high geometry ms','ms',large.geometry.medianMs);}
 }
 if(toast)for(const size of ['3','16','64']){
  add(`toast ${size} add ops/s`,'rate',toast.data.store[size].add);
  add(`toast ${size} restackCollapsed ops/s`,'rate',toast.data.layout[size].restackCollapsed);
  add(`toast ${size} restackExpanded ops/s`,'rate',toast.data.layout[size].restackExpanded);
 }
 if(report.bundles){
  for(const [spec,size] of Object.entries(report.bundles.entries))add(`bundle ${spec} gzip B`,'size',size.gzip);
  for(const [label,size] of Object.entries(report.bundles.css))add(`css ${label} gzip B`,'size',size.gzip);
 }
}

if(selected.has('gesture-sheet')){
 process.stderr.write('gesture-sheet web\n');
 const report=runJson('scripts/perf/gesture-sheet-web.mjs',[],{HIG_PERF_RATES:'1,4'});
 for(const [run,result] of Object.entries(report.runs)){
  const throttled=run.endsWith('@4x');
  // A drag is the sheet's transform and the overlay's opacity on every move, and nothing else: no React, no layout.
  for(const phase of ['drag','release']){
   for(const commits of ['pageCommits','sheetCommits','hostCommits'])add(`gesture-sheet ${run} ${phase} ${commits}`,'count',result[phase][commits]);
   add(`gesture-sheet ${run} ${phase} layouts/call`,'count',result[phase].layoutsPerCall);
  }
  add(`gesture-sheet ${run} dismiss pageCommits`,'count',result.dismiss.pageCommits);
  add(`gesture-sheet ${run} dismiss sheetCommits`,'count',result.dismiss.sheetCommits);
  add(`gesture-sheet ${run} dismiss layouts/call`,'count',result.dismiss.layoutsPerCall);
  add(`gesture-sheet ${run} drag style recalcs/move`,'count',result.drag.styleRecalcsPerCall,0.1);
  // Opening renders the content once and lays the page out at most twice; the page behind is never re-rendered.
  add(`gesture-sheet ${run} open pageCommits`,'count',result.open.pageCommits);
  add(`gesture-sheet ${run} open sheetCommits`,'count',result.open.sheetCommits);
  add(`gesture-sheet ${run} open hostCommits`,'count',result.open.hostCommits);
  add(`gesture-sheet ${run} open layouts`,'count',result.open.layoutsPerCall);
  add(`gesture-sheet ${run} cycle pageCommits/cycle`,'count',result.cycles10.pageCommits/result.cycles10.calls);
  add(`gesture-sheet ${run} cycle hostCommits/cycle`,'count',result.cycles10.hostCommits/result.cycles10.calls);
  // Ten opens and closes leave nothing behind. Chromium's node count can differ by one between collections.
  const left=result.cycles10.leftBehind;
  for(const kind of ['elements','listeners','timers'])add(`gesture-sheet ${run} cycles left ${kind}`,'count',left[kind]);
  add(`gesture-sheet ${run} cycles left nodes`,'count',left.nodes,2);
  // Time on the main thread, with the CPU slowed 4x where it is nearest a phone. Scaled like every speed.
  if(throttled){
   add(`gesture-sheet ${run} drag script ms/move`,'ms',result.drag.scriptMsPerCall);
   add(`gesture-sheet ${run} drag task ms/move`,'ms',result.drag.taskMsPerCall);
   add(`gesture-sheet ${run} open task ms`,'ms',result.open.taskMsPerCall);
   add(`gesture-sheet ${run} cycle task ms`,'ms',result.cycles10.taskMsPerCall);
  }
 }
}

if(selected.has('number-flow')){
 // Forty figures, each given a new value every 100 ms: a ticker board, the heaviest thing NumberFlow is asked to do. Its
 // motion blur parses each turn's keyframes once; parsing them for every strip made this five times the script it is now.
 process.stderr.write('number-flow web\n');
 const report=runJson('scripts/perf/number-flow-web.mjs',['--only=tickers,unchanged','--runs=3','--stat=min']);
 for(const [throttle,rate] of [['cpuThrottle1x','1x'],['cpuThrottle4x','4x']]){
  for(const motion of ['flow','slide']){
   const tickers=report[throttle]?.[motion]?.tickers,unchanged=report[throttle]?.[motion]?.unchanged;
   if(!tickers||!unchanged)continue;
   add(`number-flow ${motion}@${rate} tickers commits/tick`,'count',tickers.perTick.commits,0.3);
   // Keyframes parsed a tick. The blur's are parsed once a turn, not once a strip (110 a tick before), and the rest repeat
   // within a few as figures join rolls in flight at slightly different moments.
   add(`number-flow ${motion}@${rate} tickers blur parses/tick`,'count',tickers.perTick.blurParses,0.5);
   add(`number-flow ${motion}@${rate} tickers keyframe parses/tick`,'count',tickers.perTick.keyframeParses,Math.ceil(tickers.perTick.keyframeParses*0.05));
   add(`number-flow ${motion}@${rate} tickers nodes left`,'count',tickers.atRest.nodes);
   add(`number-flow ${motion}@${rate} tickers animations left`,'count',tickers.atRest.animations);
   // A re-render with the values a figure already shows draws nothing: no layout, no style.
   add(`number-flow ${motion}@${rate} unchanged layouts/tick`,'count',unchanged.perTick.layouts);
   add(`number-flow ${motion}@${rate} unchanged style recalcs/tick`,'count',unchanged.perTick.styleRecalcs);
   if(rate==='4x'){
    add(`number-flow ${motion}@${rate} tickers script ms/tick`,'ms',tickers.perTick.scriptMs);
    add(`number-flow ${motion}@${rate} tickers task ms/tick`,'ms',tickers.perTick.taskMs);
   }
  }
 }
}

calibration=Math.max(calibration,calibrate());
if(!Number.isFinite(calibration)||calibration<=0)throw new Error(`Invalid benchmark calibration: ${String(calibration)}`);
process.stderr.write(`calibration ${Math.round(calibration)} runs/s\n`);

const round=(value,places=3)=>Math.round(value*10**places)/10**places;
if(update){
 const previous=(()=>{try{return JSON.parse(readFileSync(budgetsPath,'utf8'));}catch{return null;}})();
 const budgets={};
 for(const [name,entry] of Object.entries(previous?.budgets??{})){
  if(!selected.has(groupOf(name))||isPlatformSkipped(name))budgets[name]=entry;
 }
 // Updating some groups keeps the others' speed budgets, so this run's speeds are written as if measured on the machine those
 // were: a run on a machine twice as fast writes rates halved and times doubled.
 const hasPrevCal=typeof previous?.calibration==='number'&&Number.isFinite(previous.calibration)&&previous.calibration>0;
 const base=onlyArg&&hasPrevCal?previous.calibration:calibration,scale=base/calibration;
 for(const {name,kind,value,room} of figures){
  if(kind==='count')budgets[name]={kind,max:round(value+room)};
  else if(kind==='size')budgets[name]={kind,max:Math.ceil(value*(1+SIZE_SLACK))};
  else if(kind==='alloc')budgets[name]={kind,max:Math.ceil(value*(1+ALLOC_SLACK))};
  else if(kind==='rate')budgets[name]={kind,min:round(value*scale*SPEED_SLACK,0)};
  else budgets[name]={kind,max:round(value/scale*MS_SLACK)};
 }
 const sorted=Object.fromEntries(Object.entries(budgets).sort(([a],[b])=>a.localeCompare(b)));
 writeFileSync(budgetsPath,JSON.stringify({
  note:'Written by `npm run bench:update` (scripts/perf/check.mjs). Counts are held as they are; sizes within 2%, allocations within 60%; speeds are scaled by `calibration` against the machine that runs the check, then allowed a quarter of the rate or four times the time.',
  calibration:round(base,1),platform:`${process.platform}-${process.arch}`,node:process.version,updatedAt:new Date().toISOString().slice(0,10),budgets:sorted,
 },null,1)+'\n');
 console.log(`Wrote ${Object.keys(sorted).length} budgets to scripts/perf/budgets.json (calibration ${round(base,1)}, this run ${round(calibration,1)}).`);
 process.exit(0);
}

const file=JSON.parse(readFileSync(budgetsPath,'utf8'));
if(typeof file.calibration!=='number'||!Number.isFinite(file.calibration)||file.calibration<=0){
 throw new Error(`Invalid calibration in scripts/perf/budgets.json: ${String(file.calibration)}`);
}
// Below 1 this machine is slower than the one the budgets were written on, so speed limits scale down via `Math.min(speed, 1)`;
// faster machines (`speed > 1`) clamp to 1 and are held to the unscaled baseline budgets.
const speed=calibration/file.calibration;
const rows=[],failures=[],seen=new Set();
for(const {name,kind,value} of figures){
 seen.add(name);
 const budget=file.budgets[name];
 if(!budget){rows.push({name,value,limit:'no budget',ok:true,missing:true});continue;}
 let limit,ok;
 if(kind==='rate'){limit=budget.min*Math.min(speed,1);ok=value>=limit;}
 else if(kind==='ms'){limit=budget.max/Math.min(speed,1);ok=value<=limit;}
 else{limit=budget.max;ok=value<=limit+1e-9;}
 rows.push({name,value,limit:round(limit),ok});
 if(!ok)failures.push({name,value,limit:round(limit),kind});
}
// A budget nothing measured any more is a check that silently stopped running.
const orphaned=Object.keys(file.budgets).filter(name=>!seen.has(name)&&selected.has(groupOf(name))&&!isPlatformSkipped(name));
const missing=rows.filter(row=>row.missing);
for(const row of rows)console.log(`${row.ok?'ok  ':'FAIL'} ${row.name.padEnd(64)} ${String(row.value).padStart(14)}  ${row.missing?'no budget':`(${failures.some(f=>f.name===row.name)?'limit':'budget'} ${row.limit})`}`);
console.log(`\nspeed ${round(speed,2)}x the budget machine (calibration ${round(calibration,1)} vs ${file.calibration}); ${rows.length-failures.length-missing.length} within budget, ${failures.length} over, ${missing.length} without a budget, ${orphaned.length} budgets not measured.`);
if(reportPath){mkdirSync(dirname(resolve(root,reportPath)),{recursive:true});writeFileSync(resolve(root,reportPath),JSON.stringify({checkedAt:new Date().toISOString(),calibration,speed,rows,failures,orphaned},null,1)+'\n');}
if(missing.length)console.log(`Without a budget (run npm run bench:update and commit budgets.json):\n  ${missing.map(row=>row.name).join('\n  ')}`);
if(orphaned.length)console.log(`Budgets nothing measured (remove them with npm run bench:update, or restore the benchmark):\n  ${orphaned.join('\n  ')}`);
if(failures.length){
 console.log('\nOver budget:');
 for(const {name,value,limit,kind} of failures)console.log(`  ${name}: ${value} ${kind==='rate'?'<':'>'} ${limit}`);
 console.log('\nFix the regression, or, if the cost is intended, move the budget with npm run bench:update in the same change.');
}
process.exit(failures.length||missing.length||orphaned.length?1:0);
