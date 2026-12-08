/**
 * Deterministic trade-share replay planning. Valid trade timestamps alone determine rendered
 * frames so cached videos remain stable; now only clamps the fetch window or supplies a
 * fallback for invalid input. Requests cap at the SDK’s documented 5,000 rows, counting both
 * endpoints. Renderers must use the actual returned candle count, which may be shorter than the
 * plan.
 */

/** Intervals exposed by the shared info.candleSnapshot wrapper. */
export type ReplayInterval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

export const REPLAY_INTERVAL_MS: Readonly<Record<ReplayInterval, number>> = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
};

export type ReplayPlan = {
  interval: ReplayInterval;
  intervalMs: number;
  /** Inclusive canonical window, derived only from trade timestamps; all frame planning uses it. */
  fromMs: number;
  toMs: number;
  /**
   * Fetch window clamped to now. Returned candles may be fewer than planned; render what
   * arrived without stretching the series.
   */
  requestFromMs: number;
  requestToMs: number;
  /** Raw rows per plotted point; applied by the video API when building the series. */
  bucket: number;
  /**
   * Planned plotted points after aggregation. The replay draws candle closes as a line; actual
   * returned data may be shorter.
   */
  candles: number;
  /** Seconds of candle reveal, before the outro. */
  replaySeconds: number;
  outroSeconds: number;
  /** Includes the outro; bounded by MAX_VIDEO_SECONDS. */
  totalSeconds: number;
  fps: number;
  totalFrames: number;
};

export const MAX_VIDEO_SECONDS = 15;
export const OUTRO_SECONDS = 2;
export const FPS = 30;

// Search coarsest first for the smallest count that still meets the reveal floor.
const COARSE_TO_FINE: readonly ReplayInterval[] = ["1d", "4h", "1h", "15m", "5m", "1m"];

// Minimum point count for a legible reveal.
const MIN_REVEAL_CANDLES = 30;

// Cap plotted points for a watchable clip; longer holds use bucket aggregation.
const MAX_REVEAL_CANDLES = 180;

// Use the SDK’s documented row limit even if the server returns more. Inclusive endpoints
// permit only limit − 1 bucket intervals.
const HL_MAX_CANDLES = 5000;

// Roughly ten candles a second reads as "drawing" rather than "scrubbing".
const CANDLES_PER_SECOND = 10;

// Give short trades enough reveal time to avoid a flash.
const MIN_REPLAY_SECONDS = 4;

// Bound proportional padding in candle units so entry/exit markers stay away from the edges.
const PAD_FRACTION = 0.12;
const MIN_PAD_INTERVALS = 2;
const MAX_PAD_INTERVALS = 20;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Query-string options may be invalid; fall back rather than propagating NaN into frame counts. */
function coerce(value: number | undefined, fallback: number, min: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= min ? value : fallback;
}

function floorTo(ms: number, step: number): number {
  return Math.floor(ms / step) * step;
}

function ceilTo(ms: number, step: number): number {
  return Math.ceil(ms / step) * step;
}

/** Count rows, including both endpoints: a span of N intervals yields N + 1 rows. */
function barCount(fromMs: number, toMs: number, step: number): number {
  return Math.floor((toMs - fromMs) / step) + 1;
}

type ReplayWindow = { fromMs: number; toMs: number; rawBars: number };

/**
 * Padded, aligned canonical window and raw row count. Interval selection uses raw counts before
 * aggregation; now must not influence this window.
 */
function canonicalWindow(interval: ReplayInterval, openedAt: number, closedAt: number): ReplayWindow {
  const step = REPLAY_INTERVAL_MS[interval];
  const pad = clamp(PAD_FRACTION * (closedAt - openedAt), MIN_PAD_INTERVALS * step, MAX_PAD_INTERVALS * step);

  // Align outward to the exchange’s bucket boundaries so expected counts match requests.
  let fromMs = floorTo(openedAt - pad, step);
  const toMs = ceilTo(closedAt + pad, step);

  // Inclusive endpoints allow HL_MAX_CANDLES − 1 intervals. Subtracting whole intervals
  // preserves alignment.
  fromMs = Math.max(fromMs, toMs - (HL_MAX_CANDLES - 1) * step);

  return { fromMs, toMs, rawBars: barCount(fromMs, toMs, step) };
}

/**
 * Choose the coarsest canonical window meeting MIN_REVEAL_CANDLES; fall back to 1m when no
 * exposed interval meets it. Depends only on trade timestamps.
 */
function selectInterval(openedAt: number, closedAt: number): { interval: ReplayInterval; window: ReplayWindow } {
  for (const interval of COARSE_TO_FINE) {
    const window = canonicalWindow(interval, openedAt, closedAt);
    if (window.rawBars >= MIN_REVEAL_CANDLES) return { interval, window };
  }
  return { interval: "1m", window: canonicalWindow("1m", openedAt, closedAt) };
}

/**
 * Invalid trade windows fall back to recent 1m prices. This fallback may use now because there
 * is no valid trade to key the plan on.
 */
function degenerateWindow(now: number): { interval: ReplayInterval; window: ReplayWindow } {
  const step = REPLAY_INTERVAL_MS["1m"];
  const toMs = floorTo(now, step);
  // Inclusive endpoints need one fewer interval than rows.
  const fromMs = toMs - (MIN_REVEAL_CANDLES - 1) * step;
  return { interval: "1m", window: { fromMs, toMs, rawBars: MIN_REVEAL_CANDLES } };
}

/**
 * Plan a bounded clip. maxVideoSeconds can tighten but never raise the global ceiling. Invalid
 * or reversed timestamps use degenerateWindow; valid future windows retain deterministic plans.
 */
export function planReplay(
  openedAt: number,
  closedAt: number,
  opts?: { now?: number; maxVideoSeconds?: number; outroSeconds?: number; fps?: number },
): ReplayPlan {
  const now = coerce(opts?.now, Date.now(), 1);
  const fps = coerce(opts?.fps, FPS, 1);
  const budgetSeconds = Math.min(coerce(opts?.maxVideoSeconds, MAX_VIDEO_SECONDS, 0), MAX_VIDEO_SECONDS);
  const outroSeconds = clamp(coerce(opts?.outroSeconds, OUTRO_SECONDS, 0), 0, budgetSeconds);

  // Do not reject future timestamps: client clock skew must not change a trade’s cached video
  // plan. Clamp only the request window to now.
  const usable = Number.isFinite(openedAt) && Number.isFinite(closedAt) && openedAt >= 0 && closedAt > openedAt;
  const { interval, window } = usable ? selectInterval(openedAt, closedAt) : degenerateWindow(now);

  // Aggregate instead of shrinking the canonical window, which could cut off a long trade’s
  // entry marker.
  const bucket = Math.max(1, Math.ceil(window.rawBars / MAX_REVEAL_CANDLES));
  const candles = Math.max(1, Math.ceil(window.rawBars / bucket));

  // Apply the minimum before the budget ceiling so the total duration always wins.
  const paced = Math.max(candles / CANDLES_PER_SECOND, MIN_REPLAY_SECONDS);
  const replaySeconds = Math.max(0, Math.min(paced, budgetSeconds - outroSeconds));
  const totalSeconds = replaySeconds + outroSeconds;

  return {
    interval,
    intervalMs: REPLAY_INTERVAL_MS[interval],
    fromMs: window.fromMs,
    toMs: window.toMs,
    // Clamp request start too, preventing inverted fetch ranges for far-future trades.
    requestFromMs: Math.min(window.fromMs, Math.min(window.toMs, now)),
    // Keep an unaligned request end when clamped: the forming candle may contain the trade’s
    // exit.
    requestToMs: Math.min(window.toMs, now),
    bucket,
    candles,
    replaySeconds,
    outroSeconds,
    totalSeconds,
    fps,
    totalFrames: Math.round(totalSeconds * fps),
  };
}

/** Fractional revealed candle index per frame, allowing the current segment to grow. */
export type RevealSchedule = {
  /** Float index into actual candles; out-of-range frames clamp to endpoints. */
  at: (frame: number) => number;
  /** First frames whose reveal reaches the entry and exit candles. */
  entryFrame: number;
  exitFrame: number;
};

// Slow reveal near entry/exit. Taper by DWELL_RADIUS + 1 so the outermost affected candle
// remains boosted; this leaves a small step to normal speed.
const DWELL_BOOST = 2;
const DWELL_RADIUS = 2;

function beatFalloff(index: number, beat: number): number {
  const distance = Math.abs(index - beat);
  return distance > DWELL_RADIUS ? 0 : 1 - distance / (DWELL_RADIUS + 1);
}

/**
 * Use the maximum overlapping beat weight, not their sum, to keep nearby entry/exit candles
 * within the boost ceiling.
 */
function dwellWeight(index: number, entryIndex: number, exitIndex: number): number {
  return 1 + DWELL_BOOST * Math.max(beatFalloff(index, entryIndex), beatFalloff(index, exitIndex));
}

function clampIndex(value: number, lastIndex: number): number {
  return Number.isFinite(value) ? clamp(Math.round(value), 0, lastIndex) : 0;
}

/**
 * Map frames to candle indices by inverting cumulative positive segment costs. Positive weights
 * keep the reveal monotonic. candleCount must be the actual post-aggregation array length, not
 * plan.candles.
 */
export function revealSchedule(
  plan: ReplayPlan,
  args: { candleCount: number; entryIndex: number; exitIndex: number },
): RevealSchedule {
  const totalFrames = Math.max(1, Math.round(coerce(plan.totalFrames, 1, 0)));
  const count = Math.max(1, Math.floor(coerce(args.candleCount, 1, 1)));
  const lastIndex = count - 1;
  const entryIndex = clampIndex(args.entryIndex, lastIndex);
  const exitIndex = clampIndex(args.exitIndex, lastIndex);

  // Reveal before the outro, then hold the finished chart; stay within the plan’s frame range.
  const replayFrames = clamp(Math.round(coerce(plan.replaySeconds, 0, 0) * coerce(plan.fps, FPS, 1)), 1, totalFrames);
  const lastRevealFrame = replayFrames - 1;

  const prefix: number[] = [0];
  for (let i = 0; i < lastIndex; i++) {
    // Average adjacent dwell weights so easing slows both segments touching a marker.
    const segment = (dwellWeight(i, entryIndex, exitIndex) + dwellWeight(i + 1, entryIndex, exitIndex)) / 2;
    prefix.push(prefix[i] + segment);
  }
  const totalWeight = prefix[lastIndex];

  // Binary-search the cumulative weights on the per-frame path.
  const at = (frame: number): number => {
    if (Number.isNaN(frame)) return 0;
    const f = clamp(Math.floor(frame), 0, totalFrames - 1);
    // Hold a complete chart if there is only one candle or no reveal budget.
    if (lastRevealFrame <= 0 || totalWeight <= 0) return lastIndex;
    if (f >= lastRevealFrame) return lastIndex;

    const target = (f / lastRevealFrame) * totalWeight;
    // Find the last segment starting at or before target. Positive weights and continuous
    // interpolation make either knot tie-break equivalent.
    let lo = 0;
    let hi = lastIndex - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (prefix[mid] <= target) lo = mid;
      else hi = mid - 1;
    }
    const segment = prefix[lo + 1] - prefix[lo];
    // Preserve the fraction so the renderer grows the segment instead of jumping a full candle.
    return lo + (segment > 0 ? (target - prefix[lo]) / segment : 0);
  };

  // Bisect at() itself for marker frames. A separate floating-point inversion plus ceil can
  // place markers one frame late.
  const frameFor = (index: number): number => {
    if (lastRevealFrame <= 0 || totalWeight <= 0) return 0;
    let lo = 0;
    let hi = lastRevealFrame;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (at(mid) >= index) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };

  return { at, entryFrame: frameFor(entryIndex), exitFrame: frameFor(exitIndex) };
}
