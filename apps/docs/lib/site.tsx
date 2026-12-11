import higPackage from '../../../packages/hig/package.json';
import type {BaseLayoutProps} from 'fumadocs-ui/layouts/shared';
import {basePath,origin} from '../site-config.mjs';
export {basePath,origin};
export const asset=(path:string)=>`${basePath}${path}`;
export const siteDescription='Human interface guidelines, components, and feedback for web and native.';
export const navigationLinks=[{text:'Docs',url:'/docs/',active:'nested-url' as const},{text:'Components',url:'/docs/catalog/'},{text:'Blocks',url:'/#blocks'},{text:'Bloxwap',url:`${origin}/`}];
export const githubUrl='https://github.com/bloxwap/hig';
export function SiteBrand(){return <span className='brand'><img src={asset('/favicon.svg')} alt='' width={28} height={28}/><span className='brand-name'>Bloxwap / HIG<small>{higPackage.version}</small></span></span>;}
export function layoutOptions():BaseLayoutProps{return {nav:{title:<SiteBrand/>,url:'/'},githubUrl,themeSwitch:{enabled:false},links:navigationLinks};}
