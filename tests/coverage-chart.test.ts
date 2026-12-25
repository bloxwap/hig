import {afterEach,describe,expect,it,vi} from 'vitest';
import {
 ALTIMETER_TWEEN_IDLE,
 smoothTrail,
 tickSpacingFor,
 trailPoints,
} from '../packages/hig/chart/src/altimeter-model';
import {targetCrossings} from '../packages/hig/chart/src/altimeter-targets';
import {liveSegments,trailTiles,type TrailSpace} from '../packages/hig/chart/src/altimeter-trail';
import {bitcoinPrice} from '../packages/hig/chart/src/bitcoin-price';
import {championsLeagueWinner,nextChampionsLeagueQuestion} from '../packages/hig/chart/src/champions-league';
import {historyPath,trailFade} from '../packages/hig/chart/src/chart-renderer';
import {labelBounds,outcomeScale} from '../packages/hig/chart/src/outcome-model';
import {drawPlusGrid} from '../packages/hig/chart/src/plus-grid';
import type {Outcome} from '../packages/hig/chart/src/outcome-model';

class RecordingPath {
 readonly ops:[string,...unknown[]][]=[];
 constructor(readonly source?:RecordingPath){}
 moveTo(x:number,y:number){this.ops.push(['moveTo',x,y]);}
 lineTo(x:number,y:number){this.ops.push(['lineTo',x,y]);}
 bezierCurveTo(...args:number[]){this.ops.push(['bezierCurveTo',...args]);}
 closePath(){this.ops.push(['closePath']);}
}

interface MockSocket {
 url:string;
 sent:string[];
 closed:boolean;
 onopen?:()=>void;
 onmessage?:(event:{data:string})=>void;
 onclose?:()=>void;
 close():void;
}

function stubWebSocket(){
 const sockets:MockSocket[]=[];
 vi.stubGlobal('WebSocket',class {
  sent:string[]=[];
  closed=false;
  onopen?:()=>void;
  onmessage?:(event:{data:string})=>void;
  onclose?:()=>void;
  constructor(public url:string){sockets.push(this);}
  send(text:string){this.sent.push(text);}
  close(){this.closed=true;}
 });
 return sockets;
}

afterEach(()=>{
 vi.useRealTimers();
 vi.restoreAllMocks();
 vi.unstubAllGlobals();
});

describe('outcome-model coverage',()=>{
 it('expands upward when low is already at zero and scales excessive insets proportionally',()=>{
  expect(outcomeScale([0.001])).toEqual({low:0,high:0.04,step:0.01});
  expect(labelBounds(100,30,{top:50,bottom:50})).toEqual({top:35,bottom:65});
 });
});

describe('altimeter-targets coverage',()=>{
 it('handles unsorted immutable targets on both sides of price and NaN target levels',()=>{
  const tracker=targetCrossings({immutableTargets:true});
  const levels=[
   {id:'b2',price:95},
   {id:'b1',price:90},
   {id:'a1',price:105},
   {id:'a2',price:110},
   {id:'nan',price:Number.NaN},
  ];
  expect(tracker.update(100,levels)).toEqual([]);
  expect(tracker.update(106,levels)).toEqual([levels[2]]);
 });
});

describe('altimeter-model coverage',()=>{
 it('covers 2x and 10x sub-cent tick spacing steps',()=>{
  expect(tickSpacingFor(15)).toBeCloseTo(0.002,10);
  expect(tickSpacingFor(80)).toBeCloseTo(0.01,10);
 });

 it('covers empty, single-point, zero-dx, and Fritsch-Carlson overshoot-clamping trails',()=>{
  const ops:string[]=[];
  const sink={
   moveTo:()=>ops.push('moveTo'),
   lineTo:()=>ops.push('lineTo'),
   bezierCurveTo:()=>ops.push('bezierCurveTo'),
  };
  smoothTrail([],sink);
  expect(ops).toEqual([]);

  smoothTrail([[5,10]],sink);
  expect(ops).toEqual(['moveTo']);

  ops.length=0;
  smoothTrail([[0,10],[0,20],[10,30]],sink);
  expect(ops).toEqual(['moveTo','bezierCurveTo','bezierCurveTo']);

  ops.length=0;
  smoothTrail([[0,0],[1,100],[2,101],[3,200]],sink);
  expect(ops).toEqual(['moveTo','bezierCurveTo','bezierCurveTo','bezierCurveTo']);
 });

 it('falls back to fraction 0 when edge interpolation spans non-positive time',()=>{
  const points=trailPoints([{t:100,p:10},{t:Number.NaN,p:20}],1000,0,10,p=>p);
  expect(points[0]).toEqual([0,10]);
 });
});

describe('plus-grid Path2D caching coverage',()=>{
 it('caches Path2D tiles and invalidates on width, height, row length, or row value changes',()=>{
  vi.stubGlobal('Path2D',RecordingPath);
  const strokes:RecordingPath[]=[];
  const ctx={
   lineCap:'',
   strokeStyle:'',
   lineWidth:0,
   save:vi.fn(),
   translate:vi.fn(),
   stroke:vi.fn((path:RecordingPath)=>{strokes.push(path);}),
   restore:vi.fn(),
  } as unknown as CanvasRenderingContext2D;

  drawPlusGrid(ctx,200,100,-10,'#222');
  drawPlusGrid(ctx,200,100,-20,'#222');
  expect(strokes[0]).toBe(strokes[1]);

  drawPlusGrid(ctx,250,100,-20,'#222');
  expect(strokes[2]).not.toBe(strokes[1]);

  drawPlusGrid(ctx,250,120,-20,'#222');
  expect(strokes[3]).not.toBe(strokes[2]);

  drawPlusGrid(ctx,250,120,-20,'#222',[20,60]);
  expect(strokes[4]).not.toBe(strokes[3]);

  drawPlusGrid(ctx,250,120,-25,'#222',[20,60]);
  expect(strokes[5]).toBe(strokes[4]);

  drawPlusGrid(ctx,250,120,-25,'#222',[20,75]);
  expect(strokes[6]).not.toBe(strokes[5]);

  // Non-finite or non-positive dimensions/phase early-return without hanging or mutating canvas state.
  const countBefore=strokes.length;
  for(const [w,h,p] of [[Number.POSITIVE_INFINITY,100,0],[200,Number.POSITIVE_INFINITY,0],[200,100,Number.NEGATIVE_INFINITY],[0,100,0],[200,-10,0]] as const){
   drawPlusGrid(ctx,w,h,p,'#222');
  }
  expect(strokes).toHaveLength(countBefore);

  // Huge negative finite phase wraps safely even in the non-Path2D fallback.
  vi.stubGlobal('Path2D',undefined);
  const fallbackCtx={lineCap:'',strokeStyle:'',lineWidth:0,beginPath:vi.fn(),moveTo:vi.fn(),lineTo:vi.fn(),stroke:vi.fn()} as unknown as CanvasRenderingContext2D;
  drawPlusGrid(fallbackCtx,100,100,-1e12,'#222');
  expect(fallbackCtx.stroke).toHaveBeenCalledTimes(1);
 });
});

describe('chart-renderer coverage',()=>{
 it('clears gradient cache after 64 scroll offsets and returns undefined when all ticks are offscreen',()=>{
  const gradient={addColorStop:vi.fn()};
  const ctx={
   beginPath:vi.fn(),
   moveTo:vi.fn(),
   lineTo:vi.fn(),
   bezierCurveTo:vi.fn(),
   createLinearGradient:vi.fn(()=>gradient),
  } as unknown as CanvasRenderingContext2D;
  const ticks=[{t:0,p:100}];

  for(let i=0;i<=65;i++)trailFade(ctx,ticks,0,200,'#ff0000',i*2);
  expect(ctx.createLinearGradient).toHaveBeenCalledTimes(66);

  expect(historyPath(ctx,ticks,100_000,0,100,p=>p,0,1)).toBeUndefined();

  vi.stubGlobal('Path2D',RecordingPath);
  expect(historyPath(ctx,ticks,100_000,0,100,p=>p,0,1)).toBeUndefined();
 });
});

describe('altimeter-trail coverage',()=>{
 const space:TrailSpace={t0:10_000,p0:100,spacing:0.01};

 it('emits a hold segment before a tween start time',()=>{
  const segments=liveSegments(
   [{at:0,state:{from:100,to:105,start:50,tangent:0}}],
   0,
   100,
  );
  expect(segments[0]).toEqual([0,100,50/3,100,50-50/3,100,50,100]);
  expect(segments[1][0]).toBe(50);
  expect(segments[1][6]).toBe(100);
 });

 it('covers uninitialized views, current getter, future retargets, stale eviction, and empty patches',()=>{
  const trail=trailTiles({tile:20,pixel:2});
  expect(trail.current).toBe(0);
  expect(trail.view(10_000,{span:260,height:600,display:100})).toEqual({tiles:[],live:null,area:null});

  trail.start(space);
  expect(trail.view(10_000,{span:260,height:600,display:100})).toEqual({tiles:[],live:null,area:null});

  // Retarget without seeding: settled is empty so edge falls back to visibleFrom.
  trail.retarget(ALTIMETER_TWEEN_IDLE,10_000);
  const unseeded=trail.view(10_000,{span:260,height:600,display:100,basis:99});
  expect(unseeded.live).toBeNull();
  expect(unseeded.area).toBeNull();

  // Seed, add a future retarget past `now + lookahead`, and render area so liveAt breaks early.
  trail.reset();
  trail.start(space,1);
  expect(trail.current).toBe(1);
  trail.seed(10_000,100,5000);
  trail.retarget({from:100,to:101,start:15_000,tangent:0},15_000);
  const withFuture=trail.view(10_500,{span:260,height:600,display:100,basis:99.98});
  expect(withFuture.area).not.toBeNull();

  // Jump far ahead so tiles before visibleFrom are skipped and stale settled segments are pruned.
  const jumped=trail.view(35_000,{span:260,height:600,display:101});
  expect(jumped.tiles.length).toBeGreaterThan(0);

  // Switch to NaN tween state and advance so frozen tiles have empty parts (patch returns null, drawn is null).
  trail.reset();
  trail.start(space);
  trail.seed(10_000,100,1000);
  trail.retarget(ALTIMETER_TWEEN_IDLE,10_000);
  const emptyDrawn=trail.view(20_000,{span:260,height:600,display:100,basis:99});
  expect(emptyDrawn.tiles).toEqual([]);
  expect(emptyDrawn.live).toBeNull();
  expect(emptyDrawn.area).toBeNull();

  // Negative lookahead triggers !(right > left) in patch.
  const narrow=trailTiles({tile:20,pixel:2,lookahead:-5000});
  narrow.start(space);
  narrow.seed(10_000,100,5000);
  expect(narrow.view(10_000,{span:260,height:600,display:100}).live).toBeNull();
 });
});

describe('bitcoin-price coverage',()=>{
 it('returns a no-op stop function when WebSocket is unavailable',()=>{
  vi.stubGlobal('WebSocket',undefined);
  const stop=bitcoinPrice(vi.fn());
  expect(()=>stop()).not.toThrow();
 });

 it('handles empty BBO payloads, silence deadlines, reconnects, stale sockets, and stopping inside onStale',()=>{
  vi.useFakeTimers();
  const sockets=stubWebSocket();
  const prices:number[]=[];
  const onStale=vi.fn();
  const stop=bitcoinPrice(p=>prices.push(p),onStale);

  // Missing bbo field and invalid price levels.
  sockets[0].onmessage?.({data:JSON.stringify({channel:'bbo',data:{}})});
  sockets[0].onmessage?.({data:JSON.stringify({channel:'bbo',data:{bbo:[null,{px:'0'},{px:'-5'}]}})});
  expect(prices).toEqual([]);

  // Extreme finite bid/ask pair computes midpoint without overflowing to Infinity.
  sockets[0].onmessage?.({data:JSON.stringify({channel:'bbo',data:{bbo:[{px:'1e308'},{px:'1e308'}]}})});
  expect(prices).toEqual([1e308]);
  prices.length=0;

  // 30s silence closes socket; closing triggers onStale and reconnect after 1s.
  vi.advanceTimersByTime(30_000);
  expect(sockets[0].closed).toBe(true);
  sockets[0].onclose?.();
  expect(onStale).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(2);

  // Messages and close events on the old socket are ignored.
  sockets[0].onmessage?.({data:JSON.stringify({channel:'bbo',data:{bbo:[{px:'100'}]}})}) ;
  sockets[0].onclose?.();
  expect(prices).toEqual([]);
  expect(onStale).toHaveBeenCalledTimes(1);

  // Messages after stop are ignored.
  stop();
  sockets[1].onmessage?.({data:JSON.stringify({channel:'bbo',data:{bbo:[{px:'200'}]}})}) ;
  expect(prices).toEqual([]);

  // Stopping synchronously inside onStale causes the scheduled reconnect to exit on `if(stopped)return;`.
  let stopFromStale:()=>void=()=>{};
  const sockets2=stubWebSocket();
  stopFromStale=bitcoinPrice(vi.fn(),()=>stopFromStale());
  sockets2[0].onclose?.();
  vi.advanceTimersByTime(2000);
  expect(sockets2).toHaveLength(1);
 });
});

describe('champions-league coverage',()=>{
 const uclQuestion=(question:number,deadline:string,namedOutcomes:number[])=>({
  question,
  name:'template:sportsTournamentWinner',
  description:`competition:UEFA Champions League|resolutionDeadline:${deadline}`,
  namedOutcomes,
 });

 it('returns empty field when description lacks key',()=>{
  expect(
   nextChampionsLeagueQuestion([{question:1,name:'template:sportsTournamentWinner',description:'no-keys',namedOutcomes:[1]}]),
  ).toBeUndefined();
 });

 it('returns no-op stop function when fetch or WebSocket is unavailable',()=>{
  vi.stubGlobal('fetch',undefined);
  const stop1=championsLeagueWinner(vi.fn());
  expect(()=>stop1()).not.toThrow();

  vi.unstubAllGlobals();
  vi.stubGlobal('WebSocket',undefined);
  const stop2=championsLeagueWinner(vi.fn());
  expect(()=>stop2()).not.toThrow();
 });

 it('covers full meta refresh, orderbook parsing, throttling, reconnects, errors, and aborting in flight',async()=>{
  vi.useFakeTimers();
  const sockets=stubWebSocket();
  const responses:(()=>Promise<{ok:boolean;status:number;json:()=>Promise<unknown>}>)[]=[];
  const fetchMock=vi.fn(()=>{
   const next=responses.shift();
   if(!next)return Promise.reject(new Error('unexpected fetch'));
   return next();
  });
  vi.stubGlobal('fetch',fetchMock);

  const snapshots:(readonly Outcome[])[]=[];
  const onStale=vi.fn();

  // 1) Initial refresh: missing `questions` -> no question found -> schedules 15m refresh.
  responses.push(()=>Promise.resolve({ok:true,status:200,json:async()=>({})}));
  const stop=championsLeagueWinner(list=>snapshots.push(list),onStale);
  await vi.advanceTimersByTimeAsync(0);
  expect(sockets).toHaveLength(0);

  // 2) Next refresh after 15m: UCL question with known club, unknown club, missing participant, missing listing, and null mids.
  responses.push(()=>Promise.resolve({
   ok:true,
   status:200,
   json:async()=>({
    questions:[uclQuestion(10,'20270601',[1,2,3,4])],
    outcomes:[
     {outcome:1,name:'o1',description:'participant:Barcelona'},
     {outcome:2,name:'o2',description:'participant:Inter Milan'},
     {outcome:3,name:'o3',description:'other:none'},
    ],
   }),
  }));
  responses.push(()=>Promise.resolve({
   ok:true,
   status:200,
   json:async()=>({'#10':'0.30','#20':'0.20','#30':'0'}),
  }));
  await vi.advanceTimersByTimeAsync(15*60_000);
  await vi.advanceTimersByTimeAsync(1);
  expect(sockets).toHaveLength(1);
  expect(snapshots).toHaveLength(1);
  // Sorted with BAR (0.30), Inter Milan (0.20), #30 (null), #40 (null), Other (null).
  expect(snapshots[0].map(o=>o.label)).toEqual(['BAR','Inter Milan','#30','#40','Other']);
  expect(snapshots[0].at(-1)?.price).toBeNull();

  // Open socket subscribes to listed coins only (skips `other`).
  sockets[0].onopen?.();
  expect(sockets[0].sent).toHaveLength(4);
  expect(JSON.parse(sockets[0].sent[0])).toEqual({method:'subscribe',subscription:{type:'l2Book',coin:'#10'}});

  // Malformed, non-l2Book, missing levels, unknown coin, bad bid, bad ask messages.
  sockets[0].onmessage?.({data:'{bad json'});
  sockets[0].onmessage?.({data:JSON.stringify({channel:'subscriptionResponse',data:{}})});
  sockets[0].onmessage?.({data:JSON.stringify({channel:'l2Book',data:{coin:'#10'}})});
  sockets[0].onmessage?.({data:JSON.stringify({channel:'l2Book',data:{coin:'#999',levels:[[{px:'0.1'}],[{px:'0.2'}]]}})});
  sockets[0].onmessage?.({data:JSON.stringify({channel:'l2Book',data:{coin:'#10',levels:[[{px:'0'}],[{px:'0.2'}]]}})});
  sockets[0].onmessage?.({data:JSON.stringify({channel:'l2Book',data:{coin:'#10',levels:[[{px:'0.1'}],[{px:'0'}]]}})});

  // Valid book updates for #30 and #40 within the same throttle window (hits pending guard).
  sockets[0].onmessage?.({data:JSON.stringify({channel:'l2Book',data:{coin:'#30',levels:[[{px:'0.10'}],[{px:'0.20'}]]}})});
  sockets[0].onmessage?.({data:JSON.stringify({channel:'l2Book',data:{coin:'#40',levels:[[{px:'0.05'}],[{px:'0.15'}]]}})});
  await vi.advanceTimersByTimeAsync(500);
  expect(snapshots).toHaveLength(2);
  expect(snapshots[1].find(o=>o.id==='other')?.price).toBeCloseTo(1-0.3-0.2-0.15-0.1,6);

  // Silence deadline closes socket after 30s -> triggers onclose -> onStale + reconnect in 5s.
  await vi.advanceTimersByTimeAsync(30_000);
  expect(sockets[0].closed).toBe(true);
  sockets[0].onclose?.();
  expect(onStale).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(5000);
  expect(sockets).toHaveLength(2);

  // Stale socket[0] messages & closes are ignored.
  sockets[0].onmessage?.({data:JSON.stringify({channel:'l2Book',data:{coin:'#10',levels:[[{px:'0.4'}],[{px:'0.6'}]]}})});
  sockets[0].onclose?.();
  expect(onStale).toHaveBeenCalledTimes(1);

  // Next 15m refresh returns the SAME question (no new socket) -> then 15m later fails with HTTP 503 -> exponential backoff.
  responses.push(()=>Promise.resolve({
   ok:true,
   status:200,
   json:async()=>({questions:[uclQuestion(10,'20270601',[1])]}),
  }));
  // Advance to the exact 15m refresh mark (35_501ms already elapsed since the previous refresh).
  await vi.advanceTimersByTimeAsync(15*60_000-35_501);
  expect(sockets).toHaveLength(2);

  // Non-OK HTTP status triggers catch, onStale, and 4s backoff retry.
  responses.push(()=>Promise.resolve({ok:false,status:503,json:async()=>({})}));
  await vi.advanceTimersByTimeAsync(15*60_000);
  expect(onStale).toHaveBeenCalledTimes(2);

  // Backoff retry after 4s returns a NEW season question with missing `meta.outcomes`, replacing socket during an active reconnect timer.
  sockets[1].onclose?.();
  expect(onStale).toHaveBeenCalledTimes(3);
  responses.push(()=>Promise.resolve({
   ok:true,
   status:200,
   json:async()=>({questions:[uclQuestion(11,'20280601',[5])]}),
  }));
  responses.push(()=>Promise.resolve({
   ok:true,
   status:200,
   json:async()=>({'#50':'0.4'}),
  }));
  // 4s triggers refresh (new socket[2]), then 1s later socket[1]'s 5s reconnect fires with socket !== live!
  await vi.advanceTimersByTimeAsync(4000);
  expect(sockets).toHaveLength(3);
  await vi.advanceTimersByTimeAsync(1500);
  expect(sockets).toHaveLength(3);

  // Stop while active: subsequent socket message & close are ignored.
  stop();
  sockets[2].onmessage?.({data:JSON.stringify({channel:'l2Book',data:{coin:'#50',levels:[[{px:'0.4'}],[{px:'0.6'}]]}})});
  sockets[2].onclose?.();
 });

 it('handles stopping during in-flight fetches, rejected fetches after stop, and stopping inside onStale',async()=>{
  vi.useFakeTimers();
  const sockets=stubWebSocket();

  // Case A: stop while first fetch (outcomeMeta) is pending.
  let resolveMeta!:(value:unknown)=>void;
  vi.stubGlobal('fetch',vi.fn(()=>new Promise(resolve=>{resolveMeta=resolve;})));
  const stopA=championsLeagueWinner(vi.fn(),vi.fn());
  stopA();
  resolveMeta({ok:true,status:200,json:async()=>({questions:[uclQuestion(1,'2027',[1])]})});
  await vi.advanceTimersByTimeAsync(0);
  expect(sockets).toHaveLength(0);

  // Case B: stop while second fetch (allMids) is pending.
  let resolveMids!:(value:unknown)=>void;
  let calls=0;
  vi.stubGlobal('fetch',vi.fn(()=>{
   calls++;
   if(calls===1)return Promise.resolve({ok:true,status:200,json:async()=>({questions:[uclQuestion(2,'2027',[1])]})});
   return new Promise(resolve=>{resolveMids=resolve;});
  }));
  const stopB=championsLeagueWinner(vi.fn(),vi.fn());
  await vi.advanceTimersByTimeAsync(0);
  stopB();
  resolveMids({ok:true,status:200,json:async()=>({'#10':'0.5'})});
  await vi.advanceTimersByTimeAsync(0);
  expect(sockets).toHaveLength(0);

  // Case C: fetch rejects after stop (hits !stopped false in catch and post-try).
  let rejectFetch!:(reason?:unknown)=>void;
  const onStaleC=vi.fn();
  vi.stubGlobal('fetch',vi.fn(()=>new Promise((_,reject)=>{rejectFetch=reject;})));
  const stopC=championsLeagueWinner(vi.fn(),onStaleC);
  stopC();
  rejectFetch(new Error('aborted'));
  await vi.advanceTimersByTimeAsync(0);
  expect(onStaleC).not.toHaveBeenCalled();

  // Case D: onStale synchronously calls stop during onclose -> reconnect callback sees stopped === true.
  let stopD:()=>void=()=>{};
  let callsD=0;
  vi.stubGlobal('fetch',vi.fn(()=>{
   callsD++;
   if(callsD===1)return Promise.resolve({ok:true,status:200,json:async()=>({questions:[uclQuestion(3,'2027',[1])]})});
   return Promise.resolve({ok:true,status:200,json:async()=>({'#10':'0.5'})});
  }));
  stopD=championsLeagueWinner(vi.fn(),()=>stopD());
  await vi.advanceTimersByTimeAsync(0);
  expect(sockets).toHaveLength(1);
  sockets[0].onclose?.();
  await vi.advanceTimersByTimeAsync(6000);
  expect(sockets).toHaveLength(1);
 });

 it('ignores prototype-chain participant names, non-finite prices, and caps outcome subscriptions',async()=>{
  vi.useFakeTimers();
  const sockets=stubWebSocket();
  const snapshots:(readonly Outcome[])[]=[];
  const ids=Array.from({length:12},(_,i)=>i+1);
  const meta={
   questions:[uclQuestion(99,'20270601',ids)],
   outcomes:[
    {outcome:1,name:'o1',description:'participant:__proto__'},
    {outcome:2,name:'o2',description:'participant:constructor'},
    {outcome:3,name:'o3',description:'participant:toString'},
    ...ids.slice(3).map(id=>({outcome:id,name:`o${id}`,description:`participant:Club ${id}`})),
   ],
  };
  const mids:Record<string,string>={
   '#10':'0.40',
   '#20':'Infinity',
   '#30':'0.25',
  };
  let call=0;
  vi.stubGlobal('fetch',vi.fn(()=>Promise.resolve({ok:true,status:200,json:async()=>++call===1?meta:mids})));
  const stop=championsLeagueWinner(list=>snapshots.push(list));
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(1);
  expect(snapshots).toHaveLength(1);
  // Capped to 9 listed outcomes + Other = 10 total.
  expect(snapshots[0]).toHaveLength(10);
  const proto=snapshots[0].find(o=>o.id==='#10');
  const ctor=snapshots[0].find(o=>o.id==='#20');
  const toStr=snapshots[0].find(o=>o.id==='#30');
  expect(proto?.label).toBe('__proto__');
  expect(typeof proto?.label).toBe('string');
  expect(ctor?.label).toBe('constructor');
  expect(ctor?.price).toBeNull();
  expect(toStr?.label).toBe('toString');

  // Non-finite orderbook levels are ignored, and WS subscribes to at most 9 listed coins.
  sockets[0].onopen?.();
  expect(sockets[0].sent).toHaveLength(9);
  sockets[0].onmessage?.({data:JSON.stringify({channel:'l2Book',data:{coin:'#10',levels:[[{px:'Infinity'}],[{px:'0.5'}]]}})});
  sockets[0].onmessage?.({data:JSON.stringify({channel:'l2Book',data:{coin:'#10',levels:[[{px:'0.5'}],[{px:'Infinity'}]]}})});
  await vi.advanceTimersByTimeAsync(600);
  expect(snapshots).toHaveLength(1);

  // Extreme finite bid/ask midpoint does not overflow to Infinity.
  sockets[0].onmessage?.({data:JSON.stringify({channel:'l2Book',data:{coin:'#10',levels:[[{px:'1e308'}],[{px:'1e308'}]]}})});
  await vi.advanceTimersByTimeAsync(600);
  expect(snapshots).toHaveLength(2);
  expect(snapshots[1].find(o=>o.id==='#10')?.price).toBe(1e308);
  stop();
 });
});
