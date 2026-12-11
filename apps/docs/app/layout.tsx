import type {ReactNode} from 'react';
import type {Metadata,Viewport} from 'next';
import {preload} from 'react-dom';
import {Provider} from '@/components/provider';
import {siteDescription} from '@/lib/site';
import {basePath,origin} from '../site-config.mjs';
import './global.css';
const sansFontHref=new URL('../fonts/docs-sans-common.woff2',import.meta.url).pathname;
// Let sheets use the device safe-area insets and keep browser chrome aligned with the dark canvas.
export const viewport:Viewport={width:'device-width',initialScale:1,viewportFit:'cover',themeColor:'#0a0a0a',colorScheme:'dark'};
export const metadata:Metadata={
 metadataBase:new URL(origin),
 title:{default:'Bloxwap HIG — Human Interface Guidelines',template:'%s · Bloxwap HIG'},
 description:siteDescription,
 icons:{icon:[{url:`${basePath}/favicon.svg`,type:'image/svg+xml'}]},
 openGraph:{type:'website',locale:'en_US',siteName:'Bloxwap HIG',url:`${basePath}/`,images:[{url:`${basePath}/og.png`,width:1200,height:630,alt:'Bloxwap HIG'}]},
 twitter:{card:'summary_large_image',site:'@bloxwap',images:[`${basePath}/og.png`]},
};
// The server-rendered search button is actionable before the React provider mounts.
const earlySearch=`(()=>{
  let pending=false;
  function click(event){if(event.target instanceof Element&&event.target.closest('button[data-search]'))pending=true;}
  document.addEventListener('click',click,true);
  window.higTakeInitialSearch=()=>{
    document.removeEventListener('click',click,true);
    delete window.higTakeInitialSearch;
    return pending;
  };
})();`;
export default function Layout({children}:{children:ReactNode}){preload(sansFontHref,{as:'font',type:'font/woff2',crossOrigin:'anonymous'});return <html lang='en' className="dark" dir="ltr" style={{colorScheme:'dark'}} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:earlySearch}}/></head><body className="flex min-h-screen flex-col antialiased"><a className="skip-link" href="#main-content">Skip to content</a><Provider>{children}</Provider></body></html>;}
