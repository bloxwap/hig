import type {Metadata} from 'next';
import {HomeHeader} from '@/components/home-header';
import {SiteFooter} from '@/components/site-footer';
import {DocsLink} from '@/components/docs-link';
import {asset} from '@/lib/site';

export const metadata: Metadata = {
  title: 'Page not found',
  robots: {index: false},
  alternates: {canonical: null},
  openGraph: null,
  twitter: null,
};

export default function NotFound() {
  return <div id="nd-home-layout" className="flex min-h-screen flex-col">
    <HomeHeader/>
    <main id="main-content" className="not-found" tabIndex={-1}>
      <p className="eyebrow">404 / Not found</p>
      <h1>Page not found</h1>
      <p>The page you requested does not exist or may have moved. Head back to the documentation or browse the component catalog.</p>
      <DocsLink className="hig-button" data-intent="primary" href="/docs/">Open documentation</DocsLink>
      <nav className="not-found-links" aria-label="Site links">
        <DocsLink href="/">Home</DocsLink>
        <DocsLink href="/docs/">Documentation</DocsLink>
        <DocsLink href="/docs/catalog/">Components</DocsLink>
        <a href={asset('/llms.txt')}>llms.txt</a>
        <a href={asset('/sitemap.xml')}>Sitemap</a>
      </nav>
    </main>
    <SiteFooter/>
  </div>;
}
