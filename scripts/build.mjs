import {execFile} from 'node:child_process';
import {mkdirSync,existsSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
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

const stripDistComments=async dir=>{
 if(!existsSync(dir))return;
 const files=readdirSync(dir,{recursive:true}).map(String).filter(file=>file.endsWith('.js'));
 await Promise.all(files.map(async file=>{
  const full=join(dir,file);
  const {code}=await transform(readFileSync(full,'utf8'),{loader:'js',legalComments:'none'});
  writeFileSync(full,code);
 }));
};

const compileEntry=async p=>{
 rmSync(`packages/hig/${p}/dist`,{recursive:true,force:true});
 await execInherited(compilerCommand[0],[...compilerCommand.slice(1),'-p',`packages/hig/${p}/tsconfig.json`]);
 await stripDistComments(`packages/hig/${p}/dist`);
 if(p==='tokens'){
  mkdirSync('packages/hig/tokens/dist',{recursive:true});
  const {code}=await transform(readFileSync('packages/hig/tokens/generated/tokens.css','utf8'),{loader:'css',minify:true});
  writeFileSync('packages/hig/tokens/dist/tokens.css',code);
  writeFileSync('packages/hig/tokens/dist/manifest.json',JSON.stringify(JSON.parse(readFileSync('packages/hig/tokens/generated/manifest.json','utf8'))));
 }else if(p==='react'){
  for(const css of ['styles.css','base.css']){
   const src=`packages/hig/react/src/${css}`;
   if(!existsSync(src))continue;
   const {code}=await transform(readFileSync(src,'utf8'),{loader:'css',minify:true});
   writeFileSync(`packages/hig/react/dist/${css}`,code);
  }
 }
};

for(const wave of waves){
 await Promise.all(wave.map(compileEntry));
}
