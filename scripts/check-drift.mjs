import {execFile} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
const runFile=promisify(execFile);
async function check(paths,generator){
 const before=paths.map(p=>readFileSync(p));
 await runFile(process.execPath,[fileURLToPath(new URL(generator,import.meta.url))],{maxBuffer:16*1024*1024});
 paths.forEach((p,i)=>{if(!readFileSync(p).equals(before[i]))throw new Error(`Stale generated artifact: ${p}`);});
}
await check(['packages/hig/tokens/src/index.ts','packages/hig/tokens/src/native-colors.ts','packages/hig/tokens/src/native-metrics.ts','packages/hig/tokens/src/with-alpha.ts','packages/hig/tokens/generated/tokens.css','packages/hig/tokens/generated/manifest.json','evidence/contrast.json'],'./generate.mjs');
await Promise.all([
 check(['packages/hig/native-fonts/src/index.ts','packages/hig/og-fonts/src/index.ts','packages/hig/og-fonts/src/node.ts'],'./generate-native-fonts-index.mjs'),
 check(['apps/docs/public/favicon.svg','fixtures/next/public/favicon.svg','apps/docs/public/og.png','planning/brand-artifacts.json','packages/hig/tokens/src/brand.ts','packages/hig/tokens/src/deposit-icons.ts'],'./generate-brand.mjs'),
 check(['docs/foundations/glossary.md','apps/docs/public/glossary.json'],'./generate-glossary.mjs'),
]);
console.log('Token, native font manifest, brand and glossary generation drift passed');
