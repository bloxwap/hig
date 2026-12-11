import {basePath} from '../apps/docs/site-config.mjs';
import {workspaceVersion} from './workspace-version.mjs';
import {chromium} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync} from 'node:fs';
const shellTargetSelectors=['button[data-search-full]','#nd-subnav > a','#nd-subnav button','#nd-sidebar a[data-active]','#nd-sidebar button[aria-expanded]','[data-toc-popover-trigger]','.docs-page-links > a','.component-link','.example-links a','.home-example-link','.example-frame > div > [role=tablist] > .hig-button','.code-toolbar .hig-button','#nd-page figure.shiki button[aria-live]','.seg button','.install-command .copy-btn','.home-header a','.home-header button','.home-intro-actions > .hig-button','.footer-col a'];
async function assertShellTargets(page,selectors=shellTargetSelectors,minimum=44){
 const failures=await page.evaluate(({selectors,minimum})=>selectors.flatMap(selector=>[...document.querySelectorAll(selector)].flatMap(element=>{
  if(!element.getClientRects().length||element.closest('[hidden],[inert]')||getComputedStyle(element).visibility==='hidden')return [];
  const rect=element.getBoundingClientRect();
  return rect.width+0.01>=minimum&&rect.height+0.01>=minimum?[]:[{selector,text:element.textContent?.trim().slice(0,60),width:rect.width,height:rect.height,minimum}];
 })),{selectors,minimum});
 assert.deepEqual(failures,[]);
}
const stage=process.argv[2]??'m4';
const browser=await chromium.launch({...(process.env.HIG_CHROME?{executablePath:process.env.HIG_CHROME}:{}),args:['--no-sandbox','--disable-dev-shm-usage'],headless:true});
try{
const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
const page=await context.newPage();page.setDefaultTimeout(120000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
const origin=process.env.HIG_DOCS_PREVIEW_URL??`http://localhost:4174${basePath}/`;
const settleLayout=async()=>{await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await page.waitForFunction(()=>document.getAnimations().every(animation=>animation.playState!=='running'||animation.effect?.getTiming().iterations===Infinity));};
const {pages,catalog}=JSON.parse(readFileSync('apps/docs/src/content.json','utf8'));
for(const entry of pages){const response=await context.request.get(origin+'docs/'+entry.route+'/');assert.equal(response.ok(),true,entry.route);assert.ok((await response.text()).includes(`${basePath}/_next/`));}
await page.goto(origin,{waitUntil:'networkidle'});
await page.evaluate(()=>document.fonts.ready);
assert.equal(await page.evaluate(()=>scrollY),0,'Embedded block previews leave the hero in view');
for(const entry of catalog.filter(entry=>entry.family==='blocks')){
  const name=entry.name.replace(/Block$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
  assert.equal(await page.getByRole('article',{name,exact:true}).count(),1,`Landing gallery includes ${entry.name}`);
}

assert.equal(await page.evaluate(()=>{const control=document.querySelector('.hig-button');const configured=getComputedStyle(document.documentElement).getPropertyValue('--font-bloxwap-sans').trim().split(',')[0].replaceAll('"','').trim();return !!control&&!!configured&&getComputedStyle(control).fontFamily.replaceAll('"','').includes(configured);}),true,'HIG controls must use the shipped Next Bloxwap face, not the host fallback font');
assert.equal(await page.locator('button[data-search-full]').evaluate(el=>getComputedStyle(el).fontSize),'14px');
assert.equal(await page.locator('button[data-search-full] kbd').first().evaluate(el=>{const rect=el.getBoundingClientRect();return rect.width>=24&&rect.height===24;}),true);
await assertShellTargets(page);
await page.screenshot({path:`evidence/${stage}-landing-desktop.png`,fullPage:true});
assert.equal(await page.locator('#playground, a[href$="#playground"]').count(),0);
await page.setViewportSize({width:390,height:844});
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
await page.goto(origin+'docs/',{waitUntil:'networkidle'});
await page.getByRole('button',{name:'Open Sidebar',exact:true}).click();
await page.locator('#nd-sidebar-mobile').getByRole('link',{name:'Component catalog',exact:true}).click();
await page.getByRole('heading',{name:'Component catalog',level:1,exact:true}).waitFor();
assert.equal(await page.locator('.component-link').count(),catalog.length,'Every component remains reachable from the grouped catalog');
for(const entry of catalog)assert.equal(await page.locator(`.component-link[href$="/docs/${entry.route}/"]`).count(),1,entry.name);
await assertShellTargets(page);
await page.screenshot({path:`evidence/${stage}-catalog-mobile.png`,fullPage:true});
await page.setViewportSize({width:1440,height:1000});
await settleLayout();
await assertShellTargets(page);
await page.screenshot({path:`evidence/${stage}-catalog-desktop.png`,fullPage:true});
await page.setViewportSize({width:390,height:844});
await page.goto(origin+'docs/',{waitUntil:'networkidle'});
await page.getByRole('button',{name:/search/i}).first().click();
await assertShellTargets(page,['.search-header input','.search-header button']);
await page.getByRole('dialog').getByRole('combobox',{name:'Search documentation',exact:true}).focus();
assert.equal(await page.evaluate(()=>{const input=document.querySelector('.search-header input');const header=document.querySelector('.search-header');return document.activeElement===input&&getComputedStyle(input).outlineStyle==='none'&&getComputedStyle(header).boxShadow!=='none';}),true,'Search input keeps a visible rounded-header focus treatment');
await page.getByRole('dialog').getByRole('combobox',{name:'Search documentation',exact:true}).fill('precision');
await page.getByRole('dialog').getByRole('option').first().waitFor();
await page.getByRole('dialog').getByRole('option').first().click();
await page.waitForURL(url=>url.pathname.includes('/docs/guides/'));
await page.goto(origin+'docs/components/login-block/',{waitUntil:'networkidle'});
const loginTrigger=page.locator('[data-component="LoginBlock"]').getByRole('button',{name:'Log in',exact:true});
const loginSheet=page.getByRole('dialog');
await loginTrigger.click();
await loginSheet.getByRole('button',{name:'More options'}).click();
await loginSheet.getByRole('button',{name:'Continue with Email'}).click();
await page.getByText('Selected Email',{exact:true}).waitFor();
await loginTrigger.click();
await loginSheet.getByRole('button',{name:/Continue with Email.*last used/i}).waitFor();
await page.keyboard.press('Escape');
await loginSheet.waitFor({state:'hidden'});
await page.getByRole('tab',{name:'React Native',exact:true}).click();
await loginTrigger.click();
await loginSheet.getByRole('button',{name:'Continue with Google',exact:true}).click();
await loginSheet.waitFor({state:'hidden'});
await page.goto(origin+'components/button/?preset=pro',{waitUntil:'networkidle'});
assert.equal(await page.getByRole('heading',{name:'Button',exact:true}).count(),1);
const states=page.getByRole('navigation',{name:'Example state'});
await states.getByRole('link',{name:'Busy'}).click();
assert.equal(new URL(page.url()).searchParams.get('state'),'busy');
assert.equal(await page.getByRole('button',{name:'Review order',exact:false}).isDisabled(),true);
await page.getByRole('tab',{name:'React code',exact:true}).click();
await page.waitForFunction(()=>document.querySelector('.example-frame code')?.textContent.includes('busy=true'));
assert.equal(await page.locator('.code-toolbar .hig-button').count(),1);
await assertShellTargets(page,['.code-toolbar .hig-button']);
assert.equal(new URL(page.url()).searchParams.get('preset'),'pro');
assert.ok((await page.locator('.example-frame code').innerText()).includes('density="compact"'));
await page.keyboard.press('ArrowRight');
await page.waitForFunction(()=>document.querySelector('.example-frame code')?.textContent.includes('@bloxwap/hig/native/button'));
await page.getByRole('tab',{name:'Preview',exact:true}).click();
await states.getByRole('link',{name:'Default'}).click();
await assertShellTargets(page);
assert.equal(await page.getByRole('link',{name:'View source',exact:true}).getAttribute('href'),'https://github.com/bloxwap/hig/blob/main/docs/components/actions-surfaces.md');
await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
assert.equal(await page.getByRole('tab',{name:'Preview',exact:true}).evaluate(el=>el.getBoundingClientRect().height>=80),true,'Preview keeps its scalable 200% target');
assert.equal(await page.locator('.example-links a').first().evaluate(el=>el.getBoundingClientRect().height>=64),true,'Example states keep their scalable 200% targets');
const enlargedLayout=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>({tag:e.tagName,className:e.className,text:e.textContent?.slice(0,60)}))}));
assert.equal(enlargedLayout.scrollWidth<=enlargedLayout.width,true,JSON.stringify(enlargedLayout));
await page.evaluate(()=>{document.documentElement.style.fontSize='';});
const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
const violations=axe.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)}));
assert.deepEqual(violations,[]);
assert.deepEqual(errors,[]);
await page.screenshot({path:`evidence/${stage}-component-mobile.png`,fullPage:true});
await page.setViewportSize({width:1440,height:1000});
await settleLayout();
await page.screenshot({path:`evidence/${stage}-component-desktop.png`,fullPage:true});
await page.setViewportSize({width:320,height:740});
for(const route of ['guides/migration/native','components/live-stream-feed-block']){
 await page.goto(origin+'docs/'+route+'/',{waitUntil:'networkidle'});
 const audit=await new AxeBuilder({page}).withRules(['label','color-contrast']).analyze();
 assert.deepEqual(audit.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),[],route);
}
await page.goto(origin+'docs/components/bar-pnl/',{waitUntil:'networkidle'});
const prices=await page.locator('.hig-bar-pnl-readouts dd').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
assert.equal(prices.length,3);
for(const [i,price] of prices.entries()){
 for(const other of prices.slice(i+1))assert.ok(price.right<=other.left||other.right<=price.left||price.bottom<=other.top||other.bottom<=price.top,'Prices must not overlap');
}
await page.goto(origin+'docs/components/from-picker-block/',{waitUntil:'networkidle'});
assert.ok(await page.locator('.hig-swap-wallet').evaluate(row=>row.scrollWidth<=row.clientWidth));
await page.getByRole('tab',{name:'Native code'}).click();
await page.waitForFunction(()=>document.querySelector('.example-frame code')?.textContent.includes('FromPickerBlock'));
assert.ok(await page.locator('.example-frame pre').evaluate(el=>el.scrollWidth<=el.clientWidth),'Long JSX samples wrap on phones');
await page.setViewportSize({width:1440,height:1000});
await page.goto(origin+'docs/guides/components/financial-data/',{waitUntil:'networkidle'});
assert.equal(await page.getByRole('heading',{level:1,name:'Financial data',exact:true}).count(),1);
const activeGuide=page.locator('#nd-sidebar a[data-active="true"]').filter({hasText:'Financial data'});
assert.equal(await activeGuide.innerText(),'Financial data');
assert.equal(await activeGuide.evaluate(link=>link.getBoundingClientRect().height<48),true,'Component guide labels fit on one line');
await page.screenshot({path:`evidence/${stage}-component-guide-desktop.png`,fullPage:true});
await page.setViewportSize({width:390,height:844});
// The chapter holds several tables; the first is the API table, which is wider than a phone.
const guideTable=page.getByRole('region',{name:'Scrollable table',exact:true}).first();
await guideTable.focus();
await page.keyboard.press('ArrowRight');
await page.waitForFunction(()=>document.querySelector('.docs-table-scroll')?.scrollLeft>0);
await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Guide tables scroll within the page at enlarged text sizes');
assert.deepEqual((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations.map(v=>v.id),[]);
await page.evaluate(()=>{document.documentElement.style.fontSize='';});
await page.setViewportSize({width:1440,height:1000});
await page.goto(origin+'docs/guides/installation/',{waitUntil:'networkidle'});
await assertShellTargets(page);
await page.screenshot({path:`evidence/${stage}-guide-desktop.png`,fullPage:true});
await page.goto(origin,{waitUntil:'networkidle'});await page.setViewportSize({width:390,height:844});
await page.screenshot({path:`evidence/${stage}-landing-mobile.png`,fullPage:true});
await page.setViewportSize({width:320,height:720});
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Landing fits a 320px viewport');
await page.setViewportSize({width:390,height:844});
await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
// Bring deferred previews into view before measuring their actual content.
for(const name of ['Install Command','Assets','Target']){
 const preview=page.getByRole('article',{name,exact:true});
 await preview.scrollIntoViewIfNeeded();
 await preview.locator('.home-preview .hig-stack').first().waitFor();
}
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Landing fits a 390px viewport at 200% text');
assert.ok(await page.locator('.home-preview .hig-account-balance').first().evaluate(el=>el.scrollWidth<=el.clientWidth),'The full sample balance fits at 200% text');
await assertShellTargets(page);
await page.evaluate(()=>{document.documentElement.style.fontSize='';});
const touchContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
const touchPage=await touchContext.newPage();touchPage.setDefaultTimeout(120000);touchPage.on('pageerror',e=>errors.push(e.message));
for(const route of ['','docs/catalog/','docs/components/button/']){
 await touchPage.goto(origin+route,{waitUntil:'networkidle'});await touchPage.evaluate(()=>document.fonts.ready);
 assert.equal(await touchPage.evaluate(()=>matchMedia('(pointer: coarse)').matches),true);
 await assertShellTargets(touchPage,shellTargetSelectors,48);
}
await touchPage.getByRole('button',{name:/search/i}).first().click();
await assertShellTargets(touchPage,['.search-header input','.search-header button'],48);
await touchContext.close();
assert.deepEqual(errors,[]);
writeFileSync(`evidence/${stage}-browser.json`,JSON.stringify({version:workspaceVersion,browser:await browser.version(),checks:['all generated production routes/base-safe assets','320px landing and 200% text without viewport overflow','source links target existing main branch','controls use the shipped Bloxwap font face',`production ${basePath}/ base`,'direct component deep link','mobile navigation/search','44px docs shell targets and 48px coarse-pointer targets','landing block gallery and navigation','busy/default states','keyboard-capable previews','no overflow or page errors','axe serious/critical check'],violations,physicalNative:'not observed; runnable Expo gallery only'},null,2)+'\n');
console.log('Docs browser: landing gallery, deep links, mobile/search, code, states, accessibility and screenshots passed');

}finally{await browser.close();}
