import {afterEach,describe,expect,it,vi} from 'vitest';
import {addressGrid,addressKind} from '../packages/hig/contracts/src/address';
import * as advancedBlock from '../packages/hig/contracts/src/advanced-block';
import * as feedbackContract from '../packages/hig/contracts/src/feedback';
import {beamInk} from '../packages/hig/contracts/src/avatar';
import {decimal,decimalCompare,decimalDivide,decimalMultiply,localizeDecimal} from '../packages/hig/contracts/src/decimal';
import {localeDirection,numberLocale,presentNumberFormat} from '../packages/hig/contracts/src/environment';
import {formatCountdown,formatLeverage,formatNumber,formatSignedNumber,formatTicker,formatZonedTime,intlSignDisplaySupported,watchCountdown,type SignDisplay} from '../packages/hig/contracts/src/format';
import {backdropProgress,releaseTarget,validateSnapPoints,type SheetSnapPoint} from '../packages/hig/contracts/src/gesture-sheet';
import {nativeFont} from '../packages/hig/contracts/src/index';
import {assertUniqueKeys,numericRange,paginationValue} from '../packages/hig/contracts/src/invariants';
import {filterLanguages} from '../packages/hig/contracts/src/language-search';
import {liveActivityMinimalArcs,liveActivitySlice} from '../packages/hig/contracts/src/live-activity';
import {chatCanConnect,chatCanDisconnect,connectionReady,feedFrame,feedLines} from '../packages/hig/contracts/src/live-stream';
import {loginArtwork,loginCopy,loginPrivacyUrl,loginProviders,loginTermsUrl} from '../packages/hig/contracts/src/login';
import {defaultMessages,messageKeys,resolveMessages,resultCount} from '../packages/hig/contracts/src/messages';
import {motionBlurCopies,motionBlurCopy,motionBlurMaxLength,motionBlurOpacity,motionBlurRamp,motionBlurShutterMs,motionBlurThreshold,motionBlurTravel,motionBlurTravels,motionBlurWeight} from '../packages/hig/contracts/src/motion-blur';
import {numberFlowBezier,numberFlowBezierAt,numberFlowEasingSamples,numberFlowLoopStart,type NumberFlowEasing} from '../packages/hig/contracts/src/number-flow';
import {createPickerSearch,fuzzyMatch} from '../packages/hig/contracts/src/picker-search';
import {encodeQR,qrErrorCorrectionCodewords,type QRMode} from '../packages/hig/contracts/src/qr';
import {rankPickerTokens} from '../packages/hig/contracts/src/rank-picker-tokens';
import {normalizeReferralCode,referralClaimable,referralCopiedMs,referralProgress,referralRewardsFormat,referralStage,referralVolumeFormat} from '../packages/hig/contracts/src/referral';
import {toastCap,toastSlot,toastSwipeDismisses,toastUpsert,type ToastEntry} from '../packages/hig/contracts/src/toast';

afterEach(()=>{
 vi.useRealTimers();
 vi.restoreAllMocks();
});

describe('contracts type-only & metadata modules',()=>{
 it('imports type-only contract modules and login metadata',()=>{
  expect(advancedBlock).toBeDefined();
  expect(feedbackContract).toBeDefined();
  expect(loginProviders).toEqual(['twitter','apple','google']);
  expect(loginArtwork.google).toHaveLength(4);
  expect(loginCopy.title).toBe('Log in');
  expect(loginTermsUrl).toContain('terms');
  expect(loginPrivacyUrl).toContain('privacy');
 });
});

describe('address coverage',()=>{
 it('infers address kinds and slices vertical and horizontal grids',()=>{
  expect(addressKind('0x9e0fD0622874')).toBe('ethereum');
  expect(addressKind('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq')).toBe('bitcoin');
  expect(addressKind('tb1qexample')).toBe('bitcoin');
  expect(addressKind('bcrt1qexample')).toBe('bitcoin');
  expect(addressKind('6uRAouaynVhU87V9iMaWy616295tf2ZnZQv2YxAcPnhQ')).toBe('solana');

  const ethVert=addressGrid('0x1234567890abcdef','ethereum','vertical');
  expect(ethVert[0]).toEqual({leading:'0x1234',middle:'',trailing:''});
  expect(ethVert.at(-1)?.trailing).toBe('cdef');

  const ethHoriz=addressGrid('0x1234567890abcdef','ethereum','horizontal');
  expect(ethHoriz).toHaveLength(2);
  expect(ethHoriz[0].leading).toBe('0x12');

  const btcVert=addressGrid('bc1q1234567890','bitcoin','vertical');
  expect(btcVert[0].leading).toBe('bc1q');

  const solVert=addressGrid('SolanaAddr1234','solana','vertical');
  expect(solVert[0].leading).toBe('Sola');

  expect(addressGrid('','solana','horizontal')).toEqual([]);
  const unknownVert=addressGrid('0x1234567890abcdef','unknown' as never,'vertical');
  expect(unknownVert.map(r=>r.leading+r.middle+r.trailing).join('')).toBe('0x1234567890abcdef');
  const protoVert=addressGrid('0x1234567890abcdef','toString' as never,'vertical');
  expect(protoVert).toEqual(unknownVert);
 });
});

describe('avatar, qr, live-activity, invariants & index coverage',()=>{
 it('evicts oldest cached beamInk entries past 64 distinct colors',()=>{
  for(let i=0;i<70;i++){
   const hex='#'+i.toString(16).padStart(6,'0');
   expect(beamInk(hex)).toBe('light');
  }
 });

 it('covers qr zero-coefficient RS polynomial and invalid mode validation',()=>{
  // Degree 255 over GF(2^8) produces x^255 - 1 whose middle coefficients are zero.
  const ecc=qrErrorCorrectionCodewords(new Uint8Array([1,2,3]),255);
  expect(ecc).toHaveLength(255);
  expect(()=>encodeQR('1',{mode:'kanji' as QRMode})).toThrow(RangeError);
 });

 it('covers live-activity non-finite bounds and slice pass-through',()=>{
  const items=[1,2];
  expect(liveActivitySlice(items,5)).toBe(items);
  expect(liveActivitySlice(items,Number.NaN)).toBe(items);
  expect(liveActivityMinimalArcs(Number.NaN)).toEqual([]);
 });

 it('covers assertUniqueKeys, numericRange.clamp finite, paginationValue non-finite total, and nativeFont fallback',()=>{
  expect(()=>assertUniqueKeys([{id:'a'},{id:'b'}],x=>x.id)).not.toThrow();
  expect(()=>assertUniqueKeys([{id:'a'},{id:'a'}],x=>x.id)).toThrow('Collection requires unique keys: a');
  expect(()=>assertUniqueKeys([{id:'a'},{id:'a'}],x=>x.id,'Rows')).toThrow('Rows requires unique keys: a');
  expect(numericRange().clamp(50)).toBe(50);
  expect(paginationValue(2,Number.NaN)).toEqual({page:1,total:1});
  expect(nativeFont({version:'1',faces:[{family:'BloxwapSans',weight:400,asset:'a.ttf',script:'latin'}]},'BloxwapSans',400)).toBe('BloxwapSans');
 });
});

describe('decimal coverage',()=>{
 it('validates decimal bounds, non-matching input, extreme exponents, zero scale, divide guards, compare and localizeDecimal fallbacks',()=>{
  expect(()=>decimal('1'.repeat(1001))).toThrow(RangeError);
  expect(()=>decimal('1',-1)).toThrow(RangeError);
  expect(()=>decimal('1',101)).toThrow(RangeError);
  expect(()=>decimal('1',1.5)).toThrow(RangeError);
  expect(decimal('not-a-number')).toBe('0');
  expect(decimal('1e101')).toBe('0');
  expect(decimal('1e-101')).toBe('0');
  expect(decimal('1e3')).toBe('1000');

  expect(decimalMultiply('2','3')).toBe('6');
  expect(decimalDivide('5','0')).toBe('0');
  expect(()=>decimalDivide('5','2',-1)).toThrow(RangeError);
  expect(()=>decimalDivide('5','2',101)).toThrow(RangeError);
  expect(()=>decimalDivide('5','2',0.5)).toThrow(RangeError);
  expect(decimalCompare('1','2')).toBe(-1);
  expect(decimalCompare('2','2')).toBe(0);
  expect(decimalCompare('3','2')).toBe(1);

  expect(localizeDecimal('12.34','!!!')).toBe('12.34');

  // Stub Intl.NumberFormat without formatToParts, with missing decimal part, and evicting > 64 cached locales.
  const RealNF=Intl.NumberFormat;
  try{
   Object.defineProperty(Intl,'NumberFormat',{
    configurable:true,writable:true,
    value:function NoParts(this:unknown,locale:string){
     if(locale==='no-parts')return {format:(n:number)=>String(n)};
     if(locale==='no-dec')return {format:(n:number)=>String(n),formatToParts:()=>[{type:'integer',value:'1'}]};
     return new RealNF('en-US');
    },
   });
   expect(localizeDecimal('12.34','no-parts')).toBe('12.34');
   expect(localizeDecimal('12.34','no-dec')).toBe('12.34');
   for(let i=0;i<70;i++)expect(localizeDecimal('1.5',`loc-${i}`)).toBe('1.5');
  }finally{
   Object.defineProperty(Intl,'NumberFormat',{configurable:true,writable:true,value:RealNF});
  }
 });
});

describe('environment coverage',()=>{
 it('resolves numberLocale, localeDirection edge cases, and presentNumberFormat',()=>{
  expect(numberLocale('de-DE')).toBe('de-DE');
  expect(numberLocale('de-DE',{})).toBe('de-DE');
  expect(numberLocale('de-DE',{locale:'  '})).toBe('de-DE');
  expect(numberLocale('de-DE',{locale:'en-US'})).toBe('en-US');

  expect(localeDirection(null)).toBeUndefined();
  expect(localeDirection({textDirection:'rtl'})).toBe('rtl');
  expect(localeDirection({textDirection:'ltr'})).toBe('ltr');
  expect(localeDirection({languageTag:'ar-EG'})).toBe('rtl');
  expect(localeDirection({languageTag:null})).toBeUndefined();
  expect(localeDirection('und')).toBeUndefined();
  expect(localeDirection('ar-u-nu-latn')).toBe('rtl');
  expect(localeDirection('az-Arab-IR')).toBe('rtl');
  expect(localeDirection('en-US')).toBe('ltr');

  const usd={style:'currency' as const,currency:'USD',maximumFractionDigits:undefined};
  expect(presentNumberFormat(usd,{currencyDisplay:'narrowSymbol',useGrouping:false})).toEqual({
   currencyDisplay:'narrowSymbol',useGrouping:false,style:'currency',currency:'USD',
  });
  expect(presentNumberFormat(usd,{})).toEqual({style:'currency',currency:'USD'});
 });
});

describe('format coverage',()=>{
 it('covers numberFormatter caching, eviction, frozen/mutable validation, non-string locales, and option edge cases',()=>{
  // Frozen options hit WeakMap fast path.
  const frozenUsd=Object.freeze({style:'currency' as const,currency:'USD'});
  expect(formatNumber(12.5,'en-US',frozenUsd)).toBe('$12.50');
  expect(formatNumber(15,'en-US',frozenUsd)).toBe('$15.00');

  // Null-prototype object and boolean option.
  const nullProto=Object.assign(Object.create(null),{useGrouping:false,maximumFractionDigits:undefined});
  expect(formatNumber(1234,'en-US',nullProto)).toBe('1234');
  expect(formatNumber(1234,'en-US',nullProto)).toBe('1234');

  // Uncacheable object-valued property.
  expect(formatNumber(12,'en-US',{extra:{}} as unknown as Intl.NumberFormatOptions)).toBe('12');

  // Mutable object mutations exercising every mismatch path in same():
  // 1) key length change
  const mut:Record<string,unknown>={maximumFractionDigits:2};
  expect(formatNumber(1.234,'en-US',mut as Intl.NumberFormatOptions)).toBe('1.23');
  mut.useGrouping=false;
  expect(formatNumber(1234.567,'en-US',mut as Intl.NumberFormatOptions)).toBe('1234.57');
  // 2) same key count, different key name
  delete mut.useGrouping;
  mut.minimumFractionDigits=2;
  expect(formatNumber(1.2,'en-US',mut as Intl.NumberFormatOptions)).toBe('1.20');
  // 3) property converted to getter
  const getterMut:Record<string,unknown>={maximumFractionDigits:2};
  expect(formatNumber(1.234,'en-US',getterMut as Intl.NumberFormatOptions)).toBe('1.23');
  Object.defineProperty(getterMut,'maximumFractionDigits',{configurable:true,get:()=>1});
  expect(formatNumber(1.234,'en-US',getterMut as Intl.NumberFormatOptions)).toBe('1.2');
  // 4) prototype mutated after caching
  const protoMut:Intl.NumberFormatOptions={maximumFractionDigits:2};
  expect(formatNumber(1.234,'en-US',protoMut)).toBe('1.23');
  Object.setPrototypeOf(protoMut,{maximumFractionDigits:0});
  expect(formatNumber(1.234,'en-US',protoMut)).toBe('1.23');
  // 5) enumerability flipped to false under omit (formatSignedNumber)
  const enumMut:Intl.NumberFormatOptions={maximumFractionDigits:2,signDisplay:'exceptZero'};
  expect(formatSignedNumber(1.234,'en-US',enumMut)).toBe('+1.23');
  Object.defineProperty(enumMut,'maximumFractionDigits',{value:2,enumerable:false});
  expect(formatSignedNumber(1.234,'en-US',enumMut)).toBe('+1.234');

  // Non-string locale bypasses cache for both formatNumber and formatSignedNumber.
  expect(formatNumber(12,['en-US'] as unknown as string)).toBe('12');
  expect(formatSignedNumber(12,['en-US'] as unknown as string,{signDisplay:'always'})).toBe('+12');

  // Evict > 64 entries from numFmts.
  for(let i=0;i<70;i++){
   expect(formatNumber(1,'en-US',{minimumIntegerDigits:(i%21)+1,maximumFractionDigits:i%20})).toBeTruthy();
  }
 });

 it('covers intlSignDisplaySupported, formatSignedNumber modes, accounting/custom minus, leverage, ticker, zoned time',async()=>{
  expect(intlSignDisplaySupported('always')).toBe(true);
  expect(intlSignDisplaySupported('always')).toBe(true);
  expect(intlSignDisplaySupported('exceptZero')).toBe(true);
  expect(intlSignDisplaySupported('negative')).toBe(true);
  expect(intlSignDisplaySupported('never')).toBe(true);
  expect(intlSignDisplaySupported('unknown' as SignDisplay)).toBe(false);
  expect(intlSignDisplaySupported('unknown' as SignDisplay)).toBe(false);

  expect(formatNumber(1.5,'en-US',{signDisplay:'exceptZero'})).toBe('+1.5');
  expect(formatNumber(42,'en-US',null as never)).toBe('42');
  expect(formatSignedNumber(42,'en-US',null as never)).toBe('42');
  expect(formatSignedNumber(null)).toBe('—');
  expect(formatSignedNumber(Number.NaN)).toBe('—');
  expect(formatSignedNumber(12.5)).toBe('12.5');
  expect(formatSignedNumber(12.5,'!!!',{signDisplay:'always'})).toBe('—');
  expect(formatSignedNumber(12.5,'en-US',{})).toBe('12.5');
  expect(formatSignedNumber(12.5,'en-US',{signDisplay:'auto'})).toBe('12.5');
  expect(formatSignedNumber(-12.5,'en-US',{signDisplay:'never'})).toBe('12.5');
  expect(formatSignedNumber(-12.5,'en-US',{style:'currency',currency:'USD',currencySign:'accounting',signDisplay:'never'})).toBe('$12.50');
  expect(formatSignedNumber(-12.5,'en-US',{signDisplay:'always'})).toBe('-12.5');
  expect(formatSignedNumber(12.5,'en-US',{signDisplay:'always'})).toBe('+12.5');
  expect(formatSignedNumber(0,'en-US',{signDisplay:'always'})).toBe('+0');
  expect(formatSignedNumber(-0,'en-US',{signDisplay:'always'})).toBe('-0');
  expect(formatSignedNumber(5,'en-US',{signDisplay:'negative'} as unknown as Intl.NumberFormatOptions)).toBe('5');
  expect(formatSignedNumber(0,'en-US',{signDisplay:'negative'} as unknown as Intl.NumberFormatOptions)).toBe('0');
  expect(formatSignedNumber(-0,'en-US',{signDisplay:'negative'} as unknown as Intl.NumberFormatOptions)).toBe('0');
  expect(formatSignedNumber(-0.001,'en-US',{signDisplay:'negative',maximumFractionDigits:2} as unknown as Intl.NumberFormatOptions)).toBe('0');
  expect(formatSignedNumber(-5,'en-US',{signDisplay:'negative'} as unknown as Intl.NumberFormatOptions)).toBe('-5');
  expect(formatSignedNumber(0,'en-US',{signDisplay:'exceptZero'})).toBe('0');
  expect(formatSignedNumber(0.001,'en-US',{signDisplay:'exceptZero',maximumFractionDigits:2})).toBe('0');
  expect(formatSignedNumber(-5,'en-US',{signDisplay:'exceptZero'})).toBe('-5');
  expect(formatSignedNumber(5,'en-US',{signDisplay:'exceptZero'})).toBe('+5');
  expect(formatSignedNumber(3,'sv-SE',{signDisplay:'exceptZero'})).toBe('+3');
  expect(formatSignedNumber(12.5,'de-CH',{style:'currency',currency:'USD',signDisplay:'exceptZero'})).toBe('$+12.50');
  expect(formatSignedNumber(12.5,'en-US',{style:'currency',currency:'USD',currencySign:'accounting',signDisplay:'exceptZero'})).toBe('+$12.50');
  expect(formatSignedNumber(5,'en-US',{signDisplay:'bogus'} as unknown as Intl.NumberFormatOptions)).toBe('5');

  // Accounting fallback when digits formatter emits no minus character at all.
  const RealNF=Intl.NumberFormat;
  try{
   Object.defineProperty(Intl,'NumberFormat',{
    configurable:true,writable:true,
    value:function CustomSignNF(_locale:string,opts?:Intl.NumberFormatOptions){
     return {
      format:(v:number)=>{
       if(opts?.useGrouping===false)return v<0?'NEG1':'1';
       return v<0?`(${Math.abs(v)})`:String(v);
      },
     };
    },
   });
   expect(formatSignedNumber(7,'en-US',{currencySign:'accounting',signDisplay:'always'})).toBe('+7');
  }finally{
   Object.defineProperty(Intl,'NumberFormat',{configurable:true,writable:true,value:RealNF});
  }

  // Fresh module where Intl.NumberFormat ignores signDisplay (routes formatNumber -> formatSignedNumber) and throws in probe.
  vi.resetModules();
  try{
   Object.defineProperty(Intl,'NumberFormat',{
    configurable:true,writable:true,
    value:function ThrowingNF(){throw new Error('no intl');},
   });
   const throwingMod=await import('../packages/hig/contracts/src/format');
   expect(throwingMod.intlSignDisplaySupported('always')).toBe(false);
  }finally{
   Object.defineProperty(Intl,'NumberFormat',{configurable:true,writable:true,value:RealNF});
  }

  vi.resetModules();
  try{
   Object.defineProperty(Intl,'NumberFormat',{
    configurable:true,writable:true,
    value:function StrippedNF(locale:string,options?:Intl.NumberFormatOptions){
     const {signDisplay:_s,...rest}=options??{};
     return new RealNF(locale,rest);
    },
   });
   const strippedMod=await import('../packages/hig/contracts/src/format');
   expect(strippedMod.formatNumber(12.5,'en-US',{signDisplay:'exceptZero'})).toBe('+12.5');
  }finally{
   Object.defineProperty(Intl,'NumberFormat',{configurable:true,writable:true,value:RealNF});
  }

  // Leverage, ticker, zoned time.
  expect(formatLeverage(10)).toBe('10×');
  expect(formatLeverage(10,'en-US',{maximumFractionDigits:1})).toBe('10×');
  expect(formatLeverage(null)).toBe('—');
  expect(formatTicker(10,'USDC')).toBe('10\u00a0USDC');
  expect(formatTicker(10,'USDC','en-US',{minimumFractionDigits:2})).toBe('10.00\u00a0USDC');
  expect(formatTicker(null,'USDC')).toBe('—');

  const instant=Date.UTC(2026,5,1,16,0,0);
  expect(formatZonedTime(instant,'en-US','UTC')).toContain('UTC');
  expect(formatZonedTime(new Date(instant),'en-US','UTC',{hour:'2-digit',minute:'2-digit'})).toContain('UTC');
  expect(formatZonedTime(instant,'en-US','UTC',{hour:'2-digit',minute:'2-digit'})).toContain('UTC');
  expect(formatZonedTime(instant,'en-US','UTC',Object.create({hour:'numeric'}))).toContain('UTC');
  expect(formatZonedTime(instant,['en-US'] as unknown as string,'UTC',{hour:'numeric'})).toContain('UTC');
  expect(formatZonedTime(null,'en-US','UTC')).toBe('—');
  expect(formatZonedTime(1e20,'en-US','UTC')).toBe('—');
  expect(formatZonedTime(instant,'en-US','Invalid/Zone')).toBe('—');

  // Swap Intl.DateTimeFormat constructor to exercise clock cache invalidation.
  const RealDTF=Intl.DateTimeFormat;
  try{
   Object.defineProperty(Intl,'DateTimeFormat',{
    configurable:true,writable:true,
    value:function WrappedDTF(locale:string,opts?:Intl.DateTimeFormatOptions){return new RealDTF(locale,opts);},
   });
   expect(formatZonedTime(instant,'en-US','UTC')).toContain('UTC');
  }finally{
   Object.defineProperty(Intl,'DateTimeFormat',{configurable:true,writable:true,value:RealDTF});
  }
 });

 it('covers formatCountdown fallbacks (unit throw, ListFormat throw, NaN) and watchCountdown timer lifecycle',()=>{
  expect(formatCountdown(Number.NaN)).toEqual({visible:'—',spoken:'—'});

  const RealNF=Intl.NumberFormat;
  const RealLF=Intl.ListFormat;
  try{
   Object.defineProperty(Intl,'NumberFormat',{
    configurable:true,writable:true,
    value:function NoUnitNF(locale:string,opts?:Intl.NumberFormatOptions){
     if(opts?.style==='unit')throw new RangeError('no unit');
     return new RealNF(locale,opts);
    },
   });
   Object.defineProperty(Intl,'ListFormat',{
    configurable:true,writable:true,
    value:function ThrowingLF(){throw new Error('no list');},
   });
   // Singular + plural unit fallbacks + narrow dayPrefix fallback + ListFormat constructor catch.
   expect(formatCountdown((86400+3600+60)*1000,'en-US')).toEqual({visible:'1d 01:01:00',spoken:'1 day, 1 hour, 1 minute'});
   expect(formatCountdown((2*86400+2*3600+2*60)*1000,'en-US')).toEqual({visible:'2d 02:02:00',spoken:'2 days, 2 hours, 2 minutes'});
   expect(formatCountdown(1000,'en-US')).toEqual({visible:'0:00:01',spoken:'1 second'});
   expect(formatCountdown(5000,'en-US')).toEqual({visible:'0:00:05',spoken:'5 seconds'});

   // ListFormat instance whose .format() throws.
   Object.defineProperty(Intl,'ListFormat',{
    configurable:true,writable:true,
    value:function BrokenFormatLF(){return {format(){throw new Error('format boom');}};},
   });
   expect(formatCountdown(120000,'en-US').spoken).toBe('2 minutes');
  }finally{
   Object.defineProperty(Intl,'NumberFormat',{configurable:true,writable:true,value:RealNF});
   Object.defineProperty(Intl,'ListFormat',{configurable:true,writable:true,value:RealLF});
  }

  vi.useFakeTimers();
  vi.setSystemTime(10_000);
  const seen:(number|null)[]=[];
  const stopNan=watchCountdown(Number.NaN,s=>seen.push(s));
  expect(seen).toEqual([null]);
  stopNan();

  const farSeen:(number|null)[]=[];
  const stopFar=watchCountdown(10_000+1e19,s=>farSeen.push(s));
  expect(farSeen).toEqual([null]);
  expect(vi.getTimerCount()).toBe(0);
  stopFar();

  const ticks:(number|null)[]=[];
  const stop=watchCountdown(12_500,s=>ticks.push(s));
  expect(ticks).toEqual([3]);
  vi.advanceTimersByTime(500);
  expect(ticks).toEqual([3,2]);
  vi.advanceTimersByTime(2000);
  expect(ticks).toEqual([3,2,1,0]);
  stop();
 });
});

describe('gesture-sheet coverage',()=>{
 it('covers backdropProgress collapsed range, releaseTarget empty/edge cases, and validateSnapPoints',()=>{
  expect(backdropProgress(100,100,100)).toBe(0);
  expect(backdropProgress(50,100,100)).toBe(1);
  expect(releaseTarget(50,0,[],100,true,0)).toBe(-1);
  expect(releaseTarget(100,500,[0,100],200,false,0)).toBe(1);
  // Upward flick after a long drag (>= SHEET_FLICK_REACH of room) falls through to nearest placement.
  expect(releaseTarget(200,-500,[0,300,600],800,true,600)).toBe(1);

  expect(()=>validateSnapPoints([])).toThrow('at least one snap point');
  expect(()=>validateSnapPoints([100],-1)).toThrow(RangeError);
  expect(()=>validateSnapPoints([100],0.5)).toThrow(RangeError);
  expect(()=>validateSnapPoints(['bad%' as SheetSnapPoint])).toThrow(RangeError);
  expect(()=>validateSnapPoints([Number.NaN])).toThrow(RangeError);
  expect(()=>validateSnapPoints([0])).toThrow(RangeError);
  expect(()=>validateSnapPoints(['0%'])).toThrow(RangeError);
  expect(()=>validateSnapPoints(['101%'])).toThrow(RangeError);
  expect(()=>validateSnapPoints([200,'50%','100%'])).not.toThrow();
 });
});

describe('language-search, picker-search & rank-picker-tokens coverage',()=>{
 it('filters languages with accent folding, cache hits, cache invalidation, and missing descriptions',()=>{
  const list=[
   {code:'fr',name:'Français',description:'French'},
   {code:'en',name:'English'},
  ];
  expect(filterLanguages(list,'  ')).toEqual(list);
  expect(filterLanguages(list,'francais').map(x=>x.code)).toEqual(['fr']);
  // Cache hit
  expect(filterLanguages(list,'french').map(x=>x.code)).toEqual(['fr']);
  // Mutate name, description, and code to cover all cache invalidation comparisons
  list[0].name='Español';
  expect(filterLanguages(list,'espanol').map(x=>x.code)).toEqual(['fr']);
  list[0].description='Spanish';
  expect(filterLanguages(list,'spanish').map(x=>x.code)).toEqual(['fr']);
  list[0].code='es';
  expect(filterLanguages(list,'es').map(x=>x.code)).toEqual(['es']);
 });

 it('ranks picker tokens across empty, full, disjoint, and partial hot lists',()=>{
  const tokens=[{id:'a'},{id:'b'},{id:'c'}];
  expect(rankPickerTokens(tokens)).toEqual({rows:tokens,hotCount:0});
  expect(rankPickerTokens(tokens,[])).toEqual({rows:tokens,hotCount:0});
  expect(rankPickerTokens(tokens,['a','b','c'])).toEqual({rows:tokens,hotCount:0});
  expect(rankPickerTokens(tokens,['missing'])).toEqual({rows:tokens,hotCount:0});
  expect(rankPickerTokens(tokens,['missing','c'])).toEqual({rows:[{id:'c'},{id:'a'},{id:'b'}],hotCount:1});
 });

 it('covers fuzzyMatch and incremental createPickerSearch narrowing/resetting',()=>{
  expect(fuzzyMatch('e t h','Ether')).toBe(true);
  expect(fuzzyMatch('xyz','Ether')).toBe(false);

  const catalog=[
   {id:'eth',name:'Ethereum',symbol:'ETH',chain:'Ethereum',chainId:1,keywords:'ether gas'},
   {id:'usdc',name:'USD Coin',symbol:'USDC',chain:'Ethereum',chainId:1},
   {id:'sol',name:'Solana',symbol:'SOL',chain:'Solana',chainId:101,keywords:'sol'},
  ];
  const search=createPickerSearch(catalog);
  expect(search('',null,['sol']).hotCount).toBe(1);
  // Chain filter only -> populates pool with empty lastNeedle
  expect(search('',1).rows.map(t=>t.id)).toEqual(['eth','usdc']);
  // Narrow from chain pool -> needle starts with ''
  expect(search('e',1).rows.map(t=>t.id)).toEqual(['eth','usdc']);
  // Narrow incrementally -> needle starts with 'e'
  expect(search('ethg',1).rows.map(t=>t.id)).toEqual(['eth']);
  // Backspace -> full scan
  expect(search('usd',1).rows.map(t=>t.id)).toEqual(['usdc']);
  // Switch chain -> full scan
  expect(search('sol',101).rows.map(t=>t.id)).toEqual(['sol']);
  // Global search across chains
  expect(search('sol',null).rows.map(t=>t.id)).toEqual(['sol']);
 });
});

describe('live-stream coverage',()=>{
 it('covers connectionReady, chatCanConnect, chatCanDisconnect, feedFrame and feedLines',()=>{
  expect(connectionReady({endpoint:'',key:'k'})).toBe(false);
  expect(connectionReady({endpoint:'rtmps://live.example.com/app',key:'   '})).toBe(false);
  expect(connectionReady({endpoint:'not a url',key:'k'})).toBe(false);
  expect(connectionReady({endpoint:'https://example.com',key:'k'})).toBe(false);
  expect(connectionReady({endpoint:'rtmps:///no-host',key:'k'})).toBe(false);
  expect(connectionReady({endpoint:'rtmps://live.example.com/app',key:'secret'})).toBe(true);
  expect(connectionReady({endpoint:'rtmp://live.example.com/app',key:'secret'})).toBe(true);
  expect(connectionReady({endpoint:'srt://live.example.com:9000',key:'secret'})).toBe(true);

  expect(chatCanConnect('signedOut')).toBe(true);
  expect(chatCanConnect('connected')).toBe(false);
  expect(chatCanDisconnect('connected')).toBe(true);
  expect(chatCanDisconnect('failed')).toBe(true);
  expect(chatCanDisconnect('signedOut')).toBe(false);

  const seen=new Map<string,number>();
  const msgs=[{id:'1'},{id:'2'},{id:'3'}];
  expect(feedFrame(msgs,seen,0,2,5000).lines).toHaveLength(3);
  expect(feedFrame(msgs,seen,0,0,0).lines).toHaveLength(3);
  expect(feedFrame(msgs,seen,0,1.5,-1).lines).toHaveLength(3);
  expect(feedLines(msgs,2)).toHaveLength(2);
  expect(feedLines(msgs,0)).toHaveLength(3);
 });
});

describe('messages, motion-blur, number-flow, referral & toast coverage',()=>{
 it('covers all message formatters, resultCount caching, and resolveMessages branches',()=>{
  expect(messageKeys.length).toBeGreaterThan(50);
  expect(defaultMessages.dismissNotice('Saved','Dismiss')).toBe('Dismiss Saved');
  expect(defaultMessages.pageOf('1','3')).toBe('Page 1 of 3');
  expect(resultCount(1,'en-US')).toBe('1 result');
  expect(resultCount(2,'en-US')).toBe('2 results');
  expect(resultCount(1200,'en-US')).toBe('1,200 results');
  expect(resultCount(1200,'bad_locale!!!')).toBe('1200 results');
  expect(resultCount(1200,'bad_locale!!!')).toBe('1200 results');
  expect(resultCount(1200,'en-US')).toBe('1,200 results');
  expect(resultCount(2,'de-DE')).toBe('2 results');
  expect(defaultMessages.progressValue('5','10')).toBe('5 of 10');
  expect(defaultMessages.reviewAssetOrder('ETH')).toBe('Review ETH order');
  expect(defaultMessages.amountInAsset('ETH')).toBe('Amount (ETH)');
  expect(defaultMessages.availableAmount('10')).toBe('Available: 10');
  expect(defaultMessages.confirmOrderDescription('1','ETH')).toContain('1 ETH');
  expect(defaultMessages.swapSelectToken('from')).toBe('Select from token');
  expect(defaultMessages.swapAmount('from')).toBe('from amount');
  expect(defaultMessages.swapInsufficient('ETH')).toBe('Insufficient ETH');
  expect(defaultMessages.swapSlippage('0.5%')).toBe('Slippage 0.5%');
  expect(defaultMessages.swapFee('$1')).toBe('Fee $1');
  expect(defaultMessages.sendWarning('ETH','Base')).toContain('ETH');

  expect(resolveMessages(defaultMessages)).toBe(defaultMessages);
  const custom=resolveMessages(defaultMessages,{close:'Fermer',pageOf:(a,b)=>`${a}/${b}`,search:123 as unknown as string,swapFee:'bad' as unknown as (a:string)=>string});
  expect(custom.close).toBe('Fermer');
  expect(custom.pageOf('1','2')).toBe('1/2');
  expect(custom.search).toBe('Search');
  expect(resolveMessages(defaultMessages,{close:'Close'},true)).toBe(defaultMessages);
  const reused=resolveMessages(defaultMessages,{close:'X'},true);
  expect(reused).not.toBe(defaultMessages);
  expect(reused.close).toBe('X');
  const partial=resolveMessages({close:'Close'} as Record<string,string>,{cancel:'Cancel'},true);
  expect(partial.cancel).toBe('Cancel');
 });

 it('covers motion-blur helpers and edge cases',()=>{
  expect([motionBlurShutterMs,motionBlurThreshold,motionBlurRamp,motionBlurMaxLength,motionBlurOpacity]).toHaveLength(5);
  expect(motionBlurTravel(10,0)).toBe(0);
  expect(motionBlurTravel(10,150)).toBe(0);
  expect(motionBlurTravel(Number.NaN,16)).toBe(0);
  expect(motionBlurTravel(16,16)).toBe(12.5);

  expect(motionBlurWeight(Number.NaN)).toBe(0);
  expect(motionBlurWeight(1)).toBe(0);
  expect(motionBlurWeight(4.5)).toBeCloseTo(0.5);
  expect(motionBlurWeight(100)).toBe(1);

  expect(motionBlurCopy(1,1,2)).toEqual({offset:0,opacity:0});
  expect(motionBlurCopy(10,1,0)).toEqual({offset:0,opacity:0});
  expect(motionBlurCopy(10,0,2)).toEqual({offset:0,opacity:0});
  expect(motionBlurCopy(10,3,2)).toEqual({offset:0,opacity:0});
  expect(motionBlurCopy(10,1,2).offset).toBeLessThan(0);
  expect(motionBlurCopy(-100,2,2).offset).toBe(motionBlurMaxLength);

  expect(motionBlurCopies(0.5)).toEqual([]);
  expect(motionBlurCopies(10)).toHaveLength(2);
  expect(motionBlurCopies(10,3)).toHaveLength(3);

  expect(motionBlurTravels([0],100,200)).toEqual([0]);
  expect(motionBlurTravels([0,1],100,0)).toEqual([0,0]);
  expect(motionBlurTravels([0,0.25,0.75,1],100,100)).toHaveLength(4);
 });

 it('covers number-flow bezier fallback, bisection, sample cache eviction, and loop start',()=>{
  expect(numberFlowBezier('unknown' as NumberFlowEasing)).toEqual([0.22,1,0.36,1]);
  // Exercises Newton flat-slope break, Newton 8-iteration fallthrough, and bisection high/low/break.
  expect(numberFlowBezierAt([0,0,0,1],0.0001)).toBeGreaterThan(0);
  expect(numberFlowBezierAt([0,0,0,1],0.01)).toBeGreaterThan(0);
  for(let i=0;i<70;i++){
   expect(numberFlowEasingSamples([i/100,0,1,1])).toHaveLength(61);
  }
  // Growing with shared suffix hits oldEnd--/newEnd--; shrinking without changing remaining hits added===undefined.
  expect(numberFlowLoopStart([{key:'0',digit:5,place:0}],[{key:'1',digit:1,place:1},{key:'0',digit:5,place:0}])).toBe(1);
  expect(numberFlowLoopStart([{key:'1',digit:1,place:1},{key:'0',digit:5,place:0}],[{key:'0',digit:5,place:0}])).toBe(1);
 });

 it('covers referral contract helpers and constants',()=>{
  expect(referralRewardsFormat.minimumFractionDigits).toBe(2);
  expect(referralVolumeFormat.currency).toBe('USD');
  expect(referralCopiedMs).toBe(2000);

  expect(referralProgress(null,10000)).toBe(0);
  expect(referralProgress(Number.NaN,10000)).toBe(0);
  expect(referralProgress(5000,Number.NaN)).toBe(0);
  expect(referralProgress(5000,0)).toBe(0);
  expect(referralProgress(-50,10000)).toBe(0);
  expect(referralProgress(2500,10000)).toBe(0.25);
  expect(referralProgress(20000,10000)).toBe(1);

  expect(referralStage(0,10000,'BLOX')).toBe('share');
  expect(referralStage(null,10000,null)).toBe('progress');
  expect(referralStage(Number.NaN,10000,null)).toBe('progress');
  expect(referralStage(10000,Number.NaN,null)).toBe('progress');
  expect(referralStage(5000,10000,null)).toBe('progress');
  expect(referralStage(10000,10000,null)).toBe('create');

  expect(normalizeReferralCode('ab-c_123!'.repeat(5))).toBe('ABC123ABC123ABC123AB');

  expect(referralClaimable(null)).toBe(false);
  expect(referralClaimable(Number.NaN)).toBe(false);
  expect(referralClaimable(0)).toBe(false);
  expect(referralClaimable(0.5)).toBe(false);
  expect(referralClaimable(1)).toBe(true);
  expect(referralClaimable(0.5,0.25)).toBe(true);
 });

 it('covers toast cap zero/negative limits, empty heights slot, and positive flick dismiss',()=>{
  const list:ToastEntry<string>[]=[
   {key:1,id:1,revision:0,duration:4000,leaving:false,value:'a'},
   {key:2,id:2,revision:0,duration:Infinity,leaving:false,value:'b'},
   {key:3,id:3,revision:0,duration:4000,leaving:true,value:'c'},
  ];
  expect(toastCap(list,0).map(e=>e.key)).toEqual([3]);
  expect(toastCap(list,-1).map(e=>e.key)).toEqual([3]);
  expect(toastUpsert(list,{key:4,id:4,duration:4000,value:'d'},0).map(e=>e.key)).toEqual([3]);
  expect(toastSlot(2,[],false,14,3,1)).toMatchObject({scaleX:0.9,scaleY:0.9});
  expect(toastSwipeDismisses(12,600,false,true)).toBe(true);
 });
});
