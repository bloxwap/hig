import {readdirSync,readFileSync} from 'node:fs';
import {expect,it,expectTypeOf} from 'vitest';
import {presets} from '../packages/hig/feedback/src/contract';
import type {CueAssets} from '../packages/hig/feedback/src/native';
// @ts-expect-error Node-only build tooling is plain JavaScript.
import {checkCues,checkCueManifest} from '../scripts/check-cues.mjs';
// @ts-expect-error Node-only build tooling is plain JavaScript.
import {compareCue,cueDirectory,measureCue,tolerances} from '../scripts/cue-utils.mjs';

it('keeps CueAssets keys derived from the semantic preset sounds',()=>{
 expectTypeOf<keyof CueAssets>().toEqualTypeOf<NonNullable<(typeof presets)[keyof typeof presets]['sound']>>();
 const manifest=JSON.parse(readFileSync('packages/hig/feedback/assets/manifest.json','utf8'));
 checkCueManifest(manifest);
});
it('keeps committed native WAV headers, envelopes and SHA-256 hashes aligned with the manifest',()=>{
 const manifest=JSON.parse(readFileSync(`${cueDirectory}/manifest.json`,'utf8'));
 expect(readdirSync(cueDirectory).filter(file=>file.endsWith('.wav')).sort()).toEqual(manifest.cues.map((cue:{file:string})=>cue.file).sort());
 for(const cue of manifest.cues){
  const committed=measureCue(`${cueDirectory}/${cue.file}`);
  expect(committed.sha256,cue.file).toBe(cue.sha256);
  expect(committed.bytes,cue.file).toBe(cue.bytes);
  compareCue(cue,committed,{durationMs:0,peakDbFS:0,rmsDbFS:0});
 }
});
it.skipIf(process.env.HIG_CHECK_CUES!=='1')('keeps committed native WAVs equivalent to the installed web recipes',()=>{
 expect(checkCues()).toBeGreaterThan(0);
},90000);
it('rejects stale exporter versions and missing or extra cues',()=>{
 const manifest=JSON.parse(readFileSync('packages/hig/feedback/assets/manifest.json','utf8'));
 const stale=structuredClone(manifest);stale.cues[0].packageVersion='0.0.0';
 expect(()=>checkCueManifest(stale)).toThrow(/version changed/);
 expect(()=>checkCueManifest({...manifest,cues:manifest.cues.slice(1)})).toThrow(/cue names/);
 expect(()=>checkCueManifest({...manifest,cues:[...manifest.cues,{name:'warning'}]})).toThrow(/cue names/);
});
it.each(['durationMs','peakDbFS','rmsDbFS'])('rejects retuned %s beyond tolerance',metric=>{
 const cue=JSON.parse(readFileSync('packages/hig/feedback/assets/manifest.json','utf8')).cues[0];
 expect(()=>compareCue(cue,{...cue,[metric]:cue[metric]+tolerances[metric]+0.1})).toThrow(new RegExp(metric));
 expect(()=>compareCue(cue,{...cue,[metric]:NaN})).toThrow(new RegExp(metric));
});
