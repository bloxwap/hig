import {it,expect} from 'vitest';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
// @ts-expect-error Executable lockfile gate (plain ESM, no types).
import {compareLockfiles,parseBunLock} from '../scripts/check-lockfiles.mjs';

const load=()=>({
  bun:parseBunLock(readFileSync('bun.lock','utf8')),
  manifests:new Map<string,unknown>(),
});
const run=({bun,manifests}:ReturnType<typeof load>)=>compareLockfiles({bun,manifest:(path:string)=>{if(manifests.has(path))return manifests.get(path);const file=join(path,'package.json');return existsSync(file)?JSON.parse(readFileSync(file,'utf8')):undefined;}});

it('bun.lock and every workspace package.json agree on direct dependencies',()=>{
  expect(run(load())).toEqual([]);
});
it('a package.json change without bun.lock fails',()=>{
  const state=load();const pkg=JSON.parse(readFileSync('package.json','utf8'));
  pkg.devDependencies.jsdom='0.0.1';state.manifests.set('',pkg);
  expect(run(state)).toEqual([`(root) devDependencies jsdom: package.json 0.0.1 but bun.lock ${state.bun.workspaces[''].devDependencies.jsdom}`]);
});
it('a direct dependency missing from bun.lock fails',()=>{
  const state=load();
  delete state.bun.packages.esbuild;
  expect(run(state)).toEqual(['(root) esbuild: not resolved in bun.lock']);
});

it('rejects a local tarball in bun.lock',()=>{
  const state=load();state.bun.packages['@bloxwap/icons']=['@bloxwap/icons@0.1.0','file:vendor/bloxwap-icons-0.1.0.tgz',{},'sha512-dead'];
  expect(run(state)).toEqual(['@bloxwap/icons: local tarball resolution file:vendor/bloxwap-icons-0.1.0.tgz cannot be installed on a clean release runner; use the published registry package']);
});

it('parses JSONC comments and trailing commas while preserving comment-like strings',()=>{
  const parsed=parseBunLock(`{
    // line comment
    "workspaces": {
      "": { "name": "demo", }, /* trailing comma + block comment */
    },
    "packages": {
      "url-like": ["pkg@1.0.0", "https://registry.npmjs.org/pkg//a/*b*/", { "note": "a, }" }, "sha512-ok",],
    },
  }`);
  expect(parsed).toEqual({
    workspaces:{'':{name:'demo'}},
    packages:{'url-like':['pkg@1.0.0','https://registry.npmjs.org/pkg//a/*b*/',{note:'a, }'},'sha512-ok']},
  });
});

it('rejects JavaScript expressions in bun.lock without executing them',()=>{
  const g=globalThis as Record<string,unknown>;
  delete g.__higLockfileRceMarker;
  for(const payload of [
    '((() => { globalThis.__higLockfileRceMarker = true; return { workspaces: {}, packages: {} }; })())',
    '(1 + 1)',
    'process.exit(1)',
    '/* unterminated',
  ]){
    expect(()=>parseBunLock(payload)).toThrow(SyntaxError);
  }
  expect(g.__higLockfileRceMarker).toBeUndefined();
});
