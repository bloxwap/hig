// @vitest-environment jsdom
import React from 'react';
import {cleanup, render, screen} from '@testing-library/react';
import {afterEach, expect, it} from 'vitest';
import {readFileSync} from 'node:fs';
import {SignalBlock} from '../packages/hig/react/src/blocks/signal-block';
import * as blocks from '../packages/hig/react/src/blocks';

afterEach(cleanup);

it('decodes two state bits and lights any subset of the three clockwise arcs', () => {
  const view = render(<SignalBlock state={0b01} signals={[true, false, true]} label='Long, signals 1 and 3 active' size={120} className='market-signal'/>);
  const signal = screen.getByRole('img', {name: 'Long, signals 1 and 3 active'});
  expect(signal.dataset.state).toBe('long');
  expect(signal.style.width).toBe('120px');
  expect(signal.style.height).toBe('120px');
  expect(signal.classList.contains('market-signal')).toBe(true);
  const arcs = [...signal.querySelectorAll('.hig-signal-arc')];
  expect(arcs.map(arc => arc.getAttribute('data-signal'))).toEqual(['1', '2', '3']);
  expect(arcs.map(arc => arc.hasAttribute('data-active'))).toEqual([true, false, true]);
  expect(signal.querySelectorAll('.hig-signal-arc-track')).toHaveLength(3);
  expect(signal.querySelectorAll('.hig-signal-arc-live')).toHaveLength(3);
  expect(signal.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');

  view.rerender(<SignalBlock state={0b10} signals={[false, true, false]} label='Short, signal 2 active'/>);
  expect(screen.getByRole('img', {name: 'Short, signal 2 active'}).dataset.state).toBe('short');
  expect(arcs.map(arc => arc.hasAttribute('data-active'))).toEqual([false, true, false]);

  view.rerender(<SignalBlock state={0b11} signals={[false, false, false]} label='Exit open position'/>);
  expect(screen.getByRole('img', {name: 'Exit open position'}).dataset.state).toBe('exit');
  expect(arcs.every(arc => !arc.hasAttribute('data-active'))).toBe(true);

  view.rerender(<SignalBlock state={0b00} signals={[false, false, false]} label='No open position, no trade'/>);
  const empty = screen.getByRole('img', {name: 'No open position, no trade'});
  expect(empty.dataset.state).toBe('no-position');
  expect(empty.style.width).toBe('48px');
  expect(empty.style.height).toBe('48px');
  expect(empty.querySelector('.hig-signal-symbol')).toBeNull();
  expect(blocks.SignalBlock).toBe(SignalBlock);
});

it('shows the exit mark for any single active long signal', () => {
  for (const slot of [0, 1, 2]) {
    const signals = [slot === 0, slot === 1, slot === 2] as const;
    const view = render(<SignalBlock state={1} signals={signals} label="Long"/>);
    const signal = screen.getByRole('img', {name: 'Exit the open position'});
    expect(signal.dataset.state).toBe('exit');
    expect(signal.querySelector('[data-active]')?.getAttribute('data-signal')).toBe(String(slot + 1));
    view.unmount();
  }
});

it('uses the semantic direction colors and makes reduced-motion arc changes immediate', () => {
  const css = readFileSync('packages/hig/react/src/styles.css', 'utf8');
  expect(css).toContain(".hig-signal-block[data-state='short'] { --hig-signal-tone:var(--hig-negative); }");
  expect(css).toContain(".hig-signal-block[data-state='exit'] { --hig-signal-tone:var(--hig-warning); }");
  expect(css).toContain(".hig-signal-block[data-state='no-position'] { --hig-signal-tone:var(--hig-muted); }");
  expect(css).toMatch(/\.hig-signal-arc-live \{[^}]*transition:opacity var\(--hig-motion-duration-fast,180ms\)/);
  expect(css).toContain("@media (prefers-reduced-motion:reduce) { .hig-signal-arc-live { transition:none; } }");
  expect(css).toContain("[data-hig-motion='reduced'] .hig-signal-arc-live { transition:none; }");
});
