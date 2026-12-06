import {rankPickerTokens} from './rank-picker-tokens.js';

interface SearchToken {
 id:string;
 name:string;
 symbol:string;
 chain:string;
 chainId:string|number;
 keywords?:string;
}

const norm=(q:string)=>q.toLowerCase().replace(/\s+/g,'');

function sub(s:string,n:string){
 let a=0;
 for(let i=0;i<n.length;i++){a=s.indexOf(n[i]!,a)+1;if(!a)return false;}
 return true;
}

export function fuzzyMatch(query:string,text:string){return sub(text.toLowerCase(),norm(query));}

/** Reuse searchable text across queries until the host supplies a new catalog. */
export function createPickerSearch<T extends SearchToken>(catalog:readonly T[]){
 const txt:string[]=[];
 let c0:string|number|null|undefined,n0='',i0:number[]|null=null;
 return (query:string,chainId:string|number|null,hotIds?:readonly string[])=>{
  const n=norm(query);
  if(!n&&chainId===null)return rankPickerTokens(catalog,hotIds);
  const p=i0&&c0===chainId&&(!n0||n.startsWith(n0))?i0:null,rows:T[]=[],x:number[]=[];
  for(let k=0,len=p?p.length:catalog.length;k<len;k++){
   const i=p?p[k]!:k,t=catalog[i]!;
   if((p||chainId===null||t.chainId===chainId)&&(!n||sub(txt[i]??=`${t.name} ${t.symbol} ${t.chain} ${t.keywords??''}`.toLowerCase(),n))){rows.push(t);x.push(i);}
  }
  c0=chainId;n0=n;i0=x;
  return {rows,hotCount:0};
 };
}
