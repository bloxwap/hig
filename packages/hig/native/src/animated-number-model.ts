import {numberFlowNeutral,type NumberFlowPlace} from '@bloxwap/hig/contracts/number-flow';
import {formatNumber} from './number-format.js';

export type NumberTrend=-1|0|1|((previousValue:number,value:number)=>-1|0|1);
export interface NumberReading {known:boolean;core:string;text:string}
export interface NumberReelToken {key:string;kind:'digit'|'static';type:string;value:string;partIndex:number;digit?:number;place?:number}
export interface NumberReelModel {canonical:string;digits:readonly string[];tokens:readonly NumberReelToken[]}

const supportedParts=new Set(['integer','fraction','decimal','group','plusSign','minusSign','percentSign','currency','unit','compact','literal','exponentSeparator','exponentInteger','exponentMinusSign','exponentPlusSign','approximatelySign']);
const nonAscii=/[\u0080-\uFFFF]/;

export function formatNumberReadout(value:number|null|undefined,locale:string,options?:Intl.NumberFormatOptions,formattedValue?:string,prefix?:string,suffix?:string):NumberReading{
 const known=typeof value==='number'&&Number.isFinite(value);if(!known)return {known:false,core:'—',text:'—'};
 // Without a sign to compose, the reading is the unsigned formatter's own, and that one is kept.
 let core:string;if(formattedValue)core=formattedValue;else{try{const sign=options?.signDisplay;core=sign===undefined||sign==='auto'?formatFor(locale,options).unsigned.format(value):formatNumber(value,locale,options);}catch{core=String(value);}}
 return {known:true,core,text:`${prefix??''}${core}${suffix??''}`};
}

export function numberTrendDirection(trend:NumberTrend|undefined,previousValue:number|null|undefined,value:number|null|undefined):-1|0|1{
 if(Object.is(previousValue,value)||typeof previousValue!=='number'||!Number.isFinite(previousValue)||typeof value!=='number'||!Number.isFinite(value))return 0;
 const resolved=typeof trend==='function'?trend(previousValue,value):trend;
 if(resolved===1||resolved===-1)return resolved;
 if(resolved===0)return 0;
 return value>previousValue?1:value<previousValue?-1:0;
}

export function safeNumberLayout(text:string,direction:string):boolean{
 return direction==='ltr'&&numberFlowNeutral(text);
}

const asciiDigits:readonly string[]=['0','1','2','3','4','5','6','7','8','9'];
// Cache Intl metadata per format (cleared if Intl.NumberFormat is replaced or over 64 entries).
interface KeptFormat {unsigned:Intl.NumberFormat;numberingSystem?:string|null;digits?:readonly string[]|null;parts?:Intl.NumberFormat|null;separators?:Map<readonly string[],string|null>;decimalModels?:NumberReelModel[]}
let latestFormat:KeptFormat|undefined,latestLocale='',latestOptions:Intl.NumberFormatOptions|undefined;
const keptFormats=new Map<string,KeptFormat>(),keptLocaleDigits=new Map<string,readonly string[]>();let keptFor:unknown;
let keptByObject=new WeakMap<object,{locale:string;kept:KeptFormat;snapshot:Intl.NumberFormatOptions}>();
const keptSystemDigits=new Map<string,readonly string[]>(),keptSeparators=new Map<string,string>();
function current(){if(keptFor!==Intl.NumberFormat){keptFormats.clear();keptLocaleDigits.clear();keptSystemDigits.clear();keptSeparators.clear();keptByObject=new WeakMap();latestFormat=undefined;latestLocale='';latestOptions=undefined;keptFor=Intl.NumberFormat;}}
export function sameOptions(a:Intl.NumberFormatOptions|undefined,b:Intl.NumberFormatOptions|undefined):boolean{
 if(a===b)return true;if(!a||!b)return false;
 let n=0;for(const k in a){if(!Object.is((a as Record<string,unknown>)[k],(b as Record<string,unknown>)[k]))return false;n++;}
 for(const _ in b)n--;return n===0;
}
/** Canonical order-independent key for a flat `Intl.NumberFormatOptions` object. */
export function formatOptionsKey(options:Intl.NumberFormatOptions|undefined):string{
 if(!options)return '';
 const keys=Object.keys(options);
 if(keys.length>1)keys.sort();
 let key='';
 for(let i=0;i<keys.length;i++){
  const name=keys[i],value=(options as Record<string,unknown>)[name];
  if(value!==undefined)key+=`${name}\u0001${typeof value}:${String(value)}\u0002`;
 }
 return key;
}
function hasGetter(obj:object):boolean{
 for(const k of Object.keys(obj))if(Object.getOwnPropertyDescriptor(obj,k)!.get)return true;
 return false;
}
function formatFor(locale:string,options:Intl.NumberFormatOptions|undefined):KeptFormat{
 current();
 if(options){
  const hit=keptByObject.get(options);
  // The snapshot catches an options object edited in place since it was cached.
  if(hit&&hit.locale===locale&&sameOptions(options,hit.snapshot))return hit.kept;
 }
 if(latestFormat!==undefined&&locale===latestLocale&&sameOptions(options,latestOptions))return latestFormat;
 const key=`${locale}\u0000${formatOptionsKey(options)}`;let kept=keptFormats.get(key);
 if(!kept){
  const {signDisplay:_sign,...rest}=options??{};kept={unsigned:new Intl.NumberFormat(locale,rest)};
  if(keptFormats.size>=64)keptFormats.delete(keptFormats.keys().next().value!);
  keptFormats.set(key,kept);
 }else if(keptFormats.size===64&&kept!==latestFormat){keptFormats.delete(key);keptFormats.set(key,kept);}
 if(options&&!hasGetter(options))keptByObject.set(options,{locale,kept,snapshot:{...options}});
 latestFormat=kept;latestLocale=locale;latestOptions=options?{...options}:undefined;
 return kept;
}
/** The ten digit glyphs of a locale's numbering system, or `null` when Intl cannot name them one character each. */
function localeDigits(locale:string):readonly string[]|null{
 current();const kept=keptLocaleDigits.get(locale);if(kept)return kept;
 try{
  const numberingSystem=new Intl.NumberFormat(locale).resolvedOptions().numberingSystem;
  const digitFormatter=new Intl.NumberFormat(locale,{numberingSystem,useGrouping:false,minimumFractionDigits:0,maximumFractionDigits:0});
  const digits=Array.from({length:10},(_,digit)=>{const formatted=digitFormatter.format(digit);return Array.from(formatted).length===1?formatted:'';});
  if(!digits.every(Boolean)||new Set(digits).size!==10)return null;
  if(keptLocaleDigits.size>=64)keptLocaleDigits.clear();keptLocaleDigits.set(locale,digits);return digits;
 }catch{return null;}
}
/**
 * Reels for host-formatted text: every digit of `text` (ASCII, or the locale's own digits) becomes a reel keyed by its place
 * counted from the end, and everything else stays as written. Used for a figure's `formattedValue` when the host formats
 * numbers itself, for example because the runtime's Intl does not match its number table.
 */
export function createFormattedReelModel(text:string,locale:string,direction:string):NumberReelModel|null{
 if(!text||!safeNumberLayout(text,direction))return null;
 let count=0;for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);if(c>=48&&c<=57)count++;}
 const tokens:NumberReelToken[]=[];let seen=0;
 if(count){
  let s=-1;
  for(let i=0;i<text.length;i++){
   const d=text.charCodeAt(i)-48;
   if(d<0||d>9){if(s<0)s=i;continue;}
   if(s>=0){tokens.push({key:`static:${tokens.length}`,kind:'static',type:'literal',value:text.slice(s,i),partIndex:tokens.length});s=-1;}
   const place=count-++seen;tokens.push({key:`digit:${place}`,kind:'digit',type:'integer',value:asciiDigits[d],partIndex:tokens.length,digit:d,place});
  }
  if(s>=0)tokens.push({key:`static:${tokens.length}`,kind:'static',type:'literal',value:text.slice(s),partIndex:tokens.length});
  return {canonical:text,digits:asciiDigits,tokens};
 }
 const digits=localeDigits(locale);if(!digits)return null;
 for(const c of text)if(digits.includes(c))count++;
 if(!count)return null;
 let s=-1,offset=0;
 for(const c of text){
  const d=digits.indexOf(c);
  if(d<0){if(s<0)s=offset;}
  else{
   if(s>=0){tokens.push({key:`static:${tokens.length}`,kind:'static',type:'literal',value:text.slice(s,offset),partIndex:tokens.length});s=-1;}
   const place=count-++seen;tokens.push({key:`digit:${place}`,kind:'digit',type:'integer',value:c,partIndex:tokens.length,digit:d,place});
  }
  offset+=c.length;
 }
 if(s>=0)tokens.push({key:`static:${tokens.length}`,kind:'static',type:'literal',value:text.slice(s),partIndex:tokens.length});
 return {canonical:text,digits,tokens};
}
interface NumberPart {type:string;value:string}
const minusSign=/[-−‐-―﹣－]/u;
/** The ten digit glyphs a reel rolls through: the numbering system's when Intl names it (each checked one glyph, and one integer part where `formatToParts` exists), else ASCII when the text uses it, else the locale's. */
function reelDigits(locale:string,kept:KeptFormat,text:string):readonly string[]|null{
 if(kept.numberingSystem===undefined)kept.numberingSystem=kept.unsigned.resolvedOptions().numberingSystem??null;
 const numberingSystem=kept.numberingSystem;
 if(!numberingSystem)return /[0-9]/.test(text)?asciiDigits:localeDigits(locale);
 return kept.digits===undefined?kept.digits=systemDigits(locale,numberingSystem):kept.digits;
}
function systemDigits(locale:string,numberingSystem:string):readonly string[]|null{
 const key=`${locale}\u0000${numberingSystem}`;
 const cached=keptSystemDigits.get(key);if(cached)return cached;
 const formatter=new Intl.NumberFormat(locale,{numberingSystem,useGrouping:false,minimumFractionDigits:0,maximumFractionDigits:0});
 const digits=Array.from({length:10},(_,digit)=>{
  const formatted=formatter.format(digit);if(Array.from(formatted).length!==1)return '';
  if(typeof formatter.formatToParts!=='function')return formatted;
  const parts=formatter.formatToParts(digit);
  return parts.length===1&&parts[0].type==='integer'&&parts[0].value===formatted?formatted:'';
 });
 if(!digits.every(Boolean)||new Set(digits).size!==10)return null;
 if(keptSystemDigits.size>=64)keptSystemDigits.clear();
 const resolved=digits.every((glyph,index)=>glyph===asciiDigits[index])?asciiDigits:digits;
 keptSystemDigits.set(key,resolved);return resolved;
}
/** Intl's own parts for the value, when the runtime has `formatToParts` and they spell `text` with at least one integer digit. */
function intlParts(value:number,locale:string,options:Intl.NumberFormatOptions|undefined,text:string,kept:KeptFormat):NumberPart[]|null{
 try{
  if(kept.parts===undefined){const sign=options?.signDisplay;const built=sign===undefined||sign==='auto'?kept.unsigned:new Intl.NumberFormat(locale,options);kept.parts=typeof built.formatToParts==='function'?built:null;}
  const formatter=kept.parts;if(!formatter)return null;
  const parts=formatter.formatToParts(value);
  let offset=0,hasInteger=false;
  for(const part of parts){
   if(!text.startsWith(part.value,offset))return null;
   offset+=part.value.length;
   if(part.type==='integer')hasInteger=true;
  }
  return hasInteger&&offset===text.length?parts:null;
 }catch{return null;}
}
/** The locale's decimal separator for these options, read from formatted text: whatever sits between the digits of `1.5`. */
function decimalSeparator(locale:string,options:Intl.NumberFormatOptions|undefined,digits:readonly string[]):string|null{
 const {style,currency,currencyDisplay,numberingSystem}=options??{};
 const probeOptions={...(style==='currency'&&currency?{style,currency,currencyDisplay}:null),...(numberingSystem?{numberingSystem}:null),useGrouping:false,minimumFractionDigits:1,maximumFractionDigits:1};
 const key=`${locale}\u0000${formatOptionsKey(probeOptions)}\u0000${digits.join('\u0001')}`;
 const cached=keptSeparators.get(key);if(cached!==undefined)return cached;
 const probe=new Intl.NumberFormat(locale,probeOptions);
 const characters=Array.from(probe.format(1.5)),first=characters.findIndex(character=>digits.includes(character));
 let last=characters.length-1;while(last>first&&!digits.includes(characters[last]))last--;
 if(first<0||last<=first+1)return null;
 const separator=characters.slice(first+1,last).join('');
 if(keptSeparators.size>=64)keptSeparators.clear();
 keptSeparators.set(key,separator);return separator;
}
// Fallback part parser for runtimes without formatToParts (Hermes iOS); scientific/engineering stay static.
function textParts(text:string,locale:string,options:Intl.NumberFormatOptions|undefined,digits:readonly string[],kept:KeptFormat):NumberPart[]|null{
 if(options?.notation==='scientific'||options?.notation==='engineering')return null;
 const characters=nonAscii.test(text)?Array.from(text):text;
 const isDigit=digits===asciiDigits?(character:string)=>{const c=character.charCodeAt(0);return c>=48&&c<=57;}:(character:string)=>digits.includes(character);
 let first=0;
 while(first<characters.length&&!isDigit(characters[first]))first++;
 if(first===characters.length)return null;
 let last=characters.length-1;while(!isDigit(characters[last]))last--;
 const separators=kept.separators??=new Map();let found=separators.get(digits);
 if(found===undefined){found=decimalSeparator(locale,options,digits);separators.set(digits,found);}
 const separator=found??'';
 let point=-1,separatorLength=separator.length;
 if(separator){
  if(typeof characters==='string'||separator.length===1){
   const index=characters.indexOf(separator,first+1);
   if(index>=0&&index+separator.length<=last)point=index;
  }else{
   const glyphs=Array.from(separator);separatorLength=glyphs.length;
   for(let index=first+1;index+glyphs.length<=last;index++){
    if(glyphs.every((glyph,offset)=>characters[index+offset]===glyph)){point=index;break;}
   }
  }
 }
 const parts:NumberPart[]=[];
 const push=(type:string,value:string)=>{const previous=parts[parts.length-1];if(previous&&previous.type===type&&type!=='decimal')previous.value+=value;else parts.push({type,value});};
 for(let index=0;index<characters.length;index++){
  const character=characters[index];
  if(index===point){push('decimal',separator);index+=separatorLength-1;continue;}
  if(isDigit(character))push(point>=0&&index>point?'fraction':'integer',character);
  else if(index>first&&index<last)push('group',character);
  else push(minusSign.test(character)?'minusSign':character==='+'?'plusSign':'literal',character);
 }
 return parts;
}
function contiguousBmpDigits(digits:readonly string[]):boolean{
 const zero=digits[0].charCodeAt(0);
 for(let i=0;i<10;i++)if(digits[i].length!==1||digits[i].charCodeAt(0)!==zero+i)return false;
 return true;
}
function matchDecimalModel(p:NumberReelModel,c:string):NumberReelModel|null{
 if(p.canonical===c)return p;
 if(p.canonical.length!==c.length)return null;
 const digits=p.digits,zero=digits[0].charCodeAt(0),pt=p.tokens,n=pt.length,ts:NumberReelToken[]=new Array(n);let o=0;
 for(let i=0;i<n;i++){
  const t=pt[i];
  if(t.kind==='digit'){
   const d=c.charCodeAt(o)-zero;if(d<0||d>9)return null;
   ts[i]=d===t.digit?t:{key:t.key,kind:'digit',type:t.type,value:digits[d],partIndex:t.partIndex,digit:d,place:t.place};o++;
  }else{
   const v=t.value;if(v.length===1?c.charCodeAt(o)!==v.charCodeAt(0):!c.startsWith(v,o))return null;
   ts[i]=t;o+=v.length;
  }
 }
 return {canonical:c,digits,tokens:ts};
}
/** The reels of a reading, or `null` where it is drawn static. `reading` is the readout's own text for the value (`formatNumberReadout(...).core`) when the caller already has it, so it is not formatted twice. */
export function createNumberReelModel(value:number|null|undefined,locale:string,options:Intl.NumberFormatOptions|undefined,formattedValue:string|undefined,direction:string,animateFormatted=false,reading?:string):NumberReelModel|null{
 if(typeof value==='number'&&Number.isFinite(value)&&formattedValue&&animateFormatted&&typeof Intl!=='undefined')return createFormattedReelModel(formattedValue,locale,direction);
 if(typeof value!=='number'||!Number.isFinite(value)||formattedValue||direction!=='ltr'||typeof Intl==='undefined'||typeof Intl.NumberFormat!=='function')return null;
 try{
  const kept=formatFor(locale,options),sign=options?.signDisplay;
  const canonical=reading!==undefined?reading:sign===undefined||sign==='auto'?kept.unsigned.format(value):formatNumber(value,locale,options);
  const cached=kept.decimalModels;
  if(cached)for(let i=cached.length-1;i>=0;i--){
   const m=matchDecimalModel(cached[i],canonical);
   if(m){
    const last=cached.length-1;
    for(let j=i;j<last;j++)cached[j]=cached[j+1];
    cached[last]=m;
    return m;
   }
  }
  const digits=reelDigits(locale,kept,canonical);
  if(!digits||!safeNumberLayout(canonical,direction))return null;
  const parts=intlParts(value,locale,options,canonical,kept)??textParts(canonical,locale,options,digits,kept);if(!parts)return null;
  let integerCount=0,exponentCount=0;
  const isAscii=digits===asciiDigits,w=digits[0].length;
  for(const p of parts){if(p.type==='integer')integerCount+=p.value.length/w;else if(p.type==='exponentInteger')exponentCount+=p.value.length/w;}
  let ii=0,fi=0,ei=0;const tokens:NumberReelToken[]=[];
  for(let pi=0;pi<parts.length;pi++){
   const part=parts[pi];if(!supportedParts.has(part.type))return null;
   if(part.type!=='integer'&&part.type!=='fraction'&&part.type!=='exponentInteger'){tokens.push({key:`part:${pi}:${part.type}`,kind:'static',type:part.type,value:part.value,partIndex:pi});continue;}
   for(const ch of part.value){
    const d=isAscii?ch.charCodeAt(0)-48:digits.indexOf(ch);if(d<0||d>9)return null;
    const place=part.type==='integer'?integerCount-ii++-1:part.type==='fraction'?fi++:exponentCount-ei++-1;
    tokens.push({key:`${part.type}:${place}`,kind:'digit',type:part.type,value:ch,partIndex:pi,digit:d,place});
   }
  }
  const model:NumberReelModel={canonical,digits,tokens};
  if((isAscii||contiguousBmpDigits(digits))&&(!options?.notation||options.notation==='standard')&&(!options?.style||options.style==='decimal'||options.style==='percent'||(options.style==='currency'&&options.currencyDisplay!=='name'))){
   const models=kept.decimalModels??=[];if(models.length>=8)models.shift();models.push(model);
  }
  return model;
 }catch{return null;}
}

/** The NumberFlow place of a reel: an integer reel's own place (0 is the ones), a negative one for a fraction reel (-1 is the tenths), `null` for an exponent's. */
export function numberReelPlace(token:Pick<NumberReelToken,'type'|'place'>):number|null{return token.type==='integer'?token.place??0:token.type==='fraction'?-1-(token.place??0):null;}
/** The reels of a model as NumberFlow places, in display order. */
export function numberReelPlaces(model:NumberReelModel):NumberFlowPlace[]{
 const tokens=model.tokens,places:NumberFlowPlace[]=[];
 for(let i=0;i<tokens.length;i++){
  const token=tokens[i];
  if(token.kind==='digit')places.push({key:token.key,digit:token.digit??0,place:numberReelPlace(token)});
 }
 return places;
}
/**
 * Where a reel's strip sits for a position that has turned any number of times either way. The strip is `length + 1` glyphs,
 * the last repeating the first, so every position between two digits (9 to 0 included) is two neighbouring rows. UI thread.
 */
export function numberFlowReelOffset(position:number,length:number,height:number):number{
 'worklet';
 if(!Number.isFinite(position)||!Number.isFinite(length)||!(length>0)||!Number.isFinite(height))return 0;
 return -(((position%length)+length)%length)*height;
}
/** Progress along a sampled curve (first sample 0, last 1) at time `progress`. The UI-thread twin of `sampleNumberFlowEasing`. */
export function sampleReelEasing(samples:readonly number[],progress:number):number{
 'worklet';
 if(!samples.length)return 0;
 if(Number.isNaN(progress)||progress<=0)return samples[0];
 if(progress>=1)return samples[samples.length-1];
 const scaled=progress*(samples.length-1),index=Math.floor(scaled),start=samples[index],end=index+1<samples.length?samples[index+1]:start;
 return start+(end-start)*(scaled-index);
}
export type NumberFlowTurn={delta:number;start:number;duration:number;samples:readonly number[]};
/** A Reanimated animation object: one reel position, which is its target less what every turn still in flight has left to go. */
export type NumberFlowRoll={type:'hig-number-flow';current:number;toValue:number;turns:NumberFlowTurn[];reduceMotion:false;
 onStart:(animation:NumberFlowRoll,value:number,now:number,previous?:{type?:string;toValue?:unknown;turns?:NumberFlowTurn[]}|null)=>void;
 onFrame:(animation:NumberFlowRoll,now:number)=>boolean};
/** How fast a sampled curve advances at time `progress` (0 to 1), in progress per unit of time: the slope between its neighbouring samples. */
export function sampleReelEasingSlope(samples:readonly number[],progress:number):number{
 'worklet';
 const steps=samples.length-1;if(steps<1||!Number.isFinite(progress)||progress<0||progress>=1)return 0;
 const index=Math.min(steps-1,Math.floor(progress*steps));
 return (samples[index+1]-samples[index])*steps;
}
/**
 * A roll of `delta` glyphs. With `speed`, it also writes how fast the reel turns, in glyphs per millisecond, on every frame
 * (zero once it lands), for the motion blur: the turns in flight are eased curves, so the speed is exact rather than
 * measured between frames.
 */
export function createNumberFlowRoll(delta:number,duration:number,samples:readonly number[],speed?:{value:number}):NumberFlowRoll{
 'worklet';
 return {type:'hig-number-flow',current:Number.NaN,toValue:0,turns:[],reduceMotion:false,
  onStart(animation,value,now,previous){
   'worklet';
   const continuing=!!previous&&previous.type==='hig-number-flow'&&Number.isFinite(previous.toValue);
   const finiteValue=Number.isFinite(value);
   animation.turns=continuing&&previous!.turns?previous!.turns.filter(turn=>now<turn.start+turn.duration):[];
   const base=continuing?previous!.toValue as number:finiteValue?Math.round(value):0;
   animation.toValue=base+delta;
   if(duration>0&&delta!==0)animation.turns.push({delta,start:now,duration,samples});
   animation.current=animation.turns.length?finiteValue?value:base:animation.toValue;
  },
  onFrame(animation,now){
   'worklet';
   let remaining=0,active=0,rate=0;
   const turns=animation.turns;
   for(let index=0;index<turns.length;index++){
    const turn=turns[index],progress=(now-turn.start)/turn.duration;
    if(!Number.isFinite(progress)||progress>=1||turn.samples.length<2)continue;
    if(progress<0)remaining+=turn.delta;
    else{
     const curve=turn.samples,steps=curve.length-1,scaled=progress*steps;
     const sample=Math.min(steps-1,Math.floor(scaled)),start=curve[sample],diff=curve[sample+1]-start;
     remaining+=turn.delta*(1-(start+diff*(scaled-sample)));
     if(speed)rate+=turn.delta*diff*steps/turn.duration;
    }
    if(index!==active)turns[active]=turn;
    active++;
   }
   if(active!==turns.length)turns.length=active;
   animation.current=animation.toValue-remaining;
   if(speed&&speed.value!==rate)speed.value=rate;
   return active===0;
  }};
}
