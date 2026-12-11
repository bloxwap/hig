const React = require('react');
const {act, create} = require('react-test-renderer');
const {HIGProvider} = require('../../packages/hig/native/src/provider');
const {LiveActivityBlock} = require('../../packages/hig/native/src/live-activity-block');
const blocks = require('../../packages/hig/native/src/blocks');
const {nativeSrgb} = require('../../packages/hig/tokens/src/index');

const h = React.createElement;
let root;

const flat = node => Object.assign({}, ...[].concat(node.props.style ?? []).flat(Infinity).filter(Boolean));
const host = (view, id) => view.findAll(node => node.props.testID === id && typeof node.type === 'string')[0];
const textOf = view => view.findAll(node => typeof node.type === 'string' && node.type === 'Text').map(node => node.children.join(''));

const positions = [
 {id: 'btc', symbol: 'BTC', side: 'long', leverage: 10, trend: 'up', progress: 1.12, mark: '₿'},
 {id: 'eth', symbol: 'ETH', side: 'short', leverage: 5, trend: 'down', progress: 0.32, mark: 'Ξ'},
 {id: 'sol', symbol: 'SOL', side: 'long', leverage: 20, trend: 'up', progress: 0.64, mark: '◎'},
 {id: 'hype', symbol: 'HYPE', side: 'long', leverage: 3, trend: 'up', progress: 0.42, mark: 'H'},
 {id: 'xrp', symbol: 'XRP', side: 'short', leverage: 25, trend: 'down', progress: 0.78, mark: 'X'},
];

afterEach(() => {if (root) act(() => root.unmount()); root = undefined;});

it('renders Lock Screen, Compact, and Minimal modes on native and follows marketColors', () => {
 act(() => {
  root = create(h(HIGProvider, null, h(LiveActivityBlock, {
   testID: 'la',
   mode: 'lock-screen',
   title: 'Positions',
   label: 'Positions: 3 winning, 2 losing',
   positions,
  })));
 });
 const view = root.root;
 const lock = host(view, 'la');
 expect(lock.props.accessibilityRole).toBe('summary');
 expect(lock.props.accessibilityLabel).toBe('Positions: 3 winning, 2 losing');
 expect(positions.map(p => host(view, `la-item-${p.id}`)).every(Boolean)).toBe(true);
 const texts = textOf(view);
 expect(texts).toContain('Positions');
 expect(texts).toContain('3');
 expect(texts).toContain('2');
 expect(texts).toContain('BTC');
 expect(texts).toContain('10×');
 expect(texts).toContain('25×');

 act(() => {
  root.update(h(HIGProvider, {marketColors: {up: '#00ccff', down: '#ff6600'}}, h(LiveActivityBlock, {
   testID: 'la',
   mode: 'compact',
   label: 'Compact positions',
   positions,
  })));
 });
 const compact = host(root.root, 'la');
 expect(compact.props.accessibilityRole).toBe('image');
 expect(compact.props.accessibilityLabel).toBe('Compact positions');
 expect(flat(host(root.root, 'la-dot-btc')).backgroundColor).toBe('#00ccff');
 expect(flat(host(root.root, 'la-dot-eth')).borderColor).toBeUndefined();
 expect(flat(host(root.root, 'la-dot-xrp')).borderColor).toBe(nativeSrgb.warning);

 act(() => {
  root.update(h(HIGProvider, null, h(LiveActivityBlock, {
   testID: 'la',
   mode: 'minimal',
   label: 'Minimal positions',
   positions,
  })));
 });
 const minimal = host(root.root, 'la');
 expect(minimal.props.accessibilityRole).toBe('image');
 expect(minimal.props.accessibilityLabel).toBe('Minimal positions');
 expect(blocks.LiveActivityBlock).toBe(LiveActivityBlock);
});

it.each(['lock-screen', 'expanded', 'compact', 'minimal'])('shows and announces only the visible exit in %s mode', mode => {
 const element = suggestedExit => h(HIGProvider, null, h(LiveActivityBlock, {
  label: 'Positions', testID: 'activity', positions, mode, suggestedExit,
 }));
 act(() => {root = create(element());});
 const summary = () => host(root.root, 'activity').props.accessibilityLabel;
 expect(summary()).toBe('Positions');
 const before = textOf(root.root);
 const rings = mode === 'lock-screen' || mode === 'expanded';
 for (const [exit, line] of [
  [{ruleLabel: 'Timer', parameter: '30 min', plannedExitTime: '14:30'}, 'Timer · 30 min · 14:30'],
  [{ruleLabel: 'Trail', parameter: '2%', trailLevel: '$98'}, 'Trail · 2% · $98'],
 ]) {
  act(() => root.update(element(exit)));
  expect(summary()).toBe(rings ? 'Positions. ' + line : 'Positions');
  expect(textOf(root.root)).toEqual(rings ? [...before, line] : before);
 }
 act(() => root.update(element()));
 expect(summary()).toBe('Positions');
 expect(textOf(root.root)).toEqual(before);
});
