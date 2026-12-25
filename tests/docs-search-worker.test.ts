import {afterEach,expect,it,vi} from 'vitest';
import type {SearchRequest,SearchReply} from '../apps/docs/components/search.worker';

afterEach(()=>{vi.unstubAllGlobals();vi.resetModules();});

const sampleIndex=[
 {title:'Financial data',url:'/docs/guides/components/financial-data',keywords:'financial data metrics numbers tables precision'},
 {title:'AccountBlock',url:'/docs/components/account-block',breadcrumbs:['Blocks'],keywords:'account block Summarize an account balance and its holdings.'},
 {title:'AssetsBlock',url:'/docs/components/assets-block',breadcrumbs:['Blocks'],keywords:'assets block holdings portfolio balances'},
 {title:'Component catalog',url:'/docs/catalog',keywords:'catalog components widgets ui library'},
];

it('runs only the newest waiting query and settles every request during a cold index load',async()=>{
 const postMessage=vi.fn<(reply:SearchReply)=>void>();
 const worker={postMessage,onmessage:undefined as unknown as (event:{data:SearchRequest})=>void};
 let release!:()=>void;
 const loading=new Promise<void>(resolve=>{release=resolve;});
 const fetchMock=vi.fn(async()=>{await loading;return new Response(JSON.stringify(sampleIndex),{status:200});});
 vi.stubGlobal('self',worker);
 vi.stubGlobal('fetch',fetchMock);
 await import('../apps/docs/components/search.worker');
 for(const [id,query] of ['p','pr','pre','prec','precision'].entries()){
  worker.onmessage({data:{id,query,from:'/search.json'}});
 }
 release();
 await vi.waitFor(()=>expect(postMessage).toHaveBeenCalledTimes(5));
 expect(fetchMock).toHaveBeenCalledTimes(1);
 const replies=postMessage.mock.calls.map(([reply])=>reply).sort((a,b)=>a.id-b.id);
 expect(replies.map(reply=>'results' in reply?reply.results.length:-1)).toEqual([0,0,0,0,1]);
 expect(replies[4]).toEqual({id:4,results:[{type:'page',id:'/docs/guides/components/financial-data',url:'/docs/guides/components/financial-data',content:'Financial data'}]});

 // Failed index load reports error, evicts cache entry, and recovers on retry.
 fetchMock.mockRejectedValueOnce(new Error('Index unavailable'));
 worker.onmessage({data:{id:5,query:'account',from:'/missing.json'}});
 await vi.waitFor(()=>expect(postMessage).toHaveBeenCalledWith({id:5,error:'Index unavailable'}));

 fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(sampleIndex),{status:200}));
 worker.onmessage({data:{id:6,query:'holdings',from:'/missing.json'}});
 await vi.waitFor(()=>expect(postMessage).toHaveBeenCalledWith({
  id:6,
  results:[
   {type:'page',id:'/docs/components/account-block',url:'/docs/components/account-block',content:'AccountBlock',breadcrumbs:['Blocks']},
   {type:'page',id:'/docs/components/assets-block',url:'/docs/components/assets-block',content:'AssetsBlock',breadcrumbs:['Blocks']},
  ],
 }));

 // Generic "components" term is stripped when paired with a specific term, and kept when searched alone.
 worker.onmessage({data:{id:7,query:'account components',from:'/search.json'}});
 await vi.waitFor(()=>expect(postMessage).toHaveBeenCalledWith({
  id:7,
  results:[{type:'page',id:'/docs/components/account-block',url:'/docs/components/account-block',content:'AccountBlock',breadcrumbs:['Blocks']}],
 }));
 worker.onmessage({data:{id:8,query:'components',from:'/search.json'}});
 await vi.waitFor(()=>expect(postMessage).toHaveBeenCalledWith({
  id:8,
  results:[{type:'page',id:'/docs/catalog',url:'/docs/catalog',content:'Component catalog'}],
 }));

 // Malformed index payload reports an error rather than throwing unhandled, and malformed entries are skipped.
 fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({not:'an-array'}),{status:200}));
 worker.onmessage({data:{id:9,query:'account',from:'/bad.json'}});
 await vi.waitFor(()=>expect(postMessage).toHaveBeenCalledWith({id:9,error:'Invalid search index format'}));

 fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([null,{title:42,url:'/x'},sampleIndex[0]]),{status:200}));
 worker.onmessage({data:{id:10,query:'financial',from:'/mixed.json'}});
 await vi.waitFor(()=>expect(postMessage).toHaveBeenCalledWith({
  id:10,
  results:[{type:'page',id:'/docs/guides/components/financial-data',url:'/docs/guides/components/financial-data',content:'Financial data'}],
 }));
});
