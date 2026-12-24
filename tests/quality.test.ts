import {afterEach,it,expect} from 'vitest';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
// @ts-expect-error Executable JavaScript gate tested through its public functions.
import {checkExports,assertBudget,checkPlatformImports,checkChartBoundary,checkContractImports} from '../scripts/quality.mjs';
// @ts-expect-error Executable anti-drift gate.
import {driftViolations} from '../scripts/drift.mjs';
import * as swapBlockModule from '../packages/hig/react/src/blocks/swap-block';
import * as pickersModule from '../packages/hig/react/src/blocks/pickers';
import * as blocksAggregateModule from '../packages/hig/react/src/blocks';
const tempDirs:string[]=[];
const makeTempDir=(prefix:string)=>{const dir=mkdtempSync(join(tmpdir(),prefix));tempDirs.push(dir);return dir;};
afterEach(()=>{while(tempDirs.length)rmSync(tempDirs.pop()!,{recursive:true,force:true});});
it('fails invalid package exports',()=>{const directory=makeTempDir('hig-invalid-export-');writeFileSync(join(directory,'package.json'),JSON.stringify({name:'invalid',exports:{'.':'./missing.js'}}));expect(()=>checkExports(directory)).toThrow('Invalid export');});
it('fails a deliberate budget regression',()=>{expect(()=>assertBudget('button',101,100)).toThrow('Budget regression');expect(()=>assertBudget('button',100,100)).not.toThrow();});
it('fails cross-platform imports instead of silently skipping native checks',()=>{const directory=makeTempDir('hig-invalid-platform-');mkdirSync(join(directory,'dist'));writeFileSync(join(directory,'dist','button.js'),"import {View} from 'react-native';");expect(()=>checkPlatformImports(directory,'web')).toThrow('Invalid web platform import');});
it('rejects copied tokens/obsolete imports and expired exceptions',()=>{const copied="import { Button } from '@workspace/ui/button'; const green='#00ff3f';";expect(driftViolations(copied,'surface.tsx',[])).toHaveLength(2);expect(driftViolations(copied,'surface.tsx',[{path:'surface.tsx',rule:'copied-palette',owner:'maintainer',reason:'approved',expires:'2000-01-01'}])).toHaveLength(2);});
it('a deliberately stale generated token artifact fails the real anti-drift command',()=>{const directory=makeTempDir('hig-stale-token-');mkdirSync(join(directory,'packages/hig/tokens'),{recursive:true});writeFileSync(join(directory,'packages/hig/tokens/source.json'),readFileSync('packages/hig/tokens/source.json'));writeFileSync(join(directory,'packages/hig/tokens/upstream-palette.json'),readFileSync('packages/hig/tokens/upstream-palette.json'));const generator=resolve('scripts/generate.mjs');expect(spawnSync(process.execPath,[generator],{cwd:directory}).status).toBe(0);writeFileSync(join(directory,'packages/hig/tokens/generated/tokens.css'),'stale');const check=spawnSync(process.execPath,[resolve('scripts/check-drift.mjs')],{cwd:directory,encoding:'utf8'});expect(check.status).not.toBe(0);expect(check.stderr).toContain('Stale generated artifact');});
it('a stale radius/type/motion/density role fails the real anti-drift command (#66)',()=>{const directory=makeTempDir('hig-stale-role-');mkdirSync(join(directory,'packages/hig/tokens'),{recursive:true});writeFileSync(join(directory,'packages/hig/tokens/source.json'),readFileSync('packages/hig/tokens/source.json'));writeFileSync(join(directory,'packages/hig/tokens/upstream-palette.json'),readFileSync('packages/hig/tokens/upstream-palette.json'));const generator=resolve('scripts/generate.mjs');expect(spawnSync(process.execPath,[generator],{cwd:directory}).status).toBe(0);const css=join(directory,'packages/hig/tokens/generated/tokens.css');writeFileSync(css,readFileSync(css,'utf8').replace('--hig-motion-duration-fast: 180ms;','--hig-motion-duration-fast: 200ms;'));const check=spawnSync(process.execPath,[resolve('scripts/check-drift.mjs')],{cwd:directory,encoding:'utf8'});expect(check.status).not.toBe(0);expect(check.stderr).toContain('Stale generated artifact');});
it('@bloxwap/hig names @bloxwap/chart only as a required peer and has no ./react/chart entry (#96)',()=>{
 const pkg=JSON.parse(readFileSync('packages/hig/package.json','utf8'));
 expect(pkg.name).toBe('@bloxwap/hig');expect(pkg.version).toBe(JSON.parse(readFileSync('package.json','utf8')).version);
 expect(pkg.exports['./react/chart']).toBeUndefined();expect(pkg.exports['./chart']).toEqual({types:'./chart/dist/index.d.ts',import:'./chart/dist/index.js',default:'./chart/dist/index.js'});
 expect(pkg.peerDependencies['@bloxwap/chart']).toBe('^0.3.0 || ^0.4.0 || ^0.5.0');expect(pkg.peerDependenciesMeta['@bloxwap/chart']).toBeUndefined();
 expect(pkg.dependencies).toBeUndefined();
 expect(()=>checkChartBoundary()).not.toThrow();
});

it('the chart boundary gate rejects an optional or missing @bloxwap/chart peer and chart imports outside ./chart',()=>{
 const fixture=(manifest:object)=>{const root=makeTempDir('hig-chart-boundary-');writeFileSync(join(root,'package.json'),JSON.stringify({name:'@bloxwap/hig',...manifest}));return root;};
 const required={peerDependencies:{'@bloxwap/chart':'^0.3.0'}};
 expect(()=>checkChartBoundary(fixture(required))).not.toThrow();
 expect(()=>checkChartBoundary(fixture({}))).toThrow('required peer only');
 expect(()=>checkChartBoundary(fixture({...required,peerDependenciesMeta:{'@bloxwap/chart':{optional:true}}}))).toThrow('required peer only');
 expect(()=>checkChartBoundary(fixture({...required,dependencies:{'@bloxwap/chart':'^0.3.0'}}))).toThrow('required peer only');
 const adapter=fixture(required);mkdirSync(join(adapter,'chart/dist'),{recursive:true});writeFileSync(join(adapter,'chart/dist/index.js'),"export const load=()=>import('@bloxwap/chart/react');");
 expect(()=>checkChartBoundary(adapter)).not.toThrow();
 const leaked=fixture(required);mkdirSync(join(leaked,'react/dist'),{recursive:true});writeFileSync(join(leaked,'react/dist/chart.js'),"export const load=()=>import('@bloxwap/chart/react');");
 expect(()=>checkChartBoundary(leaked)).toThrow('react dist/chart.js imports @bloxwap/chart');
});

it('blocks entries exist for every block, and nothing is published under the earlier recipes name',()=>{
 const exportsMap=JSON.parse(readFileSync('packages/hig/package.json','utf8')).exports as Record<string,unknown>;
 expect(Object.keys(exportsMap).filter(key=>key.includes('/recipes'))).toEqual([]);
 for(const key of ['./react/blocks/account-block','./react/blocks/token-action-block','./react/blocks/manage-position-block','./react/blocks/trade-history-list-block','./react/blocks/trade-history-detail-block','./react/blocks/target-block','./native/target-block','./react/blocks/position-block','./native/position-block','./react/blocks/profile-block','./native/profile-block','./react/blocks/assets-block','./native/assets-block','./react/blocks/confirm-block','./native/confirm-block','./react/blocks/preset-picker-block','./native/preset-picker-block','./react/blocks/reward-block','./native/reward-block','./react/blocks/sound-haptics-block','./native/sound-haptics-block','./react/blocks/signals-block','./native/signals-block','./react/blocks/notifications-block','./native/notifications-block','./react/blocks/language-block','./native/language-block','./react/blocks/screen-header','./native/screen-header'])expect(exportsMap[key],key).toBeDefined();
});
it('publishes each renamed block under its one name and path: the superseded names and paths are gone',()=>{
 const manifest=JSON.parse(readFileSync('packages/hig/package.json','utf8'));const exportsMap=manifest.exports as Record<string,unknown>;
 for(const key of ['./react/blocks/swap-panel-block','./react/blocks/swap-panel','./native/gesture-sheet-next','./react/wallet-address-core'])expect(exportsMap[key],key).toBeUndefined();
 for(const key of ['./react/blocks/swap-block','./native/gesture-sheet','./react/wallet-address'])expect(exportsMap[key],key).toBeDefined();
 for(const name of ['SwapPanelBlock','SwapPanel','FromPicker','ToPicker'])for(const entry of [swapBlockModule,pickersModule,blocksAggregateModule])expect(name in entry,name).toBe(false);
 // Nothing in the package is marked deprecated: a superseded name is removed, not carried.
 const sources=['react','native','chart','contracts','feedback','tokens'].flatMap(entry=>readdirSync(`packages/hig/${entry}/src`,{recursive:true}).map(String).filter(file=>/\.tsx?$/.test(file)).map(file=>`packages/hig/${entry}/src/${file}`));
 expect(sources.filter(file=>readFileSync(file,'utf8').includes('@deprecated'))).toEqual([]);
});
it('rejects a renderer that imports the contracts index instead of the contract module it needs',()=>{
 const fixture=(source:string)=>{const root=makeTempDir('hig-contract-import-');mkdirSync(join(root,'native/dist'),{recursive:true});writeFileSync(join(root,'native/dist/button.js'),source);return root;};
 expect(()=>checkContractImports(fixture("import {formatNumber} from '@bloxwap/hig/contracts/format';"))).not.toThrow();
 expect(()=>checkContractImports(fixture("import {formatNumber} from '@bloxwap/hig/contracts';"))).toThrow('imports the @bloxwap/hig/contracts index');
 // The index itself stays whole for hosts: every module it gathers is also an entry of its own.
 const exportsMap=JSON.parse(readFileSync('packages/hig/package.json','utf8')).exports as Record<string,unknown>;
 const gathered=[...readFileSync('packages/hig/contracts/src/index.ts','utf8').matchAll(/from '\.\/([a-z-]+)\.js'/g)].map(match=>match[1]);
 expect(gathered).toEqual(expect.arrayContaining(['environment','format','decimal','invariants','picker-search']));
 for(const name of gathered)expect(exportsMap[`./contracts/${name}`],name).toEqual({types:`./contracts/dist/${name}.d.ts`,import:`./contracts/dist/${name}.js`,default:`./contracts/dist/${name}.js`});
});
it('every block the native blocks module gathers has an entry of its own, so no host needs the whole module',()=>{
 const exportsMap=JSON.parse(readFileSync('packages/hig/package.json','utf8')).exports as Record<string,unknown>;
 const source=readFileSync('packages/hig/native/src/blocks.tsx','utf8');
 // The module only gathers: a block defined here would be reachable through it alone.
 expect(source).not.toMatch(/^export (?:function|const) /m);
 const gathered=[...source.matchAll(/from '\.\/([a-z-]+)\.js'/g)].map(match=>match[1]);
 expect(gathered).toEqual(expect.arrayContaining(['swap-block','swap-parts','swap-amount-card','market-row','trade-entry','install-command','marketing-hero']));
 for(const name of gathered)expect(exportsMap[`./native/${name}`],name).toEqual({types:`./native/dist/${name}.d.ts`,import:`./native/dist/${name}.js`,default:`./native/dist/${name}.js`});
});
