import {basePath as base,origin} from '../apps/docs/site-config.mjs';
import {execFile,execFileSync} from 'node:child_process';
import {readFileSync,readdirSync,rmdirSync,statSync,writeFileSync,mkdirSync,cpSync,rmSync} from 'node:fs';
import {basename,dirname,join,sep} from 'node:path';
import {promisify} from 'node:util';
const runFile=promisify(execFile);
function walkFiles(dir){
 return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walkFiles(join(dir,entry.name)):[join(dir,entry.name)]);
}
function pruneUnreferencedChunks(distDir){
 const chunkRoot=join(distDir,'_next','static','chunks');
 const textPattern=/\.(?:html|js|json|txt|css)$/;
 let removedFiles=0,removedBytes=0;
 for(;;){
  const all=walkFiles(distDir);
  const chunks=all.filter(file=>file.startsWith(chunkRoot+sep)&&file.endsWith('.js'));
  const corpus=all.filter(file=>textPattern.test(file)).map(file=>({file,content:readFileSync(file,'utf8')}));
  let prunedThisPass=0;
  for(const chunk of chunks){
   const baseName=basename(chunk);
   const hashMatch=/[-.]([0-9a-f]{16})\.js$/.exec(baseName);
   const needle=hashMatch?hashMatch[1]:baseName;
   const referenced=corpus.some(entry=>entry.file!==chunk&&(entry.content.includes(baseName)||entry.content.includes(needle)));
   if(!referenced){
    removedBytes+=statSync(chunk).size;
    rmSync(chunk,{force:true});
    removedFiles++;
    prunedThisPass++;
    // Remove now-empty nested chunk subdirectories up to chunkRoot.
    for(let dir=dirname(chunk);dir!==chunkRoot&&dir.startsWith(chunkRoot+sep);dir=dirname(dir)){
     try{rmdirSync(dir);}catch{break;}
    }
   }
  }
  if(!prunedThisPass)break;
 }
 if(removedFiles)console.log(`Pruned ${removedFiles} unreferenced Next.js chunk(s) (${removedBytes} B raw) from ${distDir}`);
}
execFileSync(process.execPath,['scripts/generate-examples.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['scripts/generate-docs.mjs'],{stdio:'inherit'});
execFileSync('bun',['run','--filter','hig-docs','build'],{stdio:'inherit'});
// Static hosting has no redirect engine: export explicit legacy redirect documents.
const {pages}=JSON.parse(readFileSync('apps/docs/src/content.json','utf8'));
for(const {route} of [...pages,{route:'catalog'}]){const target=`${base}/docs/${route}/`;const dir=`apps/docs/out/${route}`;mkdirSync(dir,{recursive:true});writeFileSync(`${dir}/index.html`,`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Moved · Bloxwap HIG</title><link rel="canonical" href="${target}"><meta http-equiv="refresh" content="0;url=${target}"></head><body><a href="${target}">Continue to documentation</a><script>location.replace(${JSON.stringify(target)}+location.search+location.hash)</script></body></html>`);}
writeFileSync('apps/docs/out/sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['','docs/',...pages.map(p=>`docs/${p.route}/`),'docs/catalog/'].map(route=>`<url><loc>${origin}${base}/${route}</loc></url>`).join('')}</urlset>`);
rmSync('apps/docs/dist',{recursive:true,force:true});cpSync('apps/docs/out','apps/docs/dist',{recursive:true});
pruneUnreferencedChunks('apps/docs/dist');

await Promise.all(['scripts/check-docs-links.mjs','scripts/check-docs-citations.mjs'].map(async script=>{
 const {stdout,stderr}=await runFile(process.execPath,[script],{maxBuffer:16*1024*1024});
 if(stdout)process.stdout.write(stdout);
 if(stderr)process.stderr.write(stderr);
}));
