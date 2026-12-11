import {transformSync} from 'esbuild';
// Let the TSX parser distinguish example variables from prop names and callback parameters.
export function exampleState(cases,platform,selected){
 const hooks={checked:'false',value:"'buy'",range:'25',open:platform==='react'&&selected===undefined?'Boolean(previewDialog)':'false',amount:"'0.01'",query:"'BTC'",note:"''",message:"''",notices:"[{id:'1',message:'Demo copied',severity:'success' as const}]"};
 // The live gallery can change state. A copied snippet only needs its selected values.
 const matches=state=>selected===undefined?`state==='${state}'`:String(selected===state);
 const branch=(state,yes,no)=>selected===undefined?`${matches(state)}?${yes}:${no}`:selected===state?yes:no;
 const values={
  colors:selected===undefined?'C.useColors()':'useColors()',
  choices:"[{value:'buy',label:'Buy'},{value:'sell',label:'Sell'}]",
  rows:branch('empty','[]',"[{id:'btc',label:'Bitcoin (BTC)',value:67234.56}]"),
  empty:matches('empty'),busy:matches('busy'),disabled:matches('disabled'),
  error:branch('error',"'Data unavailable. Retry when connected.'",'undefined'),
 };
 const setter=name=>'set'+name[0].toUpperCase()+name.slice(1);
 const names=[...Object.keys(hooks),...Object.keys(hooks).map(setter),...Object.keys(values),'state','previewDialog','trigger'];
 const define=Object.fromEntries(names.map(name=>[name,'exampleScope.'+name]));
 const {code}=transformSync(`function preview(){switch(name){${cases}}}`,{loader:'tsx',define});
 const used=new Set(Array.from(code.matchAll(/exampleScope\.(\w+)/g),match=>match[1]));
 if(used.has('setMessage'))used.add('message');
 const lines=[];
 if(platform==='native'&&used.has('trigger'))lines.push('const trigger=useRef<React.ComponentRef<typeof View>>(null);');
 for(const [name,initial] of Object.entries(hooks)){
  const update=setter(name);
  if(!used.has(name)&&!used.has(update))continue;
  if(name==='open'&&platform==='react')used.add('previewDialog');
  lines.push(`const [${used.has(name)?name:''}${used.has(update)?','+update:''}]=useState(${initial});`);
 }
 for(const [name,initial] of Object.entries(values)){
  if(!used.has(name))continue;
  const type=name==='rows'?':{id:string;label:string;value:number}[]':'';
  lines.push(`const ${name}${type}=${initial};`);
  if(initial.includes('state==='))used.add('state');
 }
 return {lines:lines.join('\n'),used};
}
