import { createSearchAPI } from 'fumadocs-core/search/server';
import { source } from '@/lib/source';
import catalog from '@/src/content.json';
import groups from '@/src/component-groups.json';

export const dynamic = 'force-static';

const families = new Map(catalog.catalog.map(entry => [entry.route, entry.family]));
const familyTitles = new Map(groups.map(group => [group.family, group.title]));
const aliases: Record<string, string> = {
  catalog: 'components widgets ui library',
  'guides/components/blocks': 'block patterns',
  'guides/components/financial-data': 'metrics numbers tables precision',
  'guides/components/chart': 'charts graphs',
  'guides/components/status': 'notifications alerts',
  'components/toast': 'notification snackbar',
  'components/dialog': 'modal',
  'components/assets-block': 'holdings portfolio balances',
};

export const { staticGET: GET } = createSearchAPI('simple', {
  language: 'english',
  sort: { enabled: false },
  indexes: () => source.getPages().map(page => {
    const route = page.slugs.join('/');
    const family = families.get(route);
    const title = page.data.title;
    const slugWords = (page.slugs.at(-1) ?? '').replaceAll('-', ' ');
    const overview = groups.find(group => route === `guides/components/${group.family}`);
    return {
      title,
      url: page.url,
      breadcrumbs: family ? [familyTitles.get(family) ?? family] : undefined,
      keywords: [slugWords, aliases[route], overview?.description, page.data.description].filter(Boolean).join(' '),
      content: '',
    };
  }),
});
