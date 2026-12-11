import {rewriteLinks} from '../scripts/docs-content.mjs';
import {basePath,origin} from '../apps/docs/site-config.mjs';
import {it,expect} from 'vitest';
import {readFileSync,existsSync} from 'node:fs';
import data from '../apps/docs/src/content.json';
import examples from '../planning/examples.json';
const testDocsDist=process.env.HIG_TEST_DOCS_DIST==='1';
it('every catalog component has both platform code and a real versioned chapter',()=>{expect(data.catalog).toHaveLength(examples.examples.length);for(const entry of data.catalog){expect(existsSync(entry.source)).toBe(true);expect(examples.examples.find(e=>e.name===entry.name)?.native).toContain('C.');expect(data.pages.some(p=>p.route===entry.route)).toBe(true);}});
it('pairs each component with a distinct usage summary and an accurate native support label',()=>{
 const descriptions=new Set<string>();
 for(const entry of data.catalog){
  const authored=examples.examples.find(example=>example.name===entry.name);
  expect(entry.description).toBe(authored?.description);
  expect(entry.description.trim()).toMatch(/\.$/);
  descriptions.add(entry.description);
  expect(entry.nativeSupport).toBe(entry.api.native?'renderer':'alternative');
 }
 expect(descriptions.size).toBe(data.catalog.length);
});
it.skipIf(!testDocsDist)('provides both code samples for every selectable example state',()=>{
 for(const entry of data.catalog){
  const samples=JSON.parse(readFileSync(`apps/docs/dist/examples/${entry.name}.json`,'utf8'));
  for(const platform of ['react','native']){
   expect(Object.keys(samples[platform])).toEqual(entry.states);
   for(const state of entry.states)expect(samples[platform][state]).toContain('export default function Example()');
  }
 }
});
it('Trend V3 places all four states on circular backgrounds',()=>{
 const modal=examples.examples.find(entry=>entry.name==='ModalBlock');
 expect(modal?.states).toContain('trend-v3');
 const variant=modal?.variants?.['trend-v3'];
 for(const platform of ['web','native'] as const){
  const source=variant?.[platform];
  expect(source).toContain('<C.ArrowUp');
  expect(source).toContain('<C.ArrowDown');
  expect(source).toContain('<C.X');
  expect(source).toContain('No position → Nothing to exit');
  expect(source).not.toContain('SignalBlock');
 }
 expect(variant?.web?.match(/hig-modal-icon/g)).toHaveLength(4);
 expect(variant?.native?.match(/borderRadius:20/g)).toHaveLength(4);
});
it.skipIf(!testDocsDist)('every generated static route is reachable with base-safe assets and metadata',()=>{for(const page of data.pages){const html=readFileSync(`apps/docs/dist/${page.route}/index.html`,'utf8');expect(html).toContain(`${basePath}/docs/`);expect(html).toContain(page.route+'/');}expect(existsSync('apps/docs/dist/catalog/index.html')).toBe(true);expect(readFileSync('apps/docs/dist/sitemap.xml','utf8')).toContain(`${origin}${basePath}/docs/components/button/`);});
it('LLM/Markdown exports derive from the actual normative source',()=>{const text=rewriteLinks(readFileSync('docs/foundations/principles.md','utf8'),'docs/foundations/principles.md',`${origin}${basePath}`);expect(readFileSync('apps/docs/public/markdown/foundations/principles.md','utf8')).toBe(text);expect(readFileSync('apps/docs/public/llms.txt','utf8')).toContain(text);});
it.skipIf(!testDocsDist)('Fumadocs exports every canonical guide and API page with static search',()=>{for(const page of data.pages){const html=readFileSync(`apps/docs/dist/docs/${page.route}/index.html`,'utf8');expect(html).toContain(`${basePath}/_next/`);expect(html).toContain('nd-docs-layout');expect(html).toContain(`${origin}${basePath}/docs/${page.route}/`);expect(html).toContain(page.title.replace(/ · HIG.*$/,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'));}expect(existsSync('apps/docs/dist/search.json')).toBe(true);expect(readFileSync('apps/docs/dist/docs/components/button/index.html','utf8')).toContain('API reference');});
