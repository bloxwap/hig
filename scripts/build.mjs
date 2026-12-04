import {execFile} from 'node:child_process';
import {mkdirSync,copyFileSync,existsSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {promisify} from 'node:util';
import {transform} from 'esbuild';
import {compilerCommand} from './compiler.mjs';
import {buildOrder,entryGraph} from './build-order.mjs';

const runFile=promisify(execFile);
async function execInherited(file,args){
 try{
  const {stdout,stderr}=await runFile(file,args,{maxBuffer:32*1024*1024});
  if(stdout)process.stdout.write(stdout);
  if(stderr)process.stderr.write(stderr);
 }catch(error){
  if(error.stdout)process.stdout.write(error.stdout);
  if(error.stderr)process.stderr.write(error.stderr);
  throw error;
 }
}

const graph=entryGraph();
const ordered=buildOrder(graph);
for(const p of ordered){
 if(!existsSync(`packages/hig/${p}/tsconfig.json`))throw new Error(`Missing packages/hig/${p}/tsconfig.json`);
}
// Group entries into dependency-first topological waves so independent packages compile in parallel (#182).
const depth=new Map();
for(const p of ordered){
 const deps=graph[p]??[];
 depth.set(p,deps.length?Math.max(...deps.map(d=>depth.get(d)))+1:0);
}
const waves=[];
for(const p of ordered){
 const level=depth.get(p);
 (waves[level]??=[]).push(p);
}

const compileEntry=async p=>{
 rmSync(`packages/hig/${p}/dist`,{recursive:true,force:true});
 await execInherited(compilerCommand[0],[...compilerCommand.slice(1),'-p',`packages/hig/${p}/tsconfig.json`]);
 if(p==='tokens'){
  mkdirSync('packages/hig/tokens/dist',{recursive:true});
  for(const f of ['tokens.css','manifest.json'])copyFileSync(`packages/hig/tokens/generated/${f}`,`packages/hig/tokens/dist/${f}`);
 }else if(p==='react'){
  for(const css of ['styles.css','base.css']){
   const src=`packages/hig/react/src/${css}`;
   if(!existsSync(src))continue;
   const {code}=await transform(readFileSync(src,'utf8'),{loader:'css',minify:true});
   writeFileSync(`packages/hig/react/dist/${css}`,code);
  }
 }
};

let webBuild;
const webDeps=new Set(['tokens','contracts','feedback','react','chart']);
const built=new Set();
for(const wave of waves){
 const tasks=wave.map(async p=>{await compileEntry(p);built.add(p);});
 // Once every web entry is compiled, build fixtures/web in parallel with the remaining native wave.
 if(!webBuild&&[...webDeps].every(d=>built.has(d))){
  webBuild=execInherited(process.execPath,['node_modules/vite/bin/vite.js','build','fixtures/web']);
 }
 await Promise.all(tasks);
}
if(!webBuild)webBuild=execInherited(process.execPath,['node_modules/vite/bin/vite.js','build','fixtures/web']);
await webBuild;
