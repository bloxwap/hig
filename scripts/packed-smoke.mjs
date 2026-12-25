import {execFileSync} from 'node:child_process';
import {accessSync,constants,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter,dirname,join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {requireGeneratedFonts} from './font-preflight.mjs';
import {checkChartBoundary,checkContractImports,checkCueHashes,checkExports,checkPlatformImports} from './quality.mjs';

function resolveBin(name){
 const names=process.platform==='win32'?[`${name}.cmd`,name]:[name];
 for(const dir of [dirname(process.execPath),...(process.env.PATH??'').split(delimiter)]){
  if(!dir)continue;
  for(const candidate of names){const full=join(dir,candidate);try{accessSync(full,constants.X_OK);return full;}catch{/* skip unreadable PATH entry */}}
 }
 return name;
}

requireGeneratedFonts('check:pack');
const root='packages/hig';
const manifest=JSON.parse(readFileSync(`${root}/package.json`,'utf8'));
checkExports(root);
checkPlatformImports(`${root}/react`,'web');
checkPlatformImports(`${root}/chart`,'web');
checkPlatformImports(`${root}/native`,'native');
checkContractImports(root);
checkChartBoundary(root);
checkCueHashes(`${root}/feedback/assets`);

const npmBin=resolveBin('npm');
const dir=mkdtempSync(join(tmpdir(),'hig-pack-check-'));
try{
 const [packed]=JSON.parse(execFileSync(npmBin,['pack','./packages/hig','--ignore-scripts','--json','--pack-destination',dir],{encoding:'utf8'}));
 const files=packed.files.map(file=>file.path);
 const fileSet=new Set(files);
 const targets=[];
 const collect=value=>{
  if(typeof value==='string')targets.push(value);
  else if(value&&typeof value==='object')Object.values(value).forEach(collect);
 };
 collect(manifest.exports);
 for(const target of targets){
  const normalized=target.replace(/^\.\//,'');
  if(normalized.includes('*')){
   const prefix=normalized.slice(0,normalized.indexOf('*'));
   if(!files.some(file=>file.startsWith(prefix)))throw new Error(`Missing wildcard export target in tarball: ${target}`);
  }else if(!fileSet.has(normalized)){
   throw new Error(`Missing export target in tarball: ${target}`);
  }
 }
 // Web consumers load fonts from @bloxwap/font; font binaries ship once under native-fonts/fonts/ (og-fonts shares them).
 const fontFile=/\.(?:ttf|otf|woff2?)$/i;
 const fontDirectories=['native-fonts/fonts/'];
 const strayFonts=files.filter(file=>fontFile.test(file)&&!fontDirectories.some(prefix=>file.startsWith(prefix)));
 if(strayFonts.length)throw new Error(`Font binaries outside font entries: ${strayFonts.join(', ')}`);
 const ogFontFiles=files.filter(file=>file.startsWith('og-fonts/'));
 if(!ogFontFiles.length)throw new Error('Missing og-fonts/ in packed tarball');
 const ogManifest=JSON.parse(readFileSync(join(root,'og-fonts/fonts/manifest.json'),'utf8'));
 const ogSharedFaces=Object.keys(ogManifest.outputs).map(asset=>`native-fonts/fonts/${asset}`);
 for(const face of [...ogSharedFaces,'native-fonts/fonts/OFL.txt']){
  if(!fileSet.has(face))throw new Error(`Missing shared font asset in tarball: ${face}`);
 }
 const ogFontsLimit=1_000_000;
 const ogFontsGzip=[...ogFontFiles,...ogSharedFaces].reduce((sum,file)=>sum+gzipSync(readFileSync(join(root,file)),{level:9}).length,0);
 if(ogFontsGzip>=ogFontsLimit)throw new Error(`@bloxwap/hig/og-fonts compresses to ${ogFontsGzip} B, over the ${ogFontsLimit} B OG budget (#99)`);
 // Viewport native module files must ship in @bloxwap/hig while compiled staticlibs/target dirs stay excluded.
 const requiredViewportFiles=[
  'expo-module.config.json',
  'viewport/ensure-prebuilt.mjs',
  'viewport/ios/HigViewport.podspec',
  'viewport/android/build.gradle',
  'rust/hig-gpu/include/hig_viewport.h',
 ];
 for(const req of requiredViewportFiles){
  if(!fileSet.has(req))throw new Error(`Missing viewport native integration file in tarball: ${req}`);
 }
 const leakedBinaries=files.filter(file=>/\.(?:a|so|dylib|wasm)$/i.test(file)||file.startsWith('rust/target/'));
 if(leakedBinaries.length)throw new Error(`Compiled native/Rust binaries must not ship inside @bloxwap/hig tarball: ${leakedBinaries.join(', ')}`);
 execFileSync(process.execPath,['fixtures/ssr/smoke.mjs'],{stdio:'inherit'});
 console.log(`Packed sanity passed: ${manifest.name}@${manifest.version} (${files.length} files, ${packed.size} B tarball, ${ogFontsGzip} B OG fonts gzip)`);
}finally{
 rmSync(dir,{recursive:true,force:true});
}
