import { createFromSource } from 'fumadocs-core/search/server';
import { source } from '@/lib/source';

export const dynamic = 'force-static';
export const { staticGET: GET } = createFromSource(source, {
  language: 'english',
  // The dialog ranks by relevance and never orders by a document field.
  sort: { enabled: false },
  buildIndex(page) {
    const raw = page.data.structuredData;
    const isComponentPage = page.url.startsWith('/docs/components/');
    // Merge consecutive text chunks under the same heading so each section is one index document
    // instead of one document per paragraph or table cell, and skip generated TS signatures on component pages.
    const merged: { heading: string | undefined; content: string }[] = [];
    for (const item of raw.contents) {
      if (isComponentPage && (item.heading === 'api-reference' || item.heading === 'react-native-api')) continue;
      const text = item.content.trim();
      if (!text) continue;
      const previous = merged[merged.length - 1];
      if (previous && previous.heading === item.heading) {
        previous.content += ' ' + text;
      } else {
        merged.push({ heading: item.heading, content: text });
      }
    }
    return {
      title: page.data.title ?? page.slugs.at(-1) ?? 'HIG',
      description: page.data.description,
      url: page.url,
      id: page.url,
      structuredData: {
        headings: raw.headings,
        contents: merged,
      },
    };
  },
});
