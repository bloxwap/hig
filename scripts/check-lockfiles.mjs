// PR CI and publishing install with `bun install --frozen-lockfile`.
// This gate checks every workspace package.json against bun.lock.
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const kinds=['dependencies','devDependencies','optionalDependencies','peerDependencies'];
const direct=['dependencies','devDependencies','optionalDependencies'];
function stripJsonc(text){
  if(typeof text!=='string')throw new SyntaxError('Expected string input for bun.lock');
  let out='';
  const len=text.length;
  let i=0;
  while(i<len){
    const ch=text[i];
    if(ch==='"'){
      out+=ch;
      i+=1;
      while(i<len){
        const c=text[i];
        out+=c;
        i+=1;
        if(c==='\\'){
          if(i<len){out+=text[i];i+=1;}
        }else if(c==='"'){
          break;
        }
      }
      continue;
    }
    if(ch==='/'&&text[i+1]==='/'){
      i+=2;
      while(i<len&&text[i]!=='\n'&&text[i]!=='\r')i+=1;
      continue;
    }
    if(ch==='/'&&text[i+1]==='*'){
      i+=2;
      let closed=false;
      while(i<len){
        if(text[i]==='*'&&text[i+1]==='/'){i+=2;closed=true;break;}
        i+=1;
      }
      if(!closed)throw new SyntaxError('Unterminated block comment in JSONC');
      continue;
    }
    if(ch===','){
      let j=i+1;
      while(j<len){
        const c=text[j];
        if(c===' '||c==='\t'||c==='\r'||c==='\n'){j+=1;continue;}
        if(c==='/'&&text[j+1]==='/'){
          j+=2;
          while(j<len&&text[j]!=='\n'&&text[j]!=='\r')j+=1;
          continue;
        }
        if(c==='/'&&text[j+1]==='*'){
          j+=2;
          let closed=false;
          while(j<len){
            if(text[j]==='*'&&text[j+1]==='/'){j+=2;closed=true;break;}
            j+=1;
          }
          if(!closed)throw new SyntaxError('Unterminated block comment in JSONC');
          continue;
        }
        break;
      }
      if(text[j]==='}'||text[j]===']'){
        i+=1;
        continue;
      }
    }
    out+=ch;
    i+=1;
  }
  return out;
}
export const parseBunLock=text=>JSON.parse(stripJsonc(text));
const bunVersion=entry=>{const id=entry[0];return id.slice(id.lastIndexOf('@')+1);};
export function compareLockfiles({bun,manifest}){
  const problems=[];
  for(const [path,entry] of Object.entries(bun.packages??{})){
    const resolved=entry?.[1];
    if(typeof resolved==='string' && resolved.startsWith('file:') && resolved.endsWith('.tgz'))
      problems.push(`${path}: local tarball resolution ${resolved} cannot be installed on a clean release runner; use the published registry package`);
  }
  for(const path of Object.keys(bun.workspaces??{}).sort()){
    const label=path||'(root)';const ws=bun.workspaces[path];const pkg=manifest(path);
    if(!ws||!pkg){problems.push(`${label}: workspace missing from ${[!ws&&'bun.lock',!pkg&&'package.json'].filter(Boolean).join(' and ')}`);continue;}
    for(const kind of kinds){
      const names=new Set([...Object.keys(pkg[kind]??{}),...Object.keys(ws[kind]??{})]);
      for(const name of names){
        const want=pkg[kind]?.[name],inBun=ws[kind]?.[name];
        if(want!==inBun)problems.push(`${label} ${kind} ${name}: package.json ${want??'(none)'} but bun.lock ${inBun??'(none)'}`);
      }
    }
    for(const kind of direct)for(const name of Object.keys(pkg[kind]??{})){
      const bunEntry=bun.packages[`${ws.name}/${name}`]??bun.packages[name];
      if(!bunEntry){problems.push(`${label} ${name}: not resolved in bun.lock`);continue;}
      const bunResolved=bunVersion(bunEntry);
      if(bunResolved.startsWith('workspace:'))continue;
    }
  }
  return problems;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const root=process.cwd();
  const manifest=path=>{const file=join(root,path,'package.json');return existsSync(file)?JSON.parse(readFileSync(file,'utf8')):undefined;};
  const problems=compareLockfiles({bun:parseBunLock(readFileSync(join(root,'bun.lock'),'utf8')),manifest});
  if(problems.length){console.error(`bun.lock is out of sync with package.json:\n  ${problems.join('\n  ')}\nRun \`bun install\`, then commit bun.lock.`);process.exit(1);}
  console.log('bun.lock in sync with package.json');
}
