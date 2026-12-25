// Compile a validated tape script into the bid series the page replays.
//
// The path between two keyframes is the segment's easing curve plus Brownian-bridge noise. A
// bridge is pinned to zero at both ends, so the line wanders between keyframes but still passes
// through every one of them. All randomness comes from the script's seed: one script, one video.

/** @typedef {import('./script.mjs').TapeScript} TapeScript */
/** @typedef {import('./script.mjs').Keyframe} Keyframe */

/**
 * @typedef {{
 *   coin: string,
 *   stepMs: number,
 *   durationMs: number,
 *   tick: number,
 *   decimals: number,
 *   bids: number[],
 * }} CompiledTape
 */

/**
 * Hyperliquid prices carry at most five significant figures, and integer prices are always
 * allowed. Perps allow at most six decimals.
 * @param {number} price
 */
export function hlTick(price) {
  if (!Number.isFinite(price) || !(price > 0)) throw new Error('hlTick: price must be positive');
  const tick = 10 ** (Math.floor(Math.log10(price)) - 4);
  return Math.min(1, Math.max(1e-6, tick));
}

/** @param {number} tick */
export function tickDecimals(tick) {
  if (!Number.isFinite(tick) || !(tick > 0)) return 0;
  return Math.min(100, Math.max(0, Math.ceil(-Math.log10(tick) - 1e-9)));
}

/**
 * Snap a price to the tick grid without float residue (64256.10000000001).
 * @param {number} price
 * @param {number} tick
 * @param {number} decimals
 */
export function snap(price, tick, decimals) {
  if (!Number.isFinite(price) || !Number.isFinite(tick) || !(tick > 0)) return 0;
  const safeDecimals = Number.isFinite(decimals) ? Math.min(100, Math.max(0, Math.floor(decimals))) : 0;
  const snapped = Math.round(price / tick) * tick;
  const value = Number.isFinite(snapped) ? snapped : price;
  return Number(value.toFixed(safeDecimals));
}

/** mulberry32: small, fast and good enough for visual noise. */
export function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal from two uniforms (Box–Muller). */
function gaussian(next) {
  const u = Math.max(next(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
}

/**
 * Progress 0→1 along a segment for x in [0, 1]. Every curve maps 0→0 and 1→1 exactly.
 * @param {import('./script.mjs').Keyframe['ease']} ease
 * @param {number} x
 */
export function easeAt(ease, x) {
  if (Number.isNaN(x) || x <= 0) return 0;
  if (x >= 1) return 1;
  switch (ease ?? 'ease') {
    case 'linear':
      return x;
    case 'spring': {
      // An underdamped spring that overshoots and settles. The residual at x = 1 is folded back in
      // linearly so the segment still lands exactly on its keyframe.
      const raw = (v) => 1 - Math.exp(-6 * v) * Math.cos(2.5 * Math.PI * v);
      return raw(x) + x * (1 - raw(1));
    }
    default:
      // Cubic ease-in-out.
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
  }
}

/**
 * Brownian bridge over n + 1 samples: zero at both ends, peak standard deviation ≈ 1.
 * @param {number} n
 * @param {() => number} next
 */
function bridge(n, next) {
  if (!(n > 0)) return [0];
  const walk = [0];
  for (let i = 1; i <= n; i += 1) walk.push(walk[i - 1] + gaussian(next));
  const end = walk[n];
  // A unit-step walk's bridge has variance i(n − i)/n, largest (n/4) at the midpoint.
  const scale = 1 / Math.sqrt(n / 4);
  return walk.map((w, i) => (w - (i / n) * end) * scale);
}

/**
 * Raw (unsnapped) price at every step, keyframes hit exactly.
 * @param {TapeScript} script
 * @returns {number[]}
 */
export function rawPath(script) {
  const { stepMs, durationMs, path, noise } = script;
  const steps = Math.round(durationMs / stepMs);
  const next = rng(noise.seed);
  // Hold after the last keyframe: one more segment back to the same price, carrying noise only.
  const last = path[path.length - 1];
  const keyframes = last.t < durationMs ? [...path, { t: durationMs, p: last.p, ease: 'linear' }] : path;
  const out = new Array(steps + 1);
  for (let k = 0; k < keyframes.length - 1; k += 1) {
    const a = keyframes[k];
    const b = keyframes[k + 1];
    const i0 = Math.round(a.t / stepMs);
    const i1 = Math.round(b.t / stepMs);
    const n = i1 - i0;
    const wiggle = bridge(n, next);
    // Noise amplitude follows the segment's average price, in basis points.
    const amp = (a.p / 2 + b.p / 2) * (noise.bps / 10_000);
    for (let j = 0; j <= n; j += 1) {
      const x = n === 0 ? 1 : j / n;
      const base = a.p + (b.p - a.p) * easeAt(b.ease, x);
      const offset = wiggle[j] === 0 || amp === 0 ? 0 : wiggle[j] * amp;
      out[i0 + j] = Number.isFinite(base + offset) ? base + offset : base;
    }
  }
  if (keyframes.length === 1) out.fill(path[0].p);
  return out;
}

/**
 * Step indices where the price changes. Every gap is at least minMs (the app's fastest chime
 * rhythm); a `burst` share of gaps sit just above it (quick doubles), the rest are exponential
 * waits averaging meanMs, so moves and their chimes land at uneven times. Every keyframe index is
 * a change.
 * @param {number} steps
 * @param {number} stepMs
 * @param {TapeScript['ticks']} ticks
 * @param {Set<number>} keyIndices
 * @param {() => number} next
 */
export function arrivalSteps(steps, stepMs, ticks, keyIndices, next) {
  const arrivals = new Set(keyIndices);
  arrivals.add(0);
  if (ticks.meanMs === 0) {
    for (let i = 0; i <= steps; i += 1) arrivals.add(i);
    return arrivals;
  }
  let at = 0;
  while (at <= steps) {
    arrivals.add(at);
    const spread = Math.max(0, ticks.meanMs - ticks.minMs);
    const gapMs =
      next() < ticks.burst
        ? ticks.minMs + next() * Math.min(150, spread)
        : ticks.minMs + Math.min(spread * 3, -Math.log(Math.max(next(), 1e-9)) * spread);
    at += Math.max(1, Math.round(gapMs / stepMs));
  }
  return arrivals;
}

/**
 * @param {TapeScript} script
 * @returns {CompiledTape}
 */
export function compileTape(script) {
  const tick = script.tick ?? hlTick(script.path[0].p);
  const decimals = tickDecimals(tick);
  // The page shows the mid (bid + ask) / 2 with the ask one tick up, so the bid sits half a tick
  // below the scripted price.
  const smooth = rawPath(script).map((p) => snap(Math.max(tick, p - tick / 2), tick, decimals));

  // Hold the price between arrivals. Off-keyframe arrivals sometimes print a tick or three against
  // the move (a pullback: no chime), which breaks up long climbs the way a live book does.
  // Its own random stream, so tuning ticks never changes the noise path.
  const next = rng((script.noise.seed ^ 0x5bd1e995) >>> 0);
  const keyIndices = new Set(script.path.map((k) => Math.round(k.t / script.stepMs)));
  const arrivals = arrivalSteps(smooth.length - 1, script.stepMs, script.ticks, keyIndices, next);
  const bids = new Array(smooth.length);
  let held = smooth[0];
  for (let i = 0; i < smooth.length; i += 1) {
    if (arrivals.has(i)) {
      const target = smooth[i];
      const direction = Math.sign(target - held);
      held =
        !keyIndices.has(i) && direction !== 0 && next() < script.ticks.reversal
          ? snap(Math.max(tick, held - direction * tick * (1 + Math.floor(next() * 3))), tick, decimals)
          : target;
    }
    bids[i] = held;
  }
  return { coin: script.coin, stepMs: script.stepMs, durationMs: script.durationMs, tick, decimals, bids };
}
