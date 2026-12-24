import {launchBrowser} from './browser-launcher.mjs';
import {workspaceVersion} from './workspace-version.mjs';
import {chromium,webkit,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {assertLoadedFace} from './font-check.mjs';
const stage=process.argv[2]??'m2';
const engine=process.env.HIG_BROWSER??'chromium';const launcher={chromium,webkit}[engine];if(!launcher)throw Error('Unsupported browser');
const browser=await launchBrowser(launcher,{...(engine==='chromium'&&process.env.HIG_CHROME?{executablePath:process.env.HIG_CHROME}:{}),headless:true,args:engine==='chromium'?['--no-sandbox','--disable-dev-shm-usage']:[]});
const label=stage==='m5'?`${stage}-${engine}`:stage;
try{
const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
const page=await context.newPage();page.setDefaultTimeout(120000);
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto(process.env.HIG_PREVIEW_URL??'http://localhost:4173',{waitUntil:'networkidle'});
// Plain CSS host: @font-face registers the literal families the token font roles fall back to (#65).
await assertLoadedFace(page,'.hig-button',/^Bloxwap Sans$/);await assertLoadedFace(page,'.hig-number',/^Bloxwap Mono$/);
await page.getByRole('button',{name:'Review order',exact:true}).click();
await expect(page.getByRole('dialog')).toBeVisible();
await page.keyboard.press('Escape');
await expect(page.getByRole('dialog')).toHaveCount(0);
await page.getByRole('tab',{name:'Preview',exact:true}).focus();
await page.keyboard.press('ArrowRight');
assert.equal(await page.getByRole('tab',{name:'Code',exact:true}).getAttribute('aria-selected'),'true');
assert.equal(await page.getByRole('button',{name:'Unavailable example',exact:true}).isDisabled(),true);
assert.equal(await page.getByRole('button',{name:'Busy example',exact:false}).isDisabled(),true);
if(stage==='m3'||stage==='m5'){
 assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('bloxwap_sfx'))),false);
 await page.getByRole('switch',{name:'Sound',exact:true}).check();
 await page.getByRole('button',{name:'Review order',exact:true}).click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('bloxwap.hig.feedback.v1')??'{}').sound===true);
 assert.equal(await page.getByRole('switch',{name:'Sound',exact:true}).isChecked(),true);
 await page.reload({waitUntil:'networkidle'});
 await page.getByRole('switch',{name:'Sound',exact:true}).waitFor();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('bloxwap.hig.feedback.v1')??'{}').sound===true);
 assert.equal(await page.getByRole('switch',{name:'Sound',exact:true}).isChecked(),true);
 await page.getByRole('switch',{name:'Sound',exact:true}).uncheck();
}
const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
const violations=axe.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)}));
assert.deepEqual(violations,[]);
assert.deepEqual(errors,[]);
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
await page.getByRole('tab',{name:'Preview',exact:true}).click();
await page.screenshot({path:`evidence/${label}-web-mobile.png`,fullPage:true});
await page.setViewportSize({width:1440,height:1000});
await page.getByLabel('Pro',{exact:true}).check();
await page.screenshot({path:`evidence/${label}-web-pro.png`,fullPage:true});
writeFileSync(`evidence/${label}-browser.json`,JSON.stringify({version:workspaceVersion,browser:await browser.version(),platform:`${process.platform} ${process.arch} ${engine} headless; no physical-device claim`,viewport:[390,844],checks:['no page errors','plain @font-face Bloxwap Sans/Mono loaded on .hig-button/.hig-number','modal Escape','keyboard tabs','no horizontal viewport overflow','zero axe WCAG findings'],violations},null,2)+'\n');
console.log(`Browser ${stage}: interaction/accessibility/screenshots passed`);

}finally{await browser.close();}
