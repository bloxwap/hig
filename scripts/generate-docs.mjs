import {markdownFiles,guideRoute,headings,rewriteLinks} from './docs-content.mjs';
import {workspaceVersion} from './workspace-version.mjs';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import ts from 'typescript';
import {posix} from 'node:path';
import {exampleCode,examples} from './example-code.mjs';
import {basePath,origin} from '../apps/docs/site-config.mjs';
execFileSync(process.execPath,['scripts/generate-glossary.mjs'],{stdio:'inherit'});
mkdirSync('apps/docs/public',{recursive:true});
writeFileSync('apps/docs/public/localization.json',readFileSync('docs/foundations/localization.json'));
const version=workspaceVersion;const pages=[];
const groups=JSON.parse(readFileSync('apps/docs/src/component-groups.json','utf8'));
for(const entry of examples)if(!groups.some(group=>group.family===entry.family))throw new Error(`Missing docs component group: ${entry.family}`);
const sourcefiles=markdownFiles();
const anchors={};
const guideHeadings=new Map();
for(const file of sourcefiles){
 const source=readFileSync(file,'utf8');const markdown=rewriteLinks(source,file,`${origin}${basePath}`);const title=source.match(/^# (.+)/)?.[1]??file;
 const route=guideRoute(file).slice(6,-1);const allHeadings=headings(source);guideHeadings.set(file,allHeadings);anchors[guideRoute(file)]=allHeadings.map(h=>h.id);
 pages.push({route,title,source:file,markdown,toc:allHeadings.filter(h=>h.depth===2).map(({label,id})=>({label,id})),section:file.split('/')[1]});
}
writeFileSync('planning/anchors.json',JSON.stringify(anchors,null,2)+'\n');
// A declaration belongs to its own file when that file is a public entry, otherwise to the public entry that re-exports it.
function declarations(path){const parsed=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true);const found=[];for(const statement of parsed.statements){if(ts.isExportDeclaration(statement)&&statement.moduleSpecifier&&statement.exportClause&&ts.isNamedExports(statement.exportClause)){/* Package re-exports (e.g. HIGMessages from @bloxwap/hig/contracts/messages) are documented by that package. */if(!statement.moduleSpecifier.text.startsWith('.'))continue;const target=declarations(posix.join(posix.dirname(path),statement.moduleSpecifier.text.replace(/\.js$/,'.d.ts')));for(const element of statement.exportClause.elements){const source=(element.propertyName??element.name).getText(parsed);found.push(...target.filter(d=>d.name===source).map(d=>({...d,name:element.name.getText(parsed)})));}continue;}if(!statement.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword))continue;const names=ts.isVariableStatement(statement)?statement.declarationList.declarations.map(d=>d.name.getText(parsed)):statement.name?[statement.name.getText(parsed)]:[];for(const name of names)found.push({name,signature:statement.getText(parsed),origin:path});}return found;}
// #96: the chart adapter is its own package; its exports are listed under api.chart with the package name as the entry.
const api={};for(const platform of ['react','native','chart']){api[platform]={};const prefix=`./${platform}/dist/`,exported=Object.values(JSON.parse(readFileSync('packages/hig/package.json','utf8')).exports).map(t=>t?.types).filter(t=>t?.startsWith(prefix)).map(t=>t.slice(prefix.length));const top=readdirSync(`packages/hig/${platform}/dist`).filter(f=>f.endsWith('.d.ts')),files=[...new Set([...top.filter(f=>exported.includes(f)),...exported,...top])];for(const file of files)for(const {name,signature,origin} of declarations(`packages/hig/${platform}/dist/${file}`)){const own=origin.slice(`packages/hig/${platform}/dist/`.length);api[platform][name]??={entry:platform==='chart'?'@bloxwap/hig/chart':(exported.includes(own)?own:file).slice(0,-5),signature};}}
const familySource={brand:'docs/foundations/platform.md',provider:'docs/foundations/platform.md'};
const catalog=examples.map(e=>{const source=familySource[e.family]??`docs/components/${e.family}.md`;const webCode=Object.fromEntries(e.states.map(s=>[s,exampleCode(e.name,'react','comfortable',s)]));const nativeCode=Object.fromEntries(e.states.map(s=>[s,exampleCode(e.name,'native','comfortable',s)]));const route=`components/${e.slug}`;pages.push({route,title:e.name,source,toc:[],section:'components',component:e.name});return {...e,route,source,code:{react:webCode,native:nativeCode},api:{react:api.react[e.name]??api.chart[e.name]??null,native:api.native[e.name]??null}};});
const codes=Object.fromEntries(catalog.map(e=>[e.name,e.code]));writeFileSync('apps/docs/src/code.json',JSON.stringify(codes,null,2)+'\n');rmSync('apps/docs/public/code.json',{force:true});for(const e of catalog){delete e.code;delete e.web;delete e.native;delete e.variants;}
const data={version,status:'pre-1.0 release · acceptance exceptions documented',pages:pages.map(({markdown,...page})=>page),catalog};mkdirSync('apps/docs/src',{recursive:true});mkdirSync('apps/docs/public/markdown',{recursive:true});writeFileSync('apps/docs/src/content.json',JSON.stringify(data,null,2)+'\n');writeFileSync('planning/api-manifest.json',JSON.stringify({version,api},null,2)+'\n');
// Interactive previews need routing labels and choices. Full chapters and API signatures
// already render on the server; shipping them again to every preview wastes the docs budget.
// Component names already supply their page titles in the client catalog.
const catalogTitles=new Map(catalog.map(entry=>[entry.route,entry.name]));
writeFileSync('apps/docs/src/demo-content.json',JSON.stringify({pages:pages.filter(page=>catalogTitles.get(page.route)!==page.title).map(({route,title})=>({route,title})),catalog:catalog.map(({name,route,family,nativeSupport,states})=>({name,route,family,nativeSupport,states}))},null,2)+'\n');
for(const p of pages.filter(p=>!p.component)){const target=`apps/docs/public/markdown/${p.source.slice(5)}`;mkdirSync(target.slice(0,target.lastIndexOf('/')),{recursive:true});writeFileSync(target,p.markdown);}
writeFileSync('apps/docs/public/llms.txt',`# Bloxwap HIG ${version}\n\n${pages.filter(p=>!p.component).map(p=>`## ${p.title}\nSource: ${p.source}\n\n${p.markdown}`).join('\n\n')}`);
writeFileSync('apps/docs/public/catalog.json',JSON.stringify({version,components:catalog.map(({name,route,entry,nativeSupport,states})=>({name,route,entry,nativeSupport,states}))},null,2)+'\n');
console.log(`Docs: ${pages.length} routes; ${catalog.length} components; ${sourcefiles.length} Markdown chapters`);
// Generated Fumadocs collection. docs/ remains the only authored guide source.
const contentRoot='apps/docs/content/docs';
rmSync(contentRoot,{recursive:true,force:true});
const write=(path,text)=>{mkdirSync(path.slice(0,path.lastIndexOf('/')),{recursive:true});writeFileSync(path,text);};
const alternatives={
 Popover:'Keep the explanation visible with `HelpText` or open a dialog for longer content.',
 Tooltip:'Place `HelpText` beside the control so the explanation is available on touch.',
 Breadcrumb:'Use `BackButton` with the host navigation stack.',
 Table:'Render a `List` of labeled rows that can reflow on a narrow screen.',
 OutcomeChart:'Provide a `List` with the name and current probability of each outcome.',
 ModalBlock:'Compose a native `Dialog` with a visible close action.',
 FeedbackBlock:'Compose the question and answer choices with `Stack`, `Text` and `Button`.',
};
function reference(entry,platform){
 const declaration=entry.api[platform];
 if(!declaration){
  if(platform==='react')return 'This is a composition of HIG components. Open React code above for the complete example.';
  if(!alternatives[entry.name])throw new Error(`Missing native alternative for ${entry.name}`);
  return alternatives[entry.name];
 }
 const {entry:path,signature}=declaration;
 const from=path.startsWith('@')?path:`@bloxwap/hig/${platform}/${path}`;
 return `\`\`\`ts\nimport {${entry.name}} from '${from}';\n\`\`\`\n\n**Type declaration**\n\n\`\`\`ts\n${signature}\n\`\`\``;
}
function componentMarkdown(entry){
 const headings=guideHeadings.get(entry.source);
 const section=headings.find(h=>h.label.split(/, | and /).includes(entry.name));
 const guide=guideRoute(entry.source)+(section?'#'+section.id:'');
 const sentence=text=>text.trim().replace(/[.;]+$/,'')+'.';
 const guidance=[];
 if(!entry.a11y.startsWith('Visible label, semantic role/state,'))guidance.push(sentence(entry.a11y));
 if(!entry.feedback.startsWith('accepted intent only;'))guidance.push(sentence(entry.feedback[0].toUpperCase()+entry.feedback.slice(1)));
 guidance.push(`[Read the usage guide](${guide}) · [Accessibility and localization](/docs/guides/foundations/platform/#accessibility-and-localization-10)`);
 return `## API reference

### React API

${reference(entry,'react')}

### React Native ${entry.nativeSupport==='renderer'?'API':'alternative'}

${reference(entry,'native')}

## Usage & accessibility

${guidance.join('\n\n')}`;
}
for(const page of pages){
 const entry=catalog.find(e=>e.route===page.route);
 const markdown=entry?componentMarkdown(entry):rewriteLinks(readFileSync(page.source,'utf8'),page.source).replace(/^# .+\n/,'');
 const description=entry?`description: ${JSON.stringify(entry.description)}\n`:'';
 // .md uses CommonMark rather than interpreting guide prose as JSX.
 write(`${contentRoot}/${page.route}.md`,`---\ntitle: ${JSON.stringify(page.title.replace(/ · HIG.*$/,''))}\n${description}---\n\n${markdown}\n`);
}
write(`${contentRoot}/index.mdx`,`---
title: Human interface guidelines
description: Design and build trading and wallet interfaces with Bloxwap HIG for React and React Native.
---

## Get started

<Cards>
  <Card title="Install HIG" href="/docs/guides/installation" description="Set up the package, platform dependencies, fonts and styles." />
  <Card title="Component catalog" href="/docs/catalog" description="Try live examples, compare states and copy platform code." />
  <Card title="Design principles" href="/docs/guides/foundations/principles" description="Choose the primary action and explain amounts, errors and progress." />
  <Card title="Platform rules" href="/docs/guides/foundations/platform" description="Apply color, typography, spacing, motion and accessibility rules." />
</Cards>

## Build a flow

Follow the [token action flow](/docs/flow/token-action-flow) from an account balance to a transfer. The examples use sample data and never submit a transaction.

- [Financial data](/docs/guides/components/financial-data) covers currency, precision and missing values.
- The [blocks guide](/docs/guides/components/blocks) shows how controls fit together in screens and sheets.
- Compare web and native behavior in the [platform support matrix](/docs/guides/architecture/platform-matrix).
`);
write(`${contentRoot}/catalog.mdx`,`---\ntitle: Component catalog\ndescription: Reusable building blocks for clear interfaces on web and native.\n---\n\n${groups.map(group=>`## ${group.title}\n\n${group.description}\n\n<ComponentGroup family="${group.family}" />`).join('\n\n')}\n`);
write(`${contentRoot}/meta.json`,JSON.stringify({title:`HIG ${version}`,pages:['index','catalog','guides','components','flow']},null,2));
write(`${contentRoot}/flow/meta.json`,JSON.stringify({title:'Flow'},null,2));
write(`${contentRoot}/guides/meta.json`,JSON.stringify({title:'Guidelines',pages:['installation','foundations','components','feedback','architecture','governance','migration','website','ci-runners']},null,2));
write(`${contentRoot}/components/meta.json`,JSON.stringify({title:'Component reference'},null,2));
write(`${contentRoot}/guides/components/meta.json`,JSON.stringify({title:'Component guidelines',pages:groups.filter(group=>sourcefiles.includes(`docs/components/${group.family}.md`)).map(group=>group.family)},null,2));
