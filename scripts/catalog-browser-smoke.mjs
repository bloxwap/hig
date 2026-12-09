import {undersizedTargets} from './target-size.mjs';
import {basePath} from '../apps/docs/site-config.mjs';
import {workspaceVersion} from './workspace-version.mjs';
import {chromium} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {dirname} from 'node:path';
import assert from 'node:assert/strict';
import {compareVisual} from './visual-diff.mjs';
import {visualBaselinePath,baselineNames,focusBaselineNames,focusDensities} from './visual-baseline.mjs';
import {selectHIGOption} from './select-option.mjs';
const {catalog}=JSON.parse(readFileSync('apps/docs/src/content.json','utf8'));
const browser=await chromium.launch({...(process.env.HIG_CHROME?{executablePath:process.env.HIG_CHROME}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const results=[];const visualFailures=[];const targetFailures=[];mkdirSync('artifacts/visual',{recursive:true});
function checkBaseline(slug,file){const baseline=visualBaselinePath(slug);mkdirSync(dirname(baseline),{recursive:true});if(process.env.HIG_UPDATE_VISUALS==='1'){writeFileSync(baseline,readFileSync(file));return {updated:true,baseline};}if(!existsSync(baseline)){const message=`missing visual baseline ${baseline} for ${process.platform}; review the CI capture ${file} before committing it (HIG_UPDATE_VISUALS=1). Do not reuse another OS baseline or loosen the 2%/24-channel thresholds`;visualFailures.push(`${slug}: ${message}`);return {failed:true,message};}try{return compareVisual(readFileSync(file),readFileSync(baseline));}catch(error){mkdirSync('evidence/visual-actuals',{recursive:true});writeFileSync(`evidence/visual-actuals/${slug}.png`,readFileSync(file));writeFileSync(`evidence/visual-actuals/${slug}.txt`,String(error?.message??error));visualFailures.push(`${slug}: ${error?.message??error}`);return {failed:true,message:String(error?.message??error)};}}
async function chooseState(page,entry,state){
 const label=state[0].toUpperCase()+state.slice(1);
 if(entry.name==='WalletAddress'){
  const href=state==='default'?'?':'?state='+state;
  await page.locator('.example-links a').filter({visible:true}).and(page.locator(`[href="${href}"]`)).click();
  assert.equal(await page.locator('.example-links a[aria-current="true"]').getAttribute('href'),href);
  return;
 }
 if(entry.name==='AddressLockup'){
  const [chain,orientation]=(state==='default'?'solana-vertical':state).split('-');
  for(const value of [chain,orientation])await page.getByRole('radio',{name:value[0].toUpperCase()+value.slice(1),exact:true}).click();
  await page.locator(`.example-canvas .hig-${orientation}-address[data-kind="${chain}"]`).waitFor();
  return;
 }
 if(await page.locator('.block-demo').count()){
  if(entry.states.length===1)return;
  if(entry.name==='ModalBlock'){
   await page.getByRole('tablist',{name:'App modals'}).getByRole('tab',{name:state==='default'?'Welcome':label.replaceAll('-',' ').replace(/\bv(\d+)\b/g,'V$1'),exact:true}).click();
  }else{
   const href=state==='default'?'?':'?state='+state;
   const link=page.locator(`.block-demo .example-links a[href="\${href}"]`);
   await link.click();
   assert.equal(await link.getAttribute('aria-current'),'true');
  }
  return;
 }
 await selectHIGOption(page,'Example state',label);
}
try{
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(120000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const entries=process.env.HIG_VISUAL_ONLY==='1'?catalog.filter(e=>baselineNames.has(e.name)||focusBaselineNames.has(e.name)):catalog;
 for(const entry of entries){
  await page.goto((process.env.HIG_DOCS_PREVIEW_URL??`http://localhost:4174${basePath}/`)+'docs/'+entry.route+'/',{waitUntil:'networkidle'});
  await page.evaluate(()=>document.fonts.ready);
  await page.locator('.example-frame').waitFor();
  for(const state of entry.states){
   await chooseState(page,entry,state);
   for(const density of ['comfortable','compact']){
    await page.evaluate(d=>{document.documentElement.setAttribute('data-hig-density',d);for(const el of document.querySelectorAll('[data-hig-density]'))el.setAttribute('data-hig-density',d);for(const el of document.querySelectorAll('.example-frame [data-density]'))el.setAttribute('data-density',d);},density);
    targetFailures.push(...(await page.evaluate(undersizedTargets,{density})).map(f=>({component:entry.name,state,...f})));
   }
   await page.evaluate(()=>{for(const el of document.querySelectorAll('[data-hig-density]'))el.setAttribute('data-hig-density','comfortable');for(const el of document.querySelectorAll('.example-frame [data-density]'))el.setAttribute('data-density','comfortable');});
   const axe=await new AxeBuilder({page}).include('.example-frame').withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
   const serious=axe.violations.filter(v=>v.impact==='critical'||v.impact==='serious').map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}));
   // The one contrast exemption (owner decision, 0.11.2): LiveStreamFeedBlock fades older lines towards nothing by design, and
   // LiveStreamChatBlock is where chat is read. Only text inside a faded feed line is excused; the newest line, at full strength, is still checked.
   if(entry.name==='LiveStreamFeedBlock')for(const violation of axe.violations.filter(v=>v.id==='color-contrast')){
    const faded=await page.evaluate(targets=>targets.map(target=>{const line=typeof target==='string'?document.querySelector(target)?.closest('.hig-live-feed-line'):null;return !!line&&Number(line.style.opacity)<1;}),violation.nodes.map(n=>n.target[0]));
    violation.nodes=violation.nodes.filter((_,index)=>!faded[index]);
   }
   axe.violations=axe.violations.filter(v=>v.nodes.length>0);
   assert.deepEqual(axe.violations,[],`${entry.name}/${state} accessibility`);assert.deepEqual(errors,[],`${entry.name}/${state} runtime`);
   const file=`artifacts/visual/${entry.slug}-${state}.png`;await page.locator('.example-frame').screenshot({path:file,animations:'disabled',caret:'hide'});
   let regression=null;
   if(baselineNames.has(entry.name))regression=checkBaseline(`${entry.slug}-${state}`,file);
   results.push({name:entry.name,state,regression,render:'passed',accessibility:'no serious/critical axe findings',capture:file,behaviorTests:'Shared family contract tests; this capture alone is not full behavioral certification'});
  }
  if(focusBaselineNames.has(entry.name)){
   await chooseState(page,entry,'default');
   const canvas=page.locator('.example-frame .example-canvas'),control=canvas.getByRole('slider');
   for(const density of focusDensities){
    await page.evaluate(d=>{for(const el of document.querySelectorAll('[data-hig-density]'))el.setAttribute('data-hig-density',d);},density);
    await page.locator('.example-frame [role="tabpanel"]:not([hidden]):has(> .example-canvas)').focus();await page.keyboard.press('Tab');
    assert.equal(await control.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true,`${entry.name} keyboard focus (${density})`);
    const state=`focus-${density}`,file=`artifacts/visual/${entry.slug}-${state}.png`;await page.locator('.example-frame').screenshot({path:file,animations:'disabled',caret:'hide'});
    results.push({name:entry.name,state,regression:checkBaseline(`${entry.slug}-${state}`,file),render:'passed',capture:file,behaviorTests:'Keyboard focus ring geometry is asserted in scripts/acceptance-browser-smoke.mjs'});
   }
   await page.evaluate(()=>{for(const el of document.querySelectorAll('[data-hig-density]'))el.setAttribute('data-hig-density','comfortable');for(const el of document.querySelectorAll('.example-frame [data-density]'))el.setAttribute('data-density','comfortable');});
  }
  console.log(`Catalog ${entry.name}: ${entry.states.length} states; ${results.length} captures passed`);
 }
 assert.deepEqual(targetFailures,[],`Undersized targets:\n${JSON.stringify(targetFailures,null,2)}`);
 console.log(`Target sizes: ${entries.length} components, all catalog states at comfortable (44px) and compact (36px) passed`);
 if(visualFailures.length){mkdirSync('evidence/visual-actuals',{recursive:true});writeFileSync('evidence/visual-actuals/summary.txt',visualFailures.join('\n')+'\n');throw Error(`Visual pixel regression in ${visualFailures.length} baseline state(s):\n${visualFailures.join('\n')}`);}
 writeFileSync(process.env.HIG_VISUAL_ONLY==='1'?'evidence/gaps-b-visual-baselines.json':'evidence/m5-visual-catalog.json',JSON.stringify({version:workspaceVersion,browser:await browser.version(),viewport:[390,844],reducedMotion:true,executedStates:results.length,components:entries.length,availableComponents:catalog.length,scope:process.env.HIG_VISUAL_ONLY==='1'?'representative baseline subset':'full shipped state matrix',physicalNative:'pending; typed/runnable native examples are separate from browser captures',results},null,2)+'\n');
 console.log(`Catalog visual/axe/runtime: ${entries.length} components, ${results.length} states passed`);
}finally{await browser.close();}
