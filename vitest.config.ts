import {existsSync} from 'node:fs';
import os from 'node:os';
import {configDefaults,defineConfig} from 'vitest/config';

const cores=os.availableParallelism?.()??os.cpus().length;
// Cap default workers so parallel CI/local runs do not thrash jsdom; VITEST_MAX_WORKERS overrides explicitly.
const maxWorkers=process.env.VITEST_MAX_WORKERS===undefined
 ?Math.min(8,Math.max(2,cores-1))
 :Number(process.env.VITEST_MAX_WORKERS);
if(!Number.isSafeInteger(maxWorkers)||maxWorkers<1){
 throw new Error('VITEST_MAX_WORKERS must be a positive integer');
}
const includeDocsConfig=process.env.HIG_TEST_DOCS_DIST==='1'||process.argv.some(arg=>arg.includes('docs-site-config'));
if(process.env.HIG_TEST_DOCS_DIST===undefined&&process.argv.some(arg=>arg.includes('docs.test'))&&existsSync('apps/docs/dist/search.json')){
 process.env.HIG_TEST_DOCS_DIST='1';
}

export default defineConfig({
 test:{
  maxWorkers,
  testTimeout:15_000,
  coverage:{
   provider:'v8',
   include:['packages/hig/{contracts,tokens,react,chart,feedback}/src/**/*.{ts,tsx}'],
   thresholds:{
    statements:100,
    branches:100,
    functions:100,
    lines:100,
   },
  },
  projects:[
   {
    extends:true,
    test:{
     name:'node',
     environment:'node',
     include:['tests/**/*.test.{ts,tsx}'],
     exclude:[...configDefaults.exclude,'tests/**/*.dom.test.tsx',...(includeDocsConfig?[]:['tests/docs-site-config.test.ts'])],
    },
   },
   {
    extends:true,
    test:{
     name:'dom',
     environment:'jsdom',
     include:['tests/**/*.dom.test.tsx'],
    },
   },
  ],
 },
});
