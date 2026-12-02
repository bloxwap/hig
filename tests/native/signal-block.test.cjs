const React = require('react');
const {act, create} = require('react-test-renderer');
const {ArrowUp} = require('@bloxwap/icons/native/arrow-up');
const {ArrowDown} = require('@bloxwap/icons/native/arrow-down');
const {X} = require('@bloxwap/icons/native/x');
const {HIGProvider} = require('../../packages/hig/native/src/provider');
const {SignalBlock} = require('../../packages/hig/native/src/signal-block');
const blocks = require('../../packages/hig/native/src/blocks');
const {nativeSrgb} = require('../../packages/hig/tokens/src/index');
const h = React.createElement;
let root;

const flat = node => Object.assign({}, ...[].concat(node.props.style ?? []).flat(Infinity).filter(Boolean));
const host = (view, id) => view.findAll(node => node.props.testID === id && typeof node.type === 'string')[0];

afterEach(() => {if (root) act(() => root.unmount()); root = undefined;});

it('decodes two state bits and draws independent live arcs and all four centre states', () => {
  const props = {state: 0b01, signals: [true, false, true], label: 'Long, signals 1 and 3 active', size: 120, testID: 'signal'};
  act(() => {root = create(h(HIGProvider, {reducedMotion: false}, h(SignalBlock, props)));});
  const view = root.root;
  const frame = host(view, 'signal');
  expect(frame.props.accessibilityRole).toBe('image');
  expect(frame.props.accessibilityLabel).toBe(props.label);
  expect(flat(frame)).toMatchObject({width: 120, height: 120});
  expect([1, 2, 3].map(index => flat(host(view, `signal-arc-${index}`)).opacity)).toEqual([1, 0, 1]);
  expect(flat(host(view, 'signal-arc-1')).transitionProperty).toBe('opacity');
  expect(view.findByType(ArrowUp).props.color).toBe(nativeSrgb.positive);

  act(() => root.update(h(HIGProvider, {}, h(SignalBlock, {...props, signals: [true, false, false]}))));
  expect(view.findByType(X).props.color).toBe(nativeSrgb.warning);
  expect(host(view, 'signal').props.accessibilityLabel).toBe('Exit the open position');

  act(() => root.update(h(HIGProvider, {reducedMotion: false}, h(SignalBlock, {...props, state: 0b10, signals: [false, true, false]}))));
  expect([1, 2, 3].map(index => flat(host(view, `signal-arc-${index}`)).opacity)).toEqual([0, 1, 0]);
  expect(view.findByType(ArrowDown).props.color).toBe(nativeSrgb.negative);

  act(() => root.update(h(HIGProvider, {reducedMotion: true}, h(SignalBlock, {...props, state: 0b11, signals: [false, false, false], label: 'Exit open position'}))));
  expect(view.findByType(X).props.color).toBe(nativeSrgb.warning);
  expect([1, 2, 3].every(index => flat(host(view, `signal-arc-${index}`)).transitionProperty === undefined)).toBe(true);

  act(() => root.update(h(HIGProvider, {reducedMotion: true}, h(SignalBlock, {...props, state: 0b00, signals: [false, false, false], size: undefined}))));
  expect(flat(host(view, 'signal'))).toMatchObject({width: 48, height: 48});
  expect(host(view, 'signal-symbol')).toBeUndefined();
  expect(view.findAllByType(X)).toHaveLength(0);
  expect(blocks.SignalBlock).toBe(SignalBlock);
});
