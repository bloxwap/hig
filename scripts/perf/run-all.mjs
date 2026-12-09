// Unified offline benchmark runner for @bloxwap/hig: executes all 6 pure-model
// micro-benchmarks (number-flow, gesture-sheet, avatar, confetti, qr-code, toast) plus an
// esbuild minified/gzip/brotli bundle-size census for key package subpaths.
//
//   node scripts/perf/run-all.mjs                 human summary table
//   node scripts/perf/run-all.mjs --json          structured JSON only
//   node scripts/perf/run-all.mjs --out=file.json write JSON report to disk
//   node scripts/perf/run-all.mjs --only=number-flow,bundles
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {brotliCompressSync,constants as zlibConstants,gzipSync} from 'node:zlib';
import {build} from 'esbuild';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const args=process.argv.slice(2);
const jsonOnly=args.includes('--json');
const outPath=args.find(a=>a.startsWith('--out='))?.slice(6);
const msArg=args.find(a=>a.startsWith('--ms='));
const onlyArg=args.find(a=>a.startsWith('--only='))?.slice(7);
const selected=onlyArg?new Set(onlyArg.split(',').map(s=>s.trim()).filter(Boolean)):null;
const want=name=>!selected||selected.has(name);

function parseLastJson(output){
 const trimmed=output.trim();
 if(trimmed.startsWith('{'))return JSON.parse(trimmed);
 const lines=trimmed.split(/\r?\n/);
 for(let i=lines.length-1;i>=0;i--){
  const line=lines[i].trim();
  if(line.startsWith('{'))return JSON.parse(line);
 }
 throw new Error(`No JSON object found in benchmark output:\n${trimmed.slice(-400)}`);
}

function runModel(name,nodeArgs,script,scriptArgs=[]){
 const start=performance.now();
 const stdout=execFileSync(process.execPath,[...nodeArgs,resolve(root,'scripts/perf',script),...scriptArgs],{
  cwd:root,
  encoding:'utf8',
  maxBuffer:32*1024*1024,
 });
 return {durationMs:Math.round(performance.now()-start),data:parseLastJson(stdout)};
}

const bundleSpecs=[
 '@bloxwap/hig/tokens',
 '@bloxwap/hig/contracts/format',
 '@bloxwap/hig/contracts/decimal',
 '@bloxwap/hig/contracts/number-flow',
 '@bloxwap/hig/contracts/gesture-sheet',
 '@bloxwap/hig/contracts/qr',
 '@bloxwap/hig/contracts/confetti',
 '@bloxwap/hig/contracts/avatar',
 '@bloxwap/hig/contracts/toast',
 '@bloxwap/hig/feedback',
 '@bloxwap/hig/react/provider',
 '@bloxwap/hig/react/button',
 '@bloxwap/hig/react/field',
 '@bloxwap/hig/react/animated-number',
 '@bloxwap/hig/react/qr-code',
 '@bloxwap/hig/react/toast',
 '@bloxwap/hig/react/gesture-sheet',
 '@bloxwap/hig/react/blocks/swap-block',
 '@bloxwap/hig/chart',
];

const cssAssets=[
 ['tokens.css','packages/hig/tokens/dist/tokens.css'],
 ['base.css','packages/hig/react/dist/base.css'],
 ['styles.css','packages/hig/react/dist/styles.css'],
];

function compressSizes(bytes){
 const gzip=gzipSync(bytes,{level:9}).length;
 const brotli=brotliCompressSync(bytes,{params:{[zlibConstants.BROTLI_PARAM_QUALITY]:11}}).length;
 return {minified:bytes.length,gzip,brotli};
}

async function measureBundles(){
 const manifest=JSON.parse(readFileSync(resolve(root,'packages/hig/package.json'),'utf8'));
 const external=[
  ...Object.keys(manifest.peerDependencies??{}),
  'react/jsx-runtime',
  'react-dom/*',
  'react-native/*',
  'expo-*',
  '@bloxwap/chart/*',
  '@bloxwap/icons/*',
  '@bloxwap/sfx/*',
  '@bloxwap/haptic/*',
  'sonner',
  'node:*',
 ];
 const entries={};
 for(const specifier of bundleSpecs){
  const result=await build({
   stdin:{contents:`export * from '${specifier}';`,resolveDir:root,sourcefile:'bench-entry.js'},
   write:false,
   bundle:true,
   minify:true,
   format:'esm',
   platform:'neutral',
   conditions:['import','default'],
   external,
   loader:{'.css':'empty','.svg':'empty','.ttf':'empty','.wav':'empty','.mp3':'empty'},
   logLevel:'silent',
  });
  entries[specifier]=compressSizes(result.outputFiles[0].contents);
 }
 const css={};
 for(const [label,rel] of cssAssets){
  const full=resolve(root,rel);
  if(!existsSync(full))continue;
  const bytes=readFileSync(full);
  css[label]={raw:bytes.length,...compressSizes(bytes)};
 }
 return {entries,css};
}

const report={
 checkedAt:new Date().toISOString(),
 node:process.version,
 platform:`${process.platform}-${process.arch}`,
 models:{},
 bundles:null,
};

if(want('number-flow'))report.models.numberFlow=runModel('number-flow',[],'number-flow-model.mjs',msArg?[msArg]:[]);
if(want('gesture-sheet'))report.models.gestureSheet=runModel('gesture-sheet',[],'gesture-sheet-model.mjs',msArg?[msArg]:[]);
if(want('avatar'))report.models.avatar=runModel('avatar',['--expose-gc'],'avatar-model.mjs');
if(want('confetti'))report.models.confetti=runModel('confetti',[],'confetti-model.mjs');
if(want('qr-code'))report.models.qrCode=runModel('qr-code',[],'qr-code-model.mjs');
if(want('toast'))report.models.toast=runModel('toast',[],'toast-model.mjs');
if(want('bundles'))report.bundles=await measureBundles();

if(outPath)writeFileSync(resolve(root,outPath),JSON.stringify(report,null,2)+'\n');

if(jsonOnly){
 console.log(JSON.stringify(report,null,2));
}else{
 const fmt=n=>typeof n==='number'?n.toLocaleString('en-US'):String(n);
 console.log(`@bloxwap/hig offline benchmark (${report.node}, ${report.platform})`);
 if(report.models.numberFlow){
  const c=report.models.numberFlow.data.cases;
  console.log(`\n[number-flow] (${report.models.numberFlow.durationMs} ms)`);
  for(const key of [
   'Intl.NumberFormat: format on a kept formatter',
   'contracts formatNumber (currency)',
   'contracts formatSignedNumber (percent, exceptZero)',
   'web createAnimatedNumberModel (currency)',
   'web createAnimatedNumberModel (percent, exceptZero)',
   'web createAnimatedNumberTransitions',
   'contracts numberFlowDeltas (6 places)',
  ]){
   if(c[key])console.log(`  ${key.padEnd(54)} ${fmt(c[key].opsPerSec).padStart(12)} ops/s  (${c[key].usPerOp} us)`);
  }
 }
 if(report.models.gestureSheet){
  const c=report.models.gestureSheet.data.cases;
  console.log(`\n[gesture-sheet] (${report.models.gestureSheet.durationMs} ms)`);
  for(const [key,value] of Object.entries(c)){
   console.log(`  ${key.padEnd(54)} ${fmt(value.opsPerSec).padStart(12)} ops/s  (${value.usPerOp} us)`);
  }
 }
 if(report.models.avatar){
  const d=report.models.avatar.data;
  console.log(`\n[avatar] (${report.models.avatar.durationMs} ms)`);
  console.log(`  beamHash (addresses)                                   ${fmt(d.hash.addresses.perSecond).padStart(12)} ops/s  (${d.hash.addresses.nsPerCall} ns)`);
  console.log(`  beamAvatar (tokens/addresses)                          ${fmt(d.describe.tokens.addresses.perSecond).padStart(12)} ops/s  (${d.describe.tokens.addresses.nsPerCall} ns, ${d.describe.tokens.addresses.bytesPerCall} B)`);
  console.log(`  list500Ms                                              ${String(d.list500Ms).padStart(12)} ms`);
 }
 if(report.models.confetti){
  const d=report.models.confetti.data;
  console.log(`\n[confetti] (${report.models.confetti.durationMs} ms)`);
  for(const engine of ['node','hermes']){
   const p=d[engine]?.pieces300;
   if(!p)continue;
   console.log(`  ${engine.padEnd(6)} 300 pieces: create ${fmt(p.create.piecesPerSecond)}/s | flight ${fmt(p.flight.piecesPerSecond)}/s | pose ${fmt(p.pose.piecesPerSecond)}/s | style ${fmt(p.style.piecesPerSecond)}/s (${p.style.bytesPerPiece} B)`);
  }
 }
 if(report.models.qrCode){
  const d=report.models.qrCode.data;
  const w=d.wallet;
  const p500=d.rows?.find(x=>x.bytes===500&&x.errorCorrection==='high');
  console.log(`\n[qr-code] (${report.models.qrCode.durationMs} ms)`);
  console.log(`  wallet (42B high, arena)                               ${fmt(w.opsPerSec).padStart(12)} ops/s  (${w.medianMs} ms med, ${w.pathLength} chars)`);
  if(p500)console.log(`  500B high                                              encode ${p500.encode.medianMs} ms | geometry ${p500.geometry.medianMs} ms (${p500.pathLength} chars)`);
 }
 if(report.models.toast){
  const d=report.models.toast.data;
  console.log(`\n[toast] (${report.models.toast.durationMs} ms)`);
  for(const sz of ['3','16','64']){
   console.log(`  size ${sz.padStart(2)}: add ${fmt(d.store[sz].add).padStart(10)}/s | restackCollapsed ${fmt(d.layout[sz].restackCollapsed).padStart(10)}/s | restackExpanded ${fmt(d.layout[sz].restackExpanded).padStart(10)}/s`);
  }
 }
 if(report.bundles){
  console.log('\n[bundles] (esbuild min / gzip-9 / brotli-11 bytes)');
  for(const [spec,sz] of Object.entries(report.bundles.entries)){
   console.log(`  ${spec.padEnd(40)} ${fmt(sz.minified).padStart(8)} B min | ${fmt(sz.gzip).padStart(7)} B gz | ${fmt(sz.brotli).padStart(7)} B br`);
  }
  for(const [label,sz] of Object.entries(report.bundles.css)){
   console.log(`  css/${label.padEnd(36)} ${fmt(sz.raw).padStart(8)} B raw | ${fmt(sz.gzip).padStart(7)} B gz | ${fmt(sz.brotli).padStart(7)} B br`);
  }
 }
}
