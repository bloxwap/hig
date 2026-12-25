/** Shared Live Activity presentation and ring geometry for React and React Native. */
export type LiveActivityMode = 'lock-screen' | 'expanded' | 'compact' | 'minimal';

/** The host formats the rule, its parameter and exactly one destination for the current locale. */
export type LiveActivitySuggestedExit = {
 ruleLabel: string;
 parameter: string;
} & (
 | {plannedExitTime: string; trailLevel?: never}
 | {trailLevel: string; plannedExitTime?: never}
);

export function liveActivityExitText(exit: LiveActivitySuggestedExit): string {
 return [exit.ruleLabel, exit.parameter, exit.plannedExitTime ?? exit.trailLevel].join(' · ');
}

export type LiveActivitySide = 'long' | 'short';
export type LiveActivityTrend = 'up' | 'down';

export interface LiveActivityPosition {
 /** Stable key for the position (for example `'btc'`). */
 id: string;
 /** Short ticker drawn beneath the ring on the Lock Screen and expanded island (for example `'BTC'`). */
 symbol: string;
 /** Position side drawn as a triangle beside the leverage (`long` = ▲, `short` = ▼). */
 side: LiveActivitySide;
 /** Leverage multiplier, formatted with `formatLeverage` (for example `10` → `10×`). */
 leverage: number;
 /** P&L polarity: `'up'` sweeps clockwise in the `up` role; `'down'` sweeps counter-clockwise in the `down` role. */
 trend: LiveActivityTrend;
 /** Ring fill from `0` to `1` (values `>= 1` draw a wrapped full ring with a leading overlap cap). */
 progress: number;
 /** Attention state (for example near liquidation): draws the yellow `!` badge on position rings and a yellow halo ring on Compact dots. */
 warning?: boolean;
 /** Short centre glyph inside the position ring when no custom `icon` is provided (for example `'₿'`, `'Ξ'`, `'H'`). Falls back to the first character of `symbol`. */
 mark?: string;
}

export interface LiveActivitySummary {
 up: number;
 down: number;
}

export interface LiveActivityRingArc {
 /** Whether the ring completes a full circle (`progress >= 1`). */
 full: boolean;
 /** SVG arc path for partial progress (`0 < progress < 1`). Empty when `progress <= 0` or `full` is true. */
 path: string;
 /** Short leading-edge arc used to render the Apple Activity-ring overlap highlight/shadow when `full` is true. */
 tipPath: string;
 endX: number;
 endY: number;
}

export const LIVE_ACTIVITY_MAX_POSITIONS = 5;
/** Losing-position progress threshold (50% to liquidation or stop loss) at which the yellow `!` warning appears. */
export const LIVE_ACTIVITY_WARNING_THRESHOLD = 0.5;
export const LIVE_ACTIVITY_RING_SIZE = 72;
export const LIVE_ACTIVITY_RING_CENTER = 36;
export const LIVE_ACTIVITY_RING_RADIUS = 27.5;
export const LIVE_ACTIVITY_RING_STROKE = 10;
export const LIVE_ACTIVITY_MINIMAL_SIZE = 38;
export const LIVE_ACTIVITY_MINIMAL_CENTER = 19;
export const LIVE_ACTIVITY_MINIMAL_RADIUS = 12.5;
export const LIVE_ACTIVITY_MINIMAL_STROKE = 3.6;

const round = (n: number) => Math.round(n * 100) / 100;
const polar = (cx: number, cy: number, r: number, deg: number): [number, number] => {
 const rad = deg * Math.PI / 180;
 return [round(cx + r * Math.cos(rad)), round(cy + r * Math.sin(rad))];
};

/** Normalises raw ring progress: non-finite or non-positive values become `0`. */
export function liveActivityProgress(value: number): number {
 return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Whether a position displays the yellow `!` badge (Lock Screen and expanded island) and yellow halo ring (Compact):
 * appears automatically on losing (`trend === 'down'`) positions at or past 50% toward liquidation
 * or stop loss (`progress >= 0.5`), unless overridden by `position.warning`.
 */
export function liveActivityWarning(
 position: Pick<LiveActivityPosition, 'trend' | 'progress' | 'warning'>,
): boolean {
 if (position.warning !== undefined) return position.warning;
 return position.trend === 'down' && liveActivityProgress(position.progress) >= LIVE_ACTIVITY_WARNING_THRESHOLD;
}

/** Counts winning (`up`) and losing (`down`) positions across the full host list. */
export function liveActivitySummary(positions: readonly Pick<LiveActivityPosition, 'trend'>[]): LiveActivitySummary {
 let up = 0, down = 0;
 for (const position of positions) {
  if (position.trend === 'up') up++;
  else down++;
 }
 return {up, down};
}

/** Caps visible positions to the density limit (default 5). */
export function liveActivitySlice<T>(positions: readonly T[], max = LIVE_ACTIVITY_MAX_POSITIONS): readonly T[] {
 const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : LIVE_ACTIVITY_MAX_POSITIONS;
 return positions.length <= limit ? positions : positions.slice(0, limit);
}

/** Centre fallback character when no custom icon element is passed. */
export function liveActivityMark(position: Pick<LiveActivityPosition, 'symbol' | 'mark'>): string {
 const custom = position.mark?.trim();
 if (custom) return custom;
 return Array.from(position.symbol.trim())[0] ?? '';
}

/** Computes the SVG arc geometry for one position ring starting at 12 o'clock. */
export function liveActivityRingArc(
 progress: number,
 trend: LiveActivityTrend,
 cx = LIVE_ACTIVITY_RING_CENTER,
 cy = LIVE_ACTIVITY_RING_CENTER,
 r = LIVE_ACTIVITY_RING_RADIUS,
): LiveActivityRingArc {
 const safeCx = Number.isFinite(cx) ? cx : LIVE_ACTIVITY_RING_CENTER;
 const safeCy = Number.isFinite(cy) ? cy : LIVE_ACTIVITY_RING_CENTER;
 const safeR = Number.isFinite(r) && r > 0 ? r : 0;
 const p = liveActivityProgress(progress);
 const [sx, sy] = polar(safeCx, safeCy, safeR, -90);
 if (p <= 0 || safeR <= 0) return {full: false, path: '', tipPath: '', endX: sx, endY: sy};
 const dir = trend === 'up' ? 1 : -1;
 const sweepFlag = trend === 'up' ? 1 : 0;
 if (p >= 0.999) {
  const extra = Math.min(180, (p - 1) * 360);
  const tipEnd = -90 + dir * Math.max(12, extra);
  const tipStart = tipEnd - dir * 32;
  const [tx0, ty0] = polar(safeCx, safeCy, safeR, tipStart);
  const [tx1, ty1] = polar(safeCx, safeCy, safeR, tipEnd);
  return {
   full: true,
   path: '',
   tipPath: `M ${tx0} ${ty0} A ${safeR} ${safeR} 0 0 ${sweepFlag} ${tx1} ${ty1}`,
   endX: tx1,
   endY: ty1,
  };
 }
 const sweep = Math.max(8, p * 360);
 const endDeg = -90 + dir * sweep;
 const [ex, ey] = polar(safeCx, safeCy, safeR, endDeg);
 const largeArc = sweep > 180 ? 1 : 0;
 return {
  full: false,
  path: `M ${sx} ${sy} A ${safeR} ${safeR} 0 ${largeArc} ${sweepFlag} ${ex} ${ey}`,
  tipPath: '',
  endX: ex,
  endY: ey,
 };
}

/** Computes evenly spaced clockwise SVG arc segments for Dynamic Island Minimal mode. */
export function liveActivityMinimalArcs(
 count: number,
 cx = LIVE_ACTIVITY_MINIMAL_CENTER,
 cy = LIVE_ACTIVITY_MINIMAL_CENTER,
 r = LIVE_ACTIVITY_MINIMAL_RADIUS,
): readonly string[] {
 const n = Number.isFinite(count) ? Math.min(LIVE_ACTIVITY_MAX_POSITIONS, Math.max(0, Math.floor(count))) : 0;
 if (n === 0 || !Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(r) || r <= 0) return [];
 if (n === 1) {
  const [x0, y0] = polar(cx, cy, r, -90);
  const [x1, y1] = polar(cx, cy, r, 269.5);
  return [`M ${x0} ${y0} A ${r} ${r} 0 1 1 ${x1} ${y1}`];
 }
 const step = 360 / n;
 const gap = Math.min(26, step * 0.38);
 const span = step - gap;
 const arcs: string[] = [];
 for (let i = 0; i < n; i++) {
  const start = -90 + i * step + gap / 2;
  const end = start + span;
  const [x0, y0] = polar(cx, cy, r, start);
  const [x1, y1] = polar(cx, cy, r, end);
  arcs.push(`M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`);
 }
 return arcs;
}
