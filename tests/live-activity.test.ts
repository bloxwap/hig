import {describe, expect, it} from 'vitest';
import {
 LIVE_ACTIVITY_MAX_POSITIONS,
 LIVE_ACTIVITY_WARNING_THRESHOLD,
 liveActivityMark,
 liveActivityMinimalArcs,
 liveActivityProgress,
 liveActivityRingArc,
 liveActivitySlice,
 liveActivitySummary,
 liveActivityWarning,
} from '../packages/hig/contracts/src/live-activity';

describe('live-activity contract', () => {
 it('clamps invalid or non-positive progress to 0 and preserves wrapped progress >= 1', () => {
  expect(liveActivityProgress(-0.5)).toBe(0);
  expect(liveActivityProgress(0)).toBe(0);
  expect(liveActivityProgress(Number.NaN)).toBe(0);
  expect(liveActivityProgress(Number.POSITIVE_INFINITY)).toBe(0);
  expect(liveActivityProgress(0.64)).toBe(0.64);
  expect(liveActivityProgress(1.12)).toBe(1.12);
 });

 it('triggers the yellow warning only at >= 50% progress toward liquidation or stop loss on losing positions', () => {
  expect(LIVE_ACTIVITY_WARNING_THRESHOLD).toBe(0.5);
  expect(liveActivityWarning({trend: 'down', progress: 0.32})).toBe(false);
  expect(liveActivityWarning({trend: 'down', progress: 0.499})).toBe(false);
  expect(liveActivityWarning({trend: 'down', progress: 0.5})).toBe(true);
  expect(liveActivityWarning({trend: 'down', progress: 0.78})).toBe(true);
  expect(liveActivityWarning({trend: 'up', progress: 0.5})).toBe(false);
  expect(liveActivityWarning({trend: 'up', progress: 1.12})).toBe(false);
  expect(liveActivityWarning({trend: 'down', progress: 0.78, warning: false})).toBe(false);
  expect(liveActivityWarning({trend: 'down', progress: 0.2, warning: true})).toBe(true);
 });

 it('counts winning and losing positions across the full list and slices visible positions', () => {
  const positions = [
   {trend: 'up' as const},
   {trend: 'down' as const},
   {trend: 'up' as const},
   {trend: 'up' as const},
   {trend: 'down' as const},
   {trend: 'up' as const},
  ];
  expect(liveActivitySummary(positions)).toEqual({up: 4, down: 2});
  expect(liveActivitySlice(positions)).toHaveLength(LIVE_ACTIVITY_MAX_POSITIONS);
  expect(liveActivitySlice(positions, 3)).toHaveLength(3);
  expect(liveActivitySlice(positions, 0)).toHaveLength(0);
 });

 it('falls back to the first symbol character when no custom mark is provided', () => {
  expect(liveActivityMark({symbol: 'BTC', mark: '₿'})).toBe('₿');
  expect(liveActivityMark({symbol: 'HYPE'})).toBe('H');
  expect(liveActivityMark({symbol: ' SOL ', mark: '  '})).toBe('S');
  expect(liveActivityMark({symbol: '🚀BTC'})).toBe('🚀');
 });

 it('sweeps up arcs clockwise (flag 1), down arcs counter-clockwise (flag 0), and marks full rings', () => {
  const empty = liveActivityRingArc(0, 'up');
  expect(empty.full).toBe(false);
  expect(empty.path).toBe('');
  const invalidGeom = liveActivityRingArc(0.5, 'up', Number.NaN, Number.POSITIVE_INFINITY, -10);
  expect(invalidGeom.path).toBe('');
  expect(Number.isFinite(invalidGeom.endX) && Number.isFinite(invalidGeom.endY)).toBe(true);
  expect(liveActivityMinimalArcs(3, Number.NaN, 19, -5)).toEqual([]);

  const up = liveActivityRingArc(0.64, 'up');
  expect(up.full).toBe(false);
  expect(up.path).toMatch(/A 27\.5 27\.5 0 1 1 /);

  const down = liveActivityRingArc(0.32, 'down');
  expect(down.full).toBe(false);
  expect(down.path).toMatch(/A 27\.5 27\.5 0 0 0 /);

  const full = liveActivityRingArc(1.12, 'up');
  expect(full.full).toBe(true);
  expect(full.path).toBe('');
  expect(full.tipPath).toMatch(/A 27\.5 27\.5 0 0 1 /);
 });

 it('computes evenly spaced clockwise minimal arc segments for 0..5 positions', () => {
  expect(liveActivityMinimalArcs(0)).toEqual([]);
  expect(liveActivityMinimalArcs(-5)).toEqual([]);
  expect(liveActivityMinimalArcs(1)).toHaveLength(1);
  const five = liveActivityMinimalArcs(5);
  expect(five).toHaveLength(5);
  for (const d of five) expect(d).toMatch(/^M [\d.-]+ [\d.-]+ A 12\.5 12\.5 0 0 1 /);
  expect(liveActivityMinimalArcs(1e8)).toHaveLength(LIVE_ACTIVITY_MAX_POSITIONS);
  expect(liveActivityMinimalArcs(Number.POSITIVE_INFINITY)).toEqual([]);
 });
});
