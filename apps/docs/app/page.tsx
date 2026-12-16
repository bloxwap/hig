import {SiteFooter} from '@/components/site-footer';
import {DocsLink} from '@/components/docs-link';
import {HomeHeader} from '@/components/home-header';
import {HomeBlockPreview} from '@/components/home-block-preview';
import {HomeInstallCommand} from '@/components/home-install-command';
import {basePath} from '@/lib/site';
import content from '../src/demo-content.json';

export const metadata = {alternates: {canonical: `${basePath}/`}};

// Balance the rendered preview heights across desktop widths while keeping the opening row stable.
const columns = [
  ['AccountBlock', 'TradeEntry', 'RewardBlock', 'ModalBlock', 'ScreenHeader', 'TargetBlock'],
  ['SwapBlock', 'ClaimRewardBlock', 'FeedbackBlock', 'MarketingHero', 'NotificationsBlock', 'SignalsBlock', 'TradeHistoryDetailBlock'],
  ['QRCode', 'AdvancedBlock', 'InstallCommand', 'FromPickerBlock', 'SoundHapticsBlock', 'PositionBlock'],
  ['ProfileBlock', 'LoginBlock', 'LanguageBlock', 'TokenActionBlock', 'ConfirmBlock', 'TradeHistoryListBlock'],
  ['PositionsBlock', 'ManagePositionBlock', 'DepositBlock', 'AssetsBlock', 'ToPickerBlock', 'PresetPickerBlock', 'MarketRow'],
];
const catalog = new Map(content.catalog.map(entry => [entry.name, entry.route]));
const featured = new Set(columns.flat());
const additional = content.catalog.filter(entry => entry.family === 'blocks' && !featured.has(entry.name));

export default function Page() {
  const gallery = columns.map((names, index) => [...names, ...additional.filter((_, i) => i % columns.length === index).map(entry => entry.name)]);
  return <div id="nd-home-layout"><HomeHeader/>
    <main id="main-content" tabIndex={-1}>
      <section className="home-intro">
        <h1>Bloxwap <span>HIG</span></h1>
        <p>Human Interface Guidelines for trading apps and wallets. Try the React and React Native components below.</p>
        <div className="home-intro-actions">
          <a className="hig-button" href={`${basePath}/docs/guides/installation/`}>Get started</a>
          <a id="explore-components" className="hig-button" data-intent="secondary" href={`${basePath}/docs/catalog/`}>View components</a>
        </div>
        <HomeInstallCommand/>
      </section>
      <section id="blocks" aria-labelledby="gallery-heading">
        <div className="gallery-heading">
          <h2 id="gallery-heading">Live examples</h2>
          <p>Try the controls with sample data. Open an example for its code and guidelines.</p>
        </div>
        <div className="home-gallery">
        {gallery.map((names, column) => <div className="home-gallery-column" key={column}>
          {names.map((name, index) => {
            const route = catalog.get(name);
            if (!route) return null;
            const title = name === 'QRCode' ? 'QR code' : name.replace(/Block$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
            return <article className="home-block-card" key={name} aria-label={title}>
              <DocsLink className="home-example-link" href={`/docs/${route}`}>{name}<span aria-hidden="true">→</span></DocsLink>
              <HomeBlockPreview name={name} eager={index === 0}/>
            </article>;
          })}
        </div>)}
        </div>
      </section>
    </main>
    <SiteFooter/>
  </div>;
}
