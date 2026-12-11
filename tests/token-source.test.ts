import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import source from '../packages/hig/tokens/source.json';
// @ts-expect-error Executable token generator tested through its pure validator.
import {validateTokenSource} from '../scripts/generate.mjs';

describe('token source validation (#187)',()=>{
 function validate(mutate:(tokens:{colors:Record<string,Record<string,unknown>>;density:Record<string,Record<string,number>>;motion:Record<string,unknown>;space:Record<string,unknown>;safeArea:Record<string,unknown>})=>void){
  const tokens=structuredClone(source);mutate(tokens);
  validateTokenSource(tokens);
 }
 it('accepts the current source, including srgb-only and oklch-only colours',()=>{
  expect(()=>validate(tokens=>{delete tokens.colors.background.srgb;})).not.toThrow();
 });
 it.each([{}, {p3:[0,1,0]}, {srgb:'',oklch:' '}, {srgb:123}])('rejects colours without a fallback: %j',color=>{
  expect(()=>validate(tokens=>{tokens.colors.action=color;})).toThrow('colors.action requires srgb or oklch');
 });
 it.each(['missing','extra','new mode'])('rejects mismatched density keys: %s',kind=>{
  expect(()=>validate(tokens=>{
   if(kind==='missing')delete tokens.density.compact.gap;
   else if(kind==='extra')tokens.density.compact.extra=4;
   else tokens.density.dense={control:24};
  })).toThrow('must have the same keys as density.comfortable');
 });
 for(const group of ['motion','space','safeArea'] as const)it.each([0,-1,'12',null])(`rejects non-positive/non-numeric ${group}: %j`,value=>{
  expect(()=>validate(tokens=>{tokens[group][Object.keys(tokens[group])[0]]=value;})).toThrow('must be a positive finite number');
 });
});

describe('React density mirrors source tokens (#187)',()=>{
 const css=readFileSync('packages/hig/react/src/styles.css','utf8');
 for(const mode of ['comfortable','compact'] as const)it(`matches ${mode} control and gap in pixels`,()=>{
  const selector=mode==='comfortable'?':root':"[data-hig-density='compact']";
  const rule=css.slice(css.indexOf(selector)).split('}')[0];
  for(const metric of ['control','gap'] as const){
   const value=rule.match(new RegExp(`--hig-${metric}:\\s*([^;]+);`))?.[1];
   expect(value).toBe(`${source.density[mode][metric]}px`);
  }
 });
});
