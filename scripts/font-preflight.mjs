// #98: release dry run, quality and the packed font smokes read the generated TTFs. They are gitignored and come from
// `npm run generate:fonts` (Python). Check for them first and name the step instead of failing with a raw ENOENT.
import {existsSync,readdirSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
// Keep in sync with scripts/generate-native-fonts.py, scripts/ci-generate-fonts.sh and docs/governance/new-repository.md (tests/fonts.test.ts).
export const fontGeneratorRequirements=['fonttools[woff]==4.61.1','brotli==1.2.1'];
export const generatedFontDirectories=['packages/hig/native-fonts/fonts','packages/hig/og-fonts/fonts'];
export function generatedFontStatus(root='.'){
 const missing=new Set(),stale=new Set(),unexpected=[];
 const nativeDirectory='packages/hig/native-fonts/fonts';
 const nativeDirPath=join(root,nativeDirectory);
 const nativeManifestPath=join(nativeDirPath,'manifest.json');
 if(!existsSync(nativeManifestPath)){
  missing.add(`${nativeDirectory}/manifest.json`);
 }else{
  const outputs=JSON.parse(readFileSync(nativeManifestPath,'utf8')).outputs;
  const expected=new Set(['manifest.json','OFL.txt',...Object.keys(outputs)]);
  for(const [asset,hash] of Object.entries(outputs)){
   const path=join(nativeDirPath,asset);
   if(!existsSync(path))missing.add(`${nativeDirectory}/${asset}`);
   else if(createHash('sha256').update(readFileSync(path)).digest('hex')!==hash)stale.add(`${nativeDirectory}/${asset}`);
  }
  for(const entry of readdirSync(nativeDirPath).sort()){
   if(!expected.has(entry))unexpected.push(`${nativeDirectory}/${entry}`);
  }
 }
 // og-fonts shares the byte-identical TTFs and OFL.txt in native-fonts/fonts/ rather than duplicating them in the tarball.
 const ogDirectory='packages/hig/og-fonts/fonts';
 const ogDirPath=join(root,ogDirectory);
 const ogManifestPath=join(ogDirPath,'manifest.json');
 if(!existsSync(ogManifestPath)){
  missing.add(`${ogDirectory}/manifest.json`);
 }else{
  const outputs=JSON.parse(readFileSync(ogManifestPath,'utf8')).outputs;
  const expected=new Set(['manifest.json']);
  for(const [asset,hash] of Object.entries(outputs)){
   const path=join(nativeDirPath,asset);
   if(!existsSync(path))missing.add(`${nativeDirectory}/${asset}`);
   else if(createHash('sha256').update(readFileSync(path)).digest('hex')!==hash)stale.add(`${nativeDirectory}/${asset}`);
  }
  for(const entry of readdirSync(ogDirPath).sort()){
   if(!expected.has(entry))unexpected.push(`${ogDirectory}/${entry}`);
  }
 }
 return {missing:[...missing],stale:[...stale],unexpected};
}
export function generatedFontsMessage({missing,stale,unexpected=[]},task='This script'){
 const list=files=>files.slice(0,4).join(', ')+(files.length>4?` and ${files.length-4} more`:'');
 const problems=[
  missing.length?`${missing.length} generated font file(s) are missing: ${list(missing)}`:'',
  stale.length?`${stale.length} generated font file(s) do not match their manifest SHA-256: ${list(stale)}`:'',
  unexpected.length?`${unexpected.length} unexpected file(s) found in generated font directories: ${list(unexpected)}`:'',
 ].filter(Boolean).join('; ');
 return `${task} needs the generated native and OG TTF faces. ${problems}.
Run \`npm run generate:fonts\` first. It needs Python 3 with ${fontGeneratorRequirements.join(' and ')}:
  python3 -m pip install ${fontGeneratorRequirements.map(r=>`"${r}"`).join(' ')}
  npm run generate:fonts
See docs/governance/new-repository.md.`;
}
export function assertGeneratedFonts(task,root='.'){const status=generatedFontStatus(root);if(status.missing.length||status.stale.length||status.unexpected.length)throw Object.assign(Error(generatedFontsMessage(status,task)),{code:'HIG_GENERATED_FONTS'});}
// Entry points: print the actionable message (no stack trace) and exit non-zero.
export function requireGeneratedFonts(task,root='.'){try{assertGeneratedFonts(task,root);}catch(error){if(error.code!=='HIG_GENERATED_FONTS')throw error;console.error(error.message);process.exit(1);}}
