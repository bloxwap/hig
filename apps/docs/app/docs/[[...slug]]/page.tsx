import {DocsBody,DocsDescription,DocsPage,DocsTitle,EditOnGitHub} from 'fumadocs-ui/layouts/docs/page';
import {TOCProvider} from 'fumadocs-ui/layouts/docs/page/slots/toc';
import {CompactContents,DesktopContents} from '@/components/table-of-contents';
import {SiteFooter} from '@/components/site-footer';
import {notFound} from 'next/navigation';
import {source} from '@/lib/source';
import {GuideContainment} from '@/components/guide-containment';
import {getMDXComponents} from '@/mdx-components';
import {basePath,siteDescription} from '@/lib/site';
import {Demo} from '@/components/demo';
import demoContent from '@/src/demo-content.json';
import data from '@/src/content.json';
import {newRoutes} from '@/lib/fresh';
const tocSlots={toc:{provider:TOCProvider,main:DesktopContents,popover:CompactContents}};
export const dynamicParams=false;
export function generateStaticParams(){return source.generateParams();}
export async function generateMetadata({params}:{params:Promise<{slug?:string[]}>}){
 const page=source.getPage((await params).slug);
 const canonical=`${basePath}${page?.url??'/docs'}/`;
 const description=page?.data.description??siteDescription;
 return {
  title:page?.data.title,
  description,
  alternates:{canonical},
  openGraph:{
   type:'website',
   locale:'en_US',
   siteName:'Bloxwap HIG',
   url:canonical,
   title:page?.data.title?`${page.data.title} · Bloxwap HIG`:undefined,
   description,
   images:[{url:`${basePath}/og.png`,width:1200,height:630,alt:'Bloxwap HIG'}],
  },
 };
}
export default async function Page({params}:{params:Promise<{slug?:string[]}>}){
 const slug=(await params).slug;
 const page=source.getPage(slug);
 if(!page)notFound();
 const Content=page.data.body;
 const route=slug?.join('/')??'';
 const original=data.pages.find(p=>p.route===route);
 const sourcePath=original?.source??(route==='catalog'?'apps/docs/src/component-groups.json':'scripts/generate-docs.mjs');
 return <DocsPage slots={tocSlots} toc={page.data.toc} full={page.data.full} footer={{className:'page-nav',children:<SiteFooter/>}}>
  <DocsTitle id="main-content" tabIndex={-1}>{page.data.title}{newRoutes.has(page.url)&&<span className='docs-new'>New</span>}</DocsTitle>
  <DocsDescription>{page.data.description}</DocsDescription>
  {(route.startsWith('components/')||route==='flow/token-action-flow')&&<Demo key={route} route={route} catalogEntry={demoContent.catalog.find(entry=>entry.route===route)} title={page.data.title}/>}
  <DocsBody className={route.startsWith('guides/')?'hig-guide-prose':undefined}><Content components={getMDXComponents()}/>{route.startsWith('guides/')&&<GuideContainment key={route}/>}</DocsBody>
  <div className='docs-page-links'><a href={`https://github.com/bloxwap/hig/blob/main/${sourcePath}`}>View source</a><EditOnGitHub className="edit-on-github" href={`https://github.com/bloxwap/hig/edit/main/${sourcePath}`}/></div>
 </DocsPage>;
}
