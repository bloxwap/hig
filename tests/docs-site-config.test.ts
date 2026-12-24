import {it,expect} from 'vitest';
import {readFileSync,readdirSync} from 'node:fs';
import {basePath,origin,resolveSiteConfig} from '../apps/docs/site-config.mjs';

function config(overrides:Record<string,string>={}){
 return resolveSiteConfig({NODE_ENV:'production',...overrides});
}
it('uses one default, with an empty development base and explicit overrides',()=>{
 expect(config()).toEqual(config({NODE_ENV:'test'}));
 expect(config({NODE_ENV:'development'}).basePath).toBe('');
 for(const base of ['', '/custom-123'])expect(config({NODE_ENV:'development',NEXT_PUBLIC_BASE_PATH:base,HIG_DOCS_ORIGIN:'https://docs.example:8443'})).toEqual({basePath:base,origin:'https://docs.example:8443'});
});
it('rejects malformed paths and origins before consumers run',()=>{
 for(const base of ['/custom/','custom','/','//custom','/a/b','/UPPER','/a?b','/a#b','/a b'])expect(()=>config({NEXT_PUBLIC_BASE_PATH:base})).toThrow('NEXT_PUBLIC_BASE_PATH');
 for(const url of ['','https://docs.example/','https://docs.example/path','https://docs.example?x','https://docs.example#x','https://user:pass@docs.example','ftp://docs.example','not a URL'])expect(()=>config({HIG_DOCS_ORIGIN:url})).toThrow('HIG_DOCS_ORIGIN');
});
it('keeps deployment defaults and environment reads in the shared module',()=>{
 const defaults=config();
 const files=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()&&!e.name.startsWith('.')&&!['node_modules','dist','out','content'].includes(e.name)?files(`${dir}/${e.name}`):e.isFile()&&/\.(?:mjs|tsx?)$/.test(e.name)?[`${dir}/${e.name}`]:[]);
 for(const file of [...files('apps/docs'),...files('scripts')].filter(f=>f!=='apps/docs/site-config.mjs')){
  const source=readFileSync(file,'utf8');
  expect(source,file).not.toContain(defaults.origin);
  expect(source,file).not.toMatch(new RegExp(`["'\x60]${defaults.basePath}(?:[/'\x60"]|$)`));
  expect(source,file).not.toMatch(/process\.env\.(?:NEXT_PUBLIC_BASE_PATH|HIG_DOCS_ORIGIN)/);
 }
});
it('preview serves the configured base and rejects paths outside it',async()=>{
 const {spawn}=await import('node:child_process');
 const child=spawn(process.execPath,['scripts/preview-docs.mjs'],{env:{...process.env,HIG_DOCS_PORT:'0'},stdio:'pipe'});
 try{
  const url=await new Promise<string>((resolveUrl,reject)=>{
   let stdout='',stderr='';
   const cleanup=()=>{
    child.stdout?.off('data',onData);
    child.stderr?.off('data',onStderr);
    child.off('error',onError);
    child.off('exit',onExit);
   };
   const onData=(chunk:Buffer)=>{
    stdout+=chunk.toString('utf8');
    const match=/^(http:\/\/127\.0\.0\.1:\d+)/m.exec(stdout);
    if(match){cleanup();resolveUrl(match[1]);}
   };
   const onStderr=(chunk:Buffer)=>{stderr+=chunk.toString('utf8');};
   const onError=(error:Error)=>{cleanup();reject(error);};
   const onExit=(code:number|null,signal:NodeJS.Signals|null)=>{cleanup();reject(new Error(`preview-docs.mjs exited before listening (code=${code}, signal=${signal}): ${stderr.trim()}`));};
   child.stdout?.on('data',onData);
   child.stderr?.on('data',onStderr);
   child.once('error',onError);
   child.once('exit',onExit);
  });
  const response=await fetch(`${url}${basePath}/`);
  expect(response.status).toBe(200);
  if(basePath)expect((await fetch(`${url}/outside/`)).status).toBe(404);
  expect(origin).toMatch(/^https?:\/\//);
 }finally{
  if(child.exitCode===null&&child.signalCode===null){
   const exited=new Promise<void>(resolve=>child.once('exit',()=>resolve()));
   child.kill();
   await exited;
  }
 }
});
