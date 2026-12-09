// GestureSheet's pure work, per frame and per release: the shared worklet arithmetic in contracts and the native scroll-handoff
// guard, timed in Node from the built output (run `node scripts/build.mjs` first). Prints one JSON object of operations per
// second and microseconds per operation.
//
//   node scripts/perf/gesture-sheet-model.mjs            every case, 400 ms each in five slices, the fastest slice reported
//   node scripts/perf/gesture-sheet-model.mjs --ms=1000  longer samples
import {fileURLToPath} from 'node:url';
const dist=name=>import(fileURLToPath(new URL(`../../packages/hig/${name}`,import.meta.url)));
const sheet=await dist('contracts/dist/gesture-sheet.js'),native=await dist('native/dist/gesture-sheet-model.js');
const budget=Math.max(50,Number(process.argv.find(argument=>argument.startsWith('--ms='))?.slice(5))||400);

const freeRaw=Array.from({length:512},(_,index)=>120+index*(520/512));
const topRaw=Array.from({length:512},(_,index)=>79-index*(200/512));
const lockedRaw=Array.from({length:512},(_,index)=>401+index*(380/512));
const backdropPos=Array.from({length:512},(_,index)=>80+index*(720/512));
const scrollOffsets=Array.from({length:512},(_,index)=>index&1?0:40);
const scrollTravels=Array.from({length:512},(_,index)=>(index%25)-12);
const placementPos=Array.from({length:512},(_,index)=>90+index*(630/512));
const flickPos=Array.from({length:512},(_,index)=>index&1?460:340);
const flickVel=Array.from({length:512},(_,index)=>index&1?900:-900);
const throwVel=Array.from({length:512},(_,index)=>index&1?2600:-2600);
const rooms=Array.from({length:512},(_,index)=>600+(index&255)*1.2);
const positions3=[80,400,600];
const snapPoints3=['25%',400,'90%'];

let cursor=0;
let sink=0;
// The best of five slices: other work on the machine only ever adds time, so the fastest slice is the truest.
function time(run){
 for(let warm=0;warm<500;warm++)sink+=run();
 let best=Infinity;
 for(let slice=0;slice<5;slice++){
  let operations=0;const started=performance.now();let elapsed=0;
  while(elapsed<budget/5){for(let batch=0;batch<200;batch++)sink+=run();operations+=200;elapsed=performance.now()-started;}
  best=Math.min(best,elapsed/operations);
 }
 return {opsPerSec:Math.round(1000/best),usPerOp:Math.round(best*1e6)/1e3};
}

const cases={
 // Per-frame UI-thread drag worklets.
 'dragPosition (free)':()=>sheet.dragPosition(freeRaw[cursor++&511],80,400,800,true),
 'dragPosition (top rubber-band)':()=>sheet.dragPosition(topRaw[cursor++&511],80,400,800,true),
 'dragPosition (locked bottom rubber-band)':()=>sheet.dragPosition(lockedRaw[cursor++&511],80,400,800,false),
 'backdropProgress':()=>sheet.backdropProgress(backdropPos[cursor++&511],400,800),
 'scrollerOwnsDrag':()=>{const index=cursor++&511;return native.scrollerOwnsDrag(1,80,80,80,scrollOffsets[index],scrollTravels[index])?1:0;},
 // Release settling arithmetic (placement, flick, throw).
 'releaseTarget (placement)':()=>sheet.releaseTarget(placementPos[cursor++&511],50,positions3,800,true,400,false,800),
 'releaseTarget (flick)':()=>{const index=cursor++&511;return sheet.releaseTarget(flickPos[index],flickVel[index],positions3,800,true,400,false,800);},
 'releaseTarget (throw)':()=>{const index=cursor++&511;return sheet.releaseTarget(flickPos[index],throwVel[index],positions3,800,true,400,false,800);},
 // Detent geometry and prop validation.
 'detentHeights (3 detents)':()=>sheet.detentHeights(snapPoints3,rooms[cursor++&511]).length,
 'validateSnapPoints (3 detents)':()=>{sheet.validateSnapPoints(snapPoints3,1);return 1;},
};

const result={checkedAt:new Date().toISOString(),node:process.version,msPerCase:budget,cases:{}};
for(const [name,run] of Object.entries(cases))result.cases[name]=time(run);
if(!Number.isFinite(sink))throw new Error('benchmark produced nothing');
console.log(JSON.stringify(result,null,1));
