// @vitest-environment jsdom
import React from 'react';
import {cleanup, render, screen} from '@testing-library/react';
import {afterEach, expect, it} from 'vitest';
import {HIGProvider} from '../packages/hig/react/src/provider';
import {LiveActivityBlock, type LiveActivityItem} from '../packages/hig/react/src/blocks/live-activity-block';
import * as blocks from '../packages/hig/react/src/blocks';

afterEach(cleanup);

const positions: readonly LiveActivityItem[] = [
 {id: 'btc', symbol: 'BTC', side: 'long', leverage: 10, trend: 'up', progress: 1.12, mark: '₿'},
 {id: 'eth', symbol: 'ETH', side: 'short', leverage: 5, trend: 'down', progress: 0.32, mark: 'Ξ'},
 {id: 'sol', symbol: 'SOL', side: 'long', leverage: 20, trend: 'up', progress: 0.64, mark: '◎'},
 {id: 'hype', symbol: 'HYPE', side: 'long', leverage: 3, trend: 'up', progress: 0.42, mark: 'H'},
 {id: 'xrp', symbol: 'XRP', side: 'short', leverage: 25, trend: 'down', progress: 0.78, mark: 'X'},
];

it('renders Lock Screen mode with title, summary counts, directional rings, warnings, and leverages', () => {
 render(
  <HIGProvider>
   <LiveActivityBlock title='Positions' label='Positions: 3 winning, 2 losing' positions={positions}/>
  </HIGProvider>,
 );
 const root = screen.getByRole('region', {name: 'Positions: 3 winning, 2 losing'});
 expect(root.dataset.mode).toBe('lock-screen');
 expect(root.querySelector('.hig-la-title')?.textContent).toBe('Positions');
 expect([...root.querySelectorAll('.hig-la-count')].map(n => [n.getAttribute('data-trend'), n.textContent])).toEqual([
  ['up', '3'],
  ['down', '2'],
 ]);
 const items = [...root.querySelectorAll('.hig-la-item')];
 expect(items).toHaveLength(5);
 expect(items.map(n => n.querySelector('.hig-la-sym')?.textContent)).toEqual(['BTC', 'ETH', 'SOL', 'HYPE', 'XRP']);
 expect(items.map(n => n.querySelector('.hig-la-lev')?.textContent)).toEqual(['10×', '5×', '20×', '3×', '25×']);
 expect(items.map(n => n.getAttribute('data-trend'))).toEqual(['up', 'down', 'up', 'up', 'down']);
 expect(items.map(n => n.getAttribute('data-side'))).toEqual(['long', 'short', 'long', 'long', 'short']);
 expect(items.map(n => n.hasAttribute('data-warning'))).toEqual([false, false, false, false, true]);
 expect(items[0].querySelector('.hig-la-tip')).not.toBeNull();
 expect(items[1].querySelector('.hig-la-tip')).toBeNull();
 expect(blocks.LiveActivityBlock).toBe(LiveActivityBlock);
});

it('renders Dynamic Island Compact mode with brand mark, trend dots, and warning halos', () => {
 render(
  <HIGProvider>
   <LiveActivityBlock mode='compact' label='Positions: 3 winning, 2 losing, 2 warnings' positions={positions}/>
  </HIGProvider>,
 );
 const root = screen.getByRole('img', {name: 'Positions: 3 winning, 2 losing, 2 warnings'});
 expect(root.dataset.mode).toBe('compact');
 expect(root.querySelector('.hig-la-brand')).not.toBeNull();
 const dots = [...root.querySelectorAll('.hig-la-dot')];
 expect(dots).toHaveLength(5);
 expect(dots.map(d => d.getAttribute('data-trend'))).toEqual(['up', 'down', 'up', 'up', 'down']);
 expect(dots.map(d => d.hasAttribute('data-warning'))).toEqual([false, false, false, false, true]);
});

it('renders Dynamic Island Minimal mode with segmented trend arcs and empty track fallback', () => {
 const view = render(
  <HIGProvider>
   <LiveActivityBlock mode='minimal' label='Positions: 3 winning, 2 losing' positions={positions}/>
  </HIGProvider>,
 );
 const root = screen.getByRole('img', {name: 'Positions: 3 winning, 2 losing'});
 expect(root.dataset.mode).toBe('minimal');
 const segs = [...root.querySelectorAll('.hig-la-seg')];
 expect(segs).toHaveLength(5);
 expect(segs.map(s => s.getAttribute('data-trend'))).toEqual(['up', 'down', 'up', 'up', 'down']);

 view.rerender(
  <HIGProvider>
   <LiveActivityBlock mode='minimal' label='No open positions' positions={[]}/>
  </HIGProvider>,
 );
 const empty = screen.getByRole('img', {name: 'No open positions'});
 expect(empty.querySelectorAll('.hig-la-seg')).toHaveLength(0);
 expect(empty.querySelector('circle')).not.toBeNull();
});

it('caps visible rings to maxPositions while counting summary across all positions unless overridden', () => {
 const six: LiveActivityItem[] = [...positions, {id: 'doge', symbol: 'DOGE', side: 'long', leverage: 4, trend: 'up', progress: 0.5}];
 const view = render(
  <HIGProvider>
   <LiveActivityBlock title='Positions' label='Six positions' positions={six} maxPositions={5}/>
  </HIGProvider>,
 );
 expect(document.querySelectorAll('.hig-la-item')).toHaveLength(5);
 expect([...document.querySelectorAll('.hig-la-count')].map(n => n.textContent)).toEqual(['4', '2']);

 view.rerender(
  <HIGProvider>
   <LiveActivityBlock title='Positions' label='Custom summary' positions={six} summary={{up: 9, down: 1}}/>
  </HIGProvider>,
 );
 expect([...document.querySelectorAll('.hig-la-count')].map(n => n.textContent)).toEqual(['9', '1']);
});

it.each(['lock-screen', 'expanded', 'compact', 'minimal'] as const)('handles the optional exit in %s mode', mode => {
 const props = {mode, positions, label: 'Positions'};
 const view = render(<LiveActivityBlock {...props}/>);
 const rings = mode === 'lock-screen' || mode === 'expanded';
 const surface = screen.getByRole(rings ? 'region' : 'img', {name: props.label});
 expect(surface.dataset.mode).toBe(mode);
 expect(surface.querySelector('.hig-la-exit')).toBeNull();
 const before = surface.outerHTML;
 const timer = {ruleLabel: 'Timer', parameter: '30 min', plannedExitTime: '14:30'};
 view.rerender(<LiveActivityBlock {...props} suggestedExit={timer}/>);
 if (rings) expect(screen.getByText('Timer · 30 min · 14:30').parentElement).toBe(surface);
 else expect(surface.outerHTML).toBe(before);
 const trail = {ruleLabel: 'Trail', parameter: '2%', trailLevel: '$98'};
 view.rerender(<LiveActivityBlock {...props} suggestedExit={trail}/>);
 if (rings) expect(screen.getByText('Trail · 2% · $98').previousElementSibling).toBe(screen.getByRole('list'));
 else expect(surface.outerHTML).toBe(before);
 view.rerender(<LiveActivityBlock {...props}/>);
 expect(surface.outerHTML).toBe(before);
});
