'use client';
import React from 'react';
import {signalExit} from '@bloxwap/hig/contracts/messages';
import {useMessageOverrides} from '../provider.js';
import {ArrowDown} from '@bloxwap/icons/react/arrow-down';
import {ArrowUp} from '@bloxwap/icons/react/arrow-up';
import {X} from '@bloxwap/icons/react/x';

export type SignalBlockState = 0 | 1 | 2 | 3;
export type SignalBlockSignals = readonly [boolean, boolean, boolean];
export interface SignalBlockProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Two-bit centre state: 0b00 no position, 0b01 long, 0b10 short, 0b11 exit. */
  state: SignalBlockState;
  /** Signals one, two and three, in clockwise arc order from the top. Any subset may be live. */
  signals: SignalBlockSignals;
  /** Host words for the direction and live signals, such as `Long, 2 of 3 signals active`. */
  label: string;
  /** Width and height in CSS pixels. Defaults to 48 to fit a price-bar row. */
  size?: number;
}

const stateNames = ['no-position', 'long', 'short', 'exit'] as const;
const symbols = [null, ArrowUp, ArrowDown, X];
const point = (angle: number) => {
  const radians = angle * Math.PI / 180;
  return `${48 + 43 * Math.cos(radians)} ${48 + 43 * Math.sin(radians)}`;
};
const arcs = [0, 1, 2].map(index => {
  const start = -82 + index * 120;
  return `M ${point(start)} A 43 43 0 0 1 ${point(start + 104)}`;
});

/** Three converging signals around a circular long, short or exit mark, or an empty no-position disc. */
export function SignalBlock({state, signals, label, size = 48, className, style, ...rest}: SignalBlockProps) {
  const messages = useMessageOverrides();
  const singleLongSignal = state === 0b01 && signals.filter(Boolean).length === 1;
  const displayState = singleLongSignal ? 0b11 : state;
  const displayLabel = singleLongSignal ? (messages.signalExit ?? signalExit) : label;
  const Symbol = symbols[displayState];
  return <div {...rest} role='img' aria-label={displayLabel} className={['hig-signal-block', className].filter(Boolean).join(' ')} data-state={stateNames[displayState]} style={{width: size, height: size, ...style}}>
    <svg viewBox='0 0 96 96' aria-hidden='true' focusable='false'>
      <circle className='hig-signal-disc' fill={displayState === 0 ? 'var(--hig-fill-raised)' : 'color-mix(in srgb,var(--hig-signal-tone) 15%,transparent)'} cx='48' cy='48' r='48'/>
      {arcs.map((path, index) => <g key={path} className='hig-signal-arc' data-signal={index + 1} data-active={signals[index] || undefined}>
        <path className='hig-signal-arc-track' d={path}/>
        <path className='hig-signal-arc-live' d={path}/>
      </g>)}
    </svg>
    {Symbol&&<span className='hig-signal-symbol' aria-hidden='true'><Symbol size={Math.round(size * .42)}/></span>}
  </div>;
}
