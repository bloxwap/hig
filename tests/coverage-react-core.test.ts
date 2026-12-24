import React from 'react';
import {renderToString} from 'react-dom/server';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {NumberFlow} from '../packages/hig/react/src/animated-number';
import {
 animatedNumberReading,
 createAnimatedNumberModel,
 createAnimatedNumberTransitions,
 createFormattedAnimatedNumberModel,
 flatKey,
 numberFlowAnchorSide,
 numberFlowPlaces,
 numberFlowTokenKeys,
 type AnimatedNumberModel,
} from '../packages/hig/react/src/animated-number-model';
import {confetti} from '../packages/hig/react/src/confetti';
import {figureProps,figureReading} from '../packages/hig/react/src/figure';
import {GestureSheet,GestureSheetView} from '../packages/hig/react/src/gesture-sheet';
import {Tabs} from '../packages/hig/react/src/navigation';
import {rowMeasurements} from '../packages/hig/react/src/row-measurements';

afterEach(()=>{vi.restoreAllMocks();});

describe('SSR environment guards in node',()=>{
 it('renders NumberFlow, GestureSheet, Tabs and resolves confetti without window/document',async()=>{
  expect(renderToString(React.createElement(NumberFlow,{value:123}))).toContain('123');
  expect(renderToString(React.createElement(GestureSheet,{open:true,onOpenChange:()=>{},title:'Sheet',trigger:React.createElement('button',null,'Open'),children:'Body'}))).toContain('Open');
  expect(renderToString(React.createElement(GestureSheetView,{viewKey:'a'},'Step A'))).toContain('Step A');
  expect(renderToString(React.createElement(Tabs,{label:'Tabs',items:[{value:'a',label:'A',content:'Content'}]}))).toContain('Content');
  await expect(confetti({particleCount:5})).resolves.toBeUndefined();
 });
});

describe('figure helpers',()=>{
 it('builds figureProps and figureReading for known, formatted, affixed and unknown figures',()=>{
  expect(figureProps({value:12.5,prefix:'$',suffix:' USD'})).toEqual({value:12.5,options:undefined,prefix:'$',suffix:' USD'});
  expect(figureProps({value:12.5,formattedValue:'12.50',prefix:'$'})).toEqual({
   value:12.5,options:undefined,prefix:'$',suffix:undefined,formattedValue:'12.50',animateFormatted:true,
  });
  expect(figureReading({value:null},'en-US')).toBe('—');
  expect(figureReading({value:Number.NaN},'en-US')).toBe('—');
  expect(figureReading({value:12.5,prefix:'$',suffix:' USD'},'en-US',{minimumFractionDigits:2})).toBe('$12.50 USD');
  expect(figureReading({value:12.5,formattedValue:'12,50'},'en-US')).toBe('12,50');
  expect(figureReading({value:12.5},'en-US')).toBe('12.5');
 });
});

describe('rowMeasurements reset to estimate',()=>{
 it('removes height and delta entries when a row returns to its estimated height',()=>{
  const metrics=rowMeasurements(8,44);
  expect(metrics.measure(0,60)).toBe(true);
  expect(metrics.offset(1)).toBe(60);
  expect(metrics.measure(0,44)).toBe(true);
  expect(metrics.offset(1)).toBe(44);
  expect(metrics.measure(0,44)).toBe(false);
  expect([...metrics.measured()]).toEqual([]);
 });
});

describe('animated-number-model edge cases',()=>{
 it('serializes flatKey for primitives, undefined, null, symbols, cycles and nested objects',()=>{
  expect(flatKey(undefined)).toBe('');
  expect(flatKey(null)).toBe('onull');
  expect(flatKey(0)).toBe('n0');
  expect(flatKey(false)).toBe('bfalse');
  expect(flatKey({a:1,b:undefined,c:{d:'x'}})).toBe('{a\x01n1\x02c\x01{d\x01sx\x02\x02');
  expect(flatKey({a:Symbol('x')})).toBe('{a\x01sSymbol(x)\x02');
  const shared={k:1};
  expect(flatKey({a:shared,b:shared})).toBe('{a\x01{k\x01n1\x02\x02b\x01{k\x01n1\x02\x02');
  const cyclic:Record<string,unknown>={};
  cyclic.self=cyclic;
  expect(flatKey(cyclic)).toBe('{self\x01[circular]\x02');
  // Intl errors in animatedNumberReading / createAnimatedNumberModel fall back statically without throwing.
  expect(animatedNumberReading(42,'invalid_locale!!!')).toBe('42');
  expect(createAnimatedNumberModel(42,'invalid_locale!!!')).toMatchObject({reading:'42',animatable:false});
  expect(createAnimatedNumberModel(42,'en-US',{style:'currency'})).toMatchObject({reading:'42',animatable:false});
  expect(createAnimatedNumberModel(42,'invalid_locale!!!',undefined,'$42')).toMatchObject({reading:'$42',animatable:false});
 });

 it('exercises format cache sameOpts transitions, percent decimalModels and cap',()=>{
  expect(animatedNumberReading(12,'en-US')).toBe('12');
  expect(animatedNumberReading(13,'en-US')).toBe('13');
  const opts:Intl.NumberFormatOptions={minimumFractionDigits:1};
  expect(animatedNumberReading(1,'en-US',opts)).toBe('1.0');
  expect(animatedNumberReading(2,'en-US',opts)).toBe('2.0');
  expect(animatedNumberReading(3,'en-US')).toBe('3');
  expect(animatedNumberReading(4,'en-US',{})).toBe('4');
  expect(animatedNumberReading(5,'en-US',{minimumFractionDigits:1,maximumFractionDigits:2})).toBe('5.0');
  expect(animatedNumberReading(6,'en-US',{minimumFractionDigits:1})).toBe('6.0');
  opts.minimumFractionDigits=2;
  expect(animatedNumberReading(7,'en-US',opts)).toBe('7.00');
  expect(animatedNumberReading(8,'en-US',{maximumFractionDigits:2})).toBe('8');
  expect(animatedNumberReading(9,'en-US',{minimumFractionDigits:undefined})).toBe('9');

  const pct:Intl.NumberFormatOptions={style:'percent',minimumFractionDigits:2,maximumFractionDigits:2,signDisplay:'exceptZero'};
  expect(createAnimatedNumberModel(0,'en-US',pct).reading).toBe('0.00%');
  expect(createAnimatedNumberModel(0.0123,'en-US',pct).reading).toBe('+1.23%');
  expect(createAnimatedNumberModel(-0.0123,'en-US',pct).reading).toBe('-1.23%');
  expect(createAnimatedNumberModel(0.0456,'en-US',pct).reading).toBe('+4.56%');
  expect(createAnimatedNumberModel(-0.0789,'en-US',pct).reading).toBe('-7.89%');

  // Exceed the 8-shape decimalModels cap and hit non-digit mismatch in matchDecimalModel ('12' vs '-2').
  expect(createAnimatedNumberModel(12,'en-US',{useGrouping:false}).animatable).toBe(true);
  expect(createAnimatedNumberModel(-2,'en-US',{useGrouping:false}).animatable).toBe(true);
  for(let power=0;power<10;power++){
   const value=10**power;
   expect(createAnimatedNumberModel(value,'en-US',{useGrouping:false}).animatable).toBe(true);
  }
 });

 it('clears keptSystemDigits past 64 distinct numbering systems',()=>{
  const Original=Intl.NumberFormat;
  let seq=0;
  vi.spyOn(Intl,'NumberFormat').mockImplementation((function(_locale?:Intl.LocalesArgument,options?:Intl.NumberFormatOptions){
   const real=new Original('en-US',options?.useGrouping===false?{useGrouping:false}:options);
   const id=options?.useGrouping===false?'latn':`sys${seq++}`;
   return {
    format:(v:number)=>real.format(v),
    formatToParts:(v:number)=>real.formatToParts(v),
    resolvedOptions:()=>({...real.resolvedOptions(),locale:options?.useGrouping===false?'en-US':`en-${id}`,numberingSystem:options?.useGrouping===false?'latn':id}),
   } as unknown as Intl.NumberFormat;
  }) as unknown as typeof Intl.NumberFormat);
  for(let i=0;i<66;i++){
   expect(createAnimatedNumberModel(12,'en-US',{minimumIntegerDigits:1+(i%16),minimumFractionDigits:Math.floor(i/16)}).animatable).toBe(true);
  }
 });

 it('handles custom multi-char glyphs, decode failures, empty/mismatched parts and digitless readings',()=>{
  const Original=Intl.NumberFormat;
  let mode:'multi'|'bad-glyph'|'empty-nonascii'|'empty-ascii'|'short-offset'|'no-digits'|'bad-digits'='multi';
  const glyphs=['a','ab','c','d','e','f','g','h','i','j'];
  vi.spyOn(Intl,'NumberFormat').mockImplementation((function(_locale?:Intl.LocalesArgument,options?:Intl.NumberFormatOptions){
   if(options?.useGrouping===false&&options?.numberingSystem==='latn')return new Original('en-US',{useGrouping:false});
   if(options?.useGrouping===false&&(options?.numberingSystem==='custom'||options?.numberingSystem==='broken')){
    return {
     format:(v:number)=>options.numberingSystem==='broken'?'x':glyphs[v],
     formatToParts:(v:number)=>options.numberingSystem==='broken'?[{type:'literal',value:'x'}]:[{type:'integer',value:glyphs[v]}],
     resolvedOptions:()=>({locale:'en-US',numberingSystem:options.numberingSystem}),
    } as unknown as Intl.NumberFormat;
   }
   const real=new Original('en-US',options?.useGrouping===false?{useGrouping:false}:options);
   const sys=mode==='bad-digits'?'broken':mode==='multi'||mode==='bad-glyph'||mode==='empty-nonascii'?'custom':'latn';
   return {
    format:()=>{
     if(mode==='multi')return 'aba';
     if(mode==='bad-glyph')return 'abz';
     if(mode==='empty-nonascii'||mode==='empty-ascii')return 'X';
     if(mode==='short-offset')return '123';
     if(mode==='no-digits')return '---';
     return '12';
    },
    formatToParts:()=>{
     if(mode==='multi')return [{type:'integer',value:'aba'}];
     if(mode==='bad-glyph')return [{type:'integer',value:'abz'}];
     if(mode==='empty-nonascii'||mode==='empty-ascii')return [{type:'literal',value:'X'},{type:'integer',value:''}];
     if(mode==='short-offset')return [{type:'integer',value:'12'}];
     if(mode==='no-digits')return [{type:'literal',value:'---'}];
     return [{type:'integer',value:'12'}];
    },
    resolvedOptions:()=>({...real.resolvedOptions(),numberingSystem:sys}),
   } as unknown as Intl.NumberFormat;
  }) as unknown as typeof Intl.NumberFormat);

  mode='multi';
  const multi=createAnimatedNumberModel(10,'en-US',{minimumIntegerDigits:1});
  expect(multi.animatable).toBe(true);
  expect(multi.tokens.map(t=>t.value)).toEqual([1,0]);

  mode='bad-glyph';
  expect(createAnimatedNumberModel(10,'en-US',{minimumIntegerDigits:2}).animatable).toBe(false);

  mode='empty-nonascii';
  expect(createAnimatedNumberModel(10,'en-US',{minimumIntegerDigits:3}).animatable).toBe(false);

  mode='empty-ascii';
  expect(createAnimatedNumberModel(10,'en-US',{minimumIntegerDigits:4}).animatable).toBe(false);

  mode='short-offset';
  expect(createAnimatedNumberModel(10,'en-US',{minimumIntegerDigits:5}).animatable).toBe(false);

  mode='no-digits';
  expect(createAnimatedNumberModel(10,'en-US',{minimumIntegerDigits:6}).animatable).toBe(false);

  mode='bad-digits';
  expect(createAnimatedNumberModel(10,'en-US',{minimumIntegerDigits:7}).animatable).toBe(false);
 });

 it('covers formatted models with non-ASCII digits, mixed ASCII, bad locale and no digits',()=>{
  const arabic=createFormattedAnimatedNumberModel('١٢٣','ar-EG',true);
  expect(arabic.animatable).toBe(true);
  expect(arabic.digits?.[1]).toBe('١');

  const mixed=createFormattedAnimatedNumberModel('١2','ar-EG',true);
  expect(mixed.animatable).toBe(true);
  expect(mixed.digits?.[1]).toBe('1');

  const badLocale=createFormattedAnimatedNumberModel('€12','not_a_real_locale!!!',true);
  expect(badLocale.animatable).toBe(true);

  expect(createFormattedAnimatedNumberModel('BTC','en-US',true).animatable).toBe(false);
 });

 it('covers backward anchor search, unanchored removals, numberFlowPlaces, tokenKeys and anchorSide',()=>{
  // Trailing fraction digit leaves after decimal literal: backward search misses literal '.' then anchors on '1'.
  const from=createAnimatedNumberModel(1.2,'en-US',{minimumFractionDigits:1});
  const to=createAnimatedNumberModel(1,'en-US',{maximumFractionDigits:0});
  const tr=createAnimatedNumberTransitions(from,to);
  expect(tr.filter(t=>t.changed&&t.text==='').map(t=>t.oldText)).toEqual(['2']);

  // Disjoint models: neither forward nor backward search finds an anchor.
  const mA:AnimatedNumberModel={reading:'1',animatable:true,tokens:[{key:'digit:number:0',text:'1',digit:true,value:1,place:0,section:'number'}]};
  const mB:AnimatedNumberModel={reading:'2',animatable:true,tokens:[{key:'digit:number:5',text:'2',digit:true,value:2,place:5,section:'number'}]};
  expect(createAnimatedNumberTransitions(mA,mB).map(t=>t.key)).toEqual(['digit:number:5']);

  // numberFlowPlaces fallback defaults for missing value/place and exponent section.
  const synthetic:AnimatedNumberModel={
   reading:'1e2',
   animatable:true,
   tokens:[
    {key:'digit:number:0',text:'1',digit:true,section:'number'},
    {key:'digit:exponent:0',text:'2',digit:true,value:2,place:0,section:'exponent'},
   ],
  };
  expect(numberFlowPlaces(synthetic)).toEqual([
   {key:'digit:number:0',digit:0,place:null},
   {key:'digit:exponent:0',digit:2,place:null},
  ]);

  // numberFlowTokenKeys with consecutive literals between digits and missing section/place.
  const keys=numberFlowTokenKeys([
   {key:'digit:number:1',text:'1',digit:true,place:1,section:'number'},
   {key:'literal:0',text:' ',digit:false},
   {key:'literal:1',text:',',digit:false},
   {key:'digit:number:0',text:'2',digit:true},
  ]);
  expect(keys).toEqual(['digit:number:1','sep:number:0','sep:number:0:1','digit:number:0']);

  expect(numberFlowAnchorSide('pre:0')).toBe(1);
  expect(numberFlowAnchorSide('affix:prefix')).toBe(1);
  expect(numberFlowAnchorSide('digit:number:0')).toBe(1);
  expect(numberFlowAnchorSide('digit:number:-1')).toBe(-1);
  expect(numberFlowAnchorSide('post:0')).toBe(-1);
 });
});
