'use client';
import React from 'react';
import {
 LIVE_ACTIVITY_MAX_POSITIONS,
 LIVE_ACTIVITY_MINIMAL_CENTER,
 LIVE_ACTIVITY_MINIMAL_RADIUS,
 LIVE_ACTIVITY_MINIMAL_SIZE,
 LIVE_ACTIVITY_MINIMAL_STROKE,
 LIVE_ACTIVITY_RING_CENTER,
 LIVE_ACTIVITY_RING_RADIUS,
 LIVE_ACTIVITY_RING_SIZE,
 LIVE_ACTIVITY_RING_STROKE,
 liveActivityExitText,
 liveActivityMark,
 liveActivityMinimalArcs,
 liveActivityRingArc,
 liveActivitySlice,
 liveActivitySummary,
 liveActivityWarning,
 type LiveActivityMode,
 type LiveActivityPosition,
 type LiveActivitySuggestedExit,
 type LiveActivitySummary,
} from '@bloxwap/hig/contracts/live-activity';
import {formatLeverage, formatNumber} from '@bloxwap/hig/contracts/format';
import {brandMark as mark} from '@bloxwap/hig/tokens/brand';
import {useNumberLocale} from '../provider.js';

export {
 LIVE_ACTIVITY_MAX_POSITIONS,
 LIVE_ACTIVITY_WARNING_THRESHOLD,
 liveActivityMark,
 liveActivityMinimalArcs,
 liveActivityProgress,
 liveActivityRingArc,
 liveActivitySlice,
 liveActivitySummary,
 liveActivityWarning,
 type LiveActivityMode,
 type LiveActivityPosition,
 type LiveActivitySide,
 type LiveActivitySuggestedExit,
 type LiveActivitySummary,
 type LiveActivityTrend,
} from '@bloxwap/hig/contracts/live-activity';

/** One open position shown inside `LiveActivityBlock`, with an optional custom icon element for the position rings. */
export interface LiveActivityItem extends LiveActivityPosition {
 /** Optional icon drawn inside the ring centre. Falls back to `mark` or the first character of `symbol`. */
 icon?: React.ReactNode;
}

export interface LiveActivityBlockProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'title'> {
 /** Defaults to the Lock Screen. The Dynamic Island supports expanded, compact and minimal modes. */
 mode?: LiveActivityMode;
 /** Open positions to render (capped at `maxPositions`, default 5). */
 positions: readonly LiveActivityItem[];
 /** Lock Screen and expanded header title supplied by the host (for example `'Positions'`). */
 title?: string;
 /** Accessible description of the live activity state for assistive technology. */
 label: string;
 /** Custom brand mark for the Lock Screen and expanded header and Compact leading slot. Defaults to the circular Bloxwap brand mark. */
 brand?: React.ReactNode;
 /** Maximum number of positions drawn (default 5). */
 maxPositions?: number;
 /** One muted line below the rings. Hidden on compact and minimal islands. */
 suggestedExit?: LiveActivitySuggestedExit;
 /** Explicit winning/losing counts in the Lock Screen and expanded header; defaults to counting all `positions`. */
 summary?: LiveActivitySummary;
}

const brandCircle = (size: number) => (
 <svg className='hig-la-brand' width={size} height={size} viewBox={mark.viewBox} aria-hidden='true' focusable='false'>
  <circle cx={mark.size / 2} cy={mark.size / 2} r={mark.size / 2} fill={mark.fill.srgb}/>
  <g fill='none' stroke={mark.stroke.srgb} strokeWidth={mark.strokeWidth} strokeLinecap={mark.strokeLinecap}>
   {mark.paths.map(d => <path key={d} d={d}/>)}
  </g>
 </svg>
);

const triangle = (up: boolean, size: number) => (
 <svg width={size} height={size} viewBox='0 0 8 8' aria-hidden='true' focusable='false'>
  <path d={up ? 'M4 1.4 7 6.6H1Z' : 'M4 6.6 7 1.4H1Z'} fill='currentColor'/>
 </svg>
);

function PositionRing({position, locale}: {position: LiveActivityItem; locale: string}) {
 const arc = liveActivityRingArc(position.progress, position.trend);
 const warning = liveActivityWarning(position);
 const arrow = position.trend === 'up' ? 'M33.6 8.5h4.8M36.6 6.7l1.8 1.8-1.8 1.8' : 'M38.4 8.5h-4.8M35.4 6.7l-1.8 1.8 1.8 1.8';
 return (
  <li className='hig-la-item' data-trend={position.trend} data-side={position.side} data-warning={warning || undefined}>
   <div className='hig-la-ring'>
    <svg viewBox={`0 0 ${LIVE_ACTIVITY_RING_SIZE} ${LIVE_ACTIVITY_RING_SIZE}`} aria-hidden='true' focusable='false'>
     <circle className='hig-la-track' cx={LIVE_ACTIVITY_RING_CENTER} cy={LIVE_ACTIVITY_RING_CENTER} r={LIVE_ACTIVITY_RING_RADIUS} fill='none' strokeWidth={LIVE_ACTIVITY_RING_STROKE}/>
     {arc.full
      ? <>
        <circle className='hig-la-fill' cx={LIVE_ACTIVITY_RING_CENTER} cy={LIVE_ACTIVITY_RING_CENTER} r={LIVE_ACTIVITY_RING_RADIUS} fill='none' strokeWidth={LIVE_ACTIVITY_RING_STROKE}/>
        <path className='hig-la-tip-shade' d={arc.tipPath} fill='none' strokeWidth={LIVE_ACTIVITY_RING_STROKE} strokeLinecap='round'/>
        <path className='hig-la-tip' d={arc.tipPath} fill='none' strokeWidth={LIVE_ACTIVITY_RING_STROKE} strokeLinecap='round'/>
       </>
      : arc.path && <path className='hig-la-fill' d={arc.path} fill='none' strokeWidth={LIVE_ACTIVITY_RING_STROKE} strokeLinecap='round'/>}
     <path d={arrow} fill='none' stroke='#0a0a0a' strokeWidth='1.5' strokeLinecap='round' strokeLinejoin='round'/>
     <circle cx={LIVE_ACTIVITY_RING_CENTER} cy={LIVE_ACTIVITY_RING_CENTER} r='18' fill='#1c1c1e'/>
     {warning && (
      <g>
       <circle cx='59' cy='13' r='9.5' fill='#0a0a0a'/>
       <circle cx='59' cy='13' r='8' fill='var(--hig-warning)'/>
       <path d='M59 8.8v4.5' stroke='#0a0a0a' strokeWidth='2.1' strokeLinecap='round'/>
       <circle cx='59' cy='16.3' r='1.2' fill='#0a0a0a'/>
      </g>
     )}
    </svg>
    <span className='hig-la-center' aria-hidden='true'>{position.icon ?? liveActivityMark(position)}</span>
   </div>
   <span className='hig-la-sym'>{position.symbol}</span>
   <span className='hig-la-lev'>{triangle(position.side === 'long', 7)}{formatLeverage(position.leverage, locale)}</span>
  </li>
 );
}

/** Live positions for the Lock Screen and the expanded, compact and minimal Dynamic Island. */
export function LiveActivityBlock({
 mode = 'lock-screen',
 positions,
 title,
 label,
 brand,
 maxPositions = LIVE_ACTIVITY_MAX_POSITIONS,
 suggestedExit,
 summary,
 className,
 ...rest
}: LiveActivityBlockProps) {
 const locale = useNumberLocale();
 const visible = liveActivitySlice(positions, maxPositions);
 const classes = ['hig-la', className].filter(Boolean).join(' ');

 if (mode === 'compact') {
  return (
   <div {...rest} role='img' aria-label={label} className={classes} data-mode='compact'>
    {brand ?? brandCircle(22)}
    <span className='hig-la-dots' aria-hidden='true'>
     {visible.map(position => (
      <span key={position.id} className='hig-la-dot' data-trend={position.trend} data-warning={liveActivityWarning(position) || undefined}/>
     ))}
    </span>
   </div>
  );
 }

 if (mode === 'minimal') {
  const arcs = liveActivityMinimalArcs(visible.length);
  return (
   <div {...rest} role='img' aria-label={label} className={classes} data-mode='minimal'>
    <svg width={LIVE_ACTIVITY_MINIMAL_SIZE} height={LIVE_ACTIVITY_MINIMAL_SIZE} viewBox={`0 0 ${LIVE_ACTIVITY_MINIMAL_SIZE} ${LIVE_ACTIVITY_MINIMAL_SIZE}`} aria-hidden='true' focusable='false'>
     {arcs.length === 0
      ? <circle cx={LIVE_ACTIVITY_MINIMAL_CENTER} cy={LIVE_ACTIVITY_MINIMAL_CENTER} r={LIVE_ACTIVITY_MINIMAL_RADIUS} fill='none' stroke='rgba(255,255,255,.2)' strokeWidth={LIVE_ACTIVITY_MINIMAL_STROKE}/>
      : arcs.map((d, index) => (
        <path key={visible[index].id} className='hig-la-seg' data-trend={visible[index].trend} d={d} fill='none' strokeWidth={LIVE_ACTIVITY_MINIMAL_STROKE} strokeLinecap='round'/>
      ))}
    </svg>
   </div>
  );
 }

 const exit = suggestedExit && liveActivityExitText(suggestedExit);
 const counts = summary ?? liveActivitySummary(positions);
 return (
  <div {...rest} role='region' aria-label={label} className={classes} data-mode={mode}>
   <div className='hig-la-head'>
    <span className='hig-la-lead'>{brand ?? brandCircle(24)}{title && <span className='hig-la-title'>{title}</span>}</span>
    <span className='hig-la-counts'>
     <span className='hig-la-count' data-trend='up'>{formatNumber(counts.up, locale)}{triangle(true, 8)}</span>
     <span className='hig-la-count' data-trend='down'>{formatNumber(counts.down, locale)}{triangle(false, 8)}</span>
    </span>
   </div>
   <ol className='hig-la-grid'>
    {visible.map(position => <PositionRing key={position.id} position={position} locale={locale}/>)}
   </ol>
   {exit && <p className='hig-la-exit'>{exit}</p>}
  </div>
 );
}
