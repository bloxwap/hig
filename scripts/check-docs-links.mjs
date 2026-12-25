import {readFileSync,readdirSync,existsSync,statSync} from 'node:fs';
import {resolve,relative,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {basePath as siteBase,origin as siteOrigin} from '../apps/docs/site-config.mjs';

const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",'#39':"'"};
const safeCodePoint=(value,fallback)=>Number.isInteger(value)&&value>=0&&value<=0x10ffff?String.fromCodePoint(value):fallback;
const decodeHtml=value=>value.includes('&')?value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z0-9#]+));/gi,(match,hex,dec,named)=>hex?safeCodePoint(parseInt(hex,16),match):dec?safeCodePoint(Number(dec),match):(Object.hasOwn(entities,named.toLowerCase())?entities[named.toLowerCase()]:match)):value;
const ignoreBlocks=/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>|<!--[\s\S]*?-->/gi;
const openTag=/<([a-z][a-z0-9:-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const attrPattern=/\b(id|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;

function parseHtmlTargets(html){
 const ids=new Set(),hrefs=[];
 const stripped=html.replace(ignoreBlocks,'');
 let tag;
 while((tag=openTag.exec(stripped))!==null){
  const name=tag[1].toLowerCase(),attrs=tag[2];
  if(!attrs||(attrs.indexOf('id')===-1&&attrs.indexOf('ID')===-1&&(name!=='a'||(attrs.indexOf('href')===-1&&attrs.indexOf('HREF')===-1))))continue;
  attrPattern.lastIndex=0;
  let attr;
  while((attr=attrPattern.exec(attrs))!==null){
   const key=attr[1].toLowerCase(),raw=attr[2]??attr[3]??attr[4]??'';
   if(key==='id')ids.add(decodeHtml(raw));
   else if(key==='href'&&name==='a')hrefs.push(decodeHtml(raw));
  }
 }
 return {ids,hrefs};
}

export function checkDocsLinks({dist='apps/docs/dist',base=siteBase,origin=siteOrigin,pages=[...JSON.parse(readFileSync('apps/docs/src/content.json','utf8')).pages,...Object.entries(JSON.parse(readFileSync('planning/anchors.json','utf8'))).map(([route,ids])=>({route:route.slice(6,-1),toc:ids.map(id=>({id}))}))]}={}){
 const root=resolve(dist),cache=new Map(),errors=[];
 const files=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(`${dir}/${e.name}`):e.name.endsWith('.html')?[`${dir}/${e.name}`]:[]);
 const read=path=>{let entry=cache.get(path);if(!entry){entry=parseHtmlTargets(readFileSync(path,'utf8'));cache.set(path,entry);}return entry;};
 for(const file of files(`${root}/docs`)){
  const pageUrl=new URL(`${base}/${relative(root,file).split(sep).join('/').replace(/index\.html$/,'')}`,origin);
  for(const href of read(file).hrefs){
   const url=new URL(href,pageUrl);
   if(url.origin!==pageUrl.origin||!['http:','https:'].includes(url.protocol))continue;
   if(href===`${origin}/privacy/`)continue;
   const prefix=`${base}/`;
   if(!url.pathname.startsWith(prefix)){errors.push(`${pageUrl.pathname}: ${href} escapes site base ${base}`);continue;}
   if(url.pathname.endsWith('.md'))errors.push(`${pageUrl.pathname}: raw Markdown href ${href}`);
   let decodedPath;
   try{decodedPath=decodeURIComponent(url.pathname.slice(prefix.length));}catch{errors.push(`${pageUrl.pathname}: malformed percent-encoding in ${href}`);continue;}
   let target=resolve(root,decodedPath);
   if(!target.startsWith(`${root}/`)&&target!==root){errors.push(`${href}: outside export`);continue;}
   if(existsSync(target)&&statSync(target).isDirectory())target=resolve(target,'index.html');
   if(!existsSync(target)){errors.push(`${pageUrl.pathname}: missing target ${href}`);continue;}
   if(url.hash&&target.endsWith('.html')){
    let decodedHash;
    try{decodedHash=decodeURIComponent(url.hash.slice(1));}catch{errors.push(`${pageUrl.pathname}: malformed anchor encoding ${href}`);continue;}
    if(!read(target).ids.has(decodedHash))errors.push(`${pageUrl.pathname}: missing anchor ${href}`);
   }
  }
 }
 for(const page of pages){
  const file=resolve(root,`docs/${page.route}/index.html`);
  for(const {id} of page.toc)if(!read(file).ids.has(id))errors.push(`${page.route}: TOC id #${id} differs from rendered HTML`);
 }
 if(errors.length)throw new Error(`Docs link check failed:\n${errors.join('\n')}`);
 console.log('Built docs links and TOC IDs passed');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)checkDocsLinks();
