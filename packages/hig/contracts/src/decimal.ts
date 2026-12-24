/** Bounded, nonnegative decimal arithmetic for transaction input. Numbers are display adapters only. */
export function decimal(value:string|number,places=100):string {
 const input=String(value),raw=input.startsWith('.')?'0'+input:input;
 if(raw.length>1000||!Number.isInteger(places)||places<0||places>100)throw new RangeError('Invalid decimal precision or length');
 const match=/^(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(raw);
 if(!match)return '0';
 const exponent=Number(match[3]??0);
 if(!Number.isInteger(exponent)||Math.abs(exponent)>100)return '0';
 const digits=match[1]+(match[2]??''),point=match[1].length+exponent;
 const whole=point<=0?'0':digits.slice(0,point).padEnd(point,'0');
 const fraction=(point<0?'0'.repeat(-point)+digits:digits.slice(point)).slice(0,places).replace(/0+$/,'');
 const result=whole.replace(/^0+(?=\d)/,'')+(fraction?'.'+fraction:'');
 if(result.length>1000)throw new RangeError('Invalid decimal precision or length');
 return result;
}
function checkPlaces(places:number){if(!Number.isInteger(places)||places<0||places>100)throw new RangeError('Invalid decimal precision');}
function parts(value:string|number){const [whole,fraction='']=decimal(value).split('.');return {n:BigInt(whole+fraction),scale:fraction.length};}
function format(n:bigint,scale:number,places:number){
 const raw=n.toString().padStart(scale+1,'0');
 const whole=scale?raw.slice(0,-scale):raw;
 const fraction=scale?raw.slice(-scale).slice(0,places).replace(/0+$/,''):'';
 return whole+(fraction?'.'+fraction:'');
}
export function decimalMultiply(a:string|number,b:string|number,places=100){checkPlaces(places);const x=parts(a),y=parts(b);return format(x.n*y.n,x.scale+y.scale,places);}
export function decimalDivide(a:string|number,b:string|number,places=18){const x=parts(a),y=parts(b);if(!y.n)return '0';checkPlaces(places);return format(x.n*10n**BigInt(y.scale+places)/(y.n*10n**BigInt(x.scale)),places,places);}
export function decimalCompare(a:string|number,b:string|number){const x=parts(a),y=parts(b),left=x.n*10n**BigInt(y.scale),right=y.n*10n**BigInt(x.scale);return left<right?-1:left>right?1:0;}
interface DecimalGlyphs {separator:string;digits:readonly string[]}
const localeGlyphs=new Map<string,DecimalGlyphs|null>();
let glyphConstructor:typeof Intl.NumberFormat|undefined;

function decimalGlyphs(locale:string):DecimalGlyphs|null{
 const ctor=Intl.NumberFormat;
 if(ctor!==glyphConstructor){localeGlyphs.clear();glyphConstructor=ctor;}
 const cached=localeGlyphs.get(locale);
 if(cached!==undefined)return cached;
 const formatter=new ctor(locale,{useGrouping:false,maximumFractionDigits:1});
 let glyphs:DecimalGlyphs|null=null;
 if(typeof formatter.formatToParts==='function'){
  const separator=formatter.formatToParts(1.1).find(part=>part.type==='decimal')?.value??'.';
  const digits=Array.from({length:10},(_,digit)=>formatter.format(digit));
  glyphs={separator,digits};
 }
 if(localeGlyphs.size>=64)localeGlyphs.delete(localeGlyphs.keys().next().value!);
 localeGlyphs.set(locale,glyphs);
 return glyphs;
}

/** Localizes an editor's decimal digits without converting the amount to a floating-point number. */
export function localizeDecimal(value:string,locale:string):string{
 try{
  const glyphs=decimalGlyphs(locale);
  return glyphs?value.replace(/[0-9.]/g,char=>char==='.'?glyphs.separator:glyphs.digits[Number(char)]):value;
 }catch{return value;}
}
