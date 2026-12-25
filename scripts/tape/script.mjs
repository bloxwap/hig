// A tape script describes one scripted price move for one coin and the taps made during it.
// It is plain JSON so it can be written by hand; parseTapeScript is the only gate between a file
// and the compiler, and it refuses anything it does not understand rather than guessing.

export const EASINGS = /** @type {const} */ (['linear', 'ease', 'spring']);
export const ACTIONS = /** @type {const} */ (['open', 'close']);
export const SIDES = /** @type {const} */ (['long', 'short']);

const MAX_DURATION_MS = 120_000;
const MIN_STEP_MS = 50;
const MIN_TICK = 1e-12;
const MAX_PATH_POINTS = 10_000;
const MAX_EVENTS = 10_000;

/**
 * @typedef {{ t: number, p: number, ease?: typeof EASINGS[number] }} Keyframe
 * @typedef {{ t: number, do: 'open', side: typeof SIDES[number] } | { t: number, do: 'close' }} TapeEvent
 * @typedef {{
 *   name: string,
 *   coin: string,
 *   durationMs: number,
 *   stepMs: number,
 *   path: Keyframe[],
 *   noise: { bps: number, seed: number },
 *   ticks: { meanMs: number, minMs: number, burst: number, reversal: number },
 *   tick: number | null,
 *   events: TapeEvent[],
 *   demo: { balanceUsd: number | null, notionalUsd: number | null },
 *   provenance: 'synthetic',
 * }} TapeScript
 */

/** @param {unknown} value */
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** @param {unknown} value */
const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/**
 * @param {Record<string, unknown>} obj
 * @param {readonly string[]} allowed
 * @param {string} where
 */
function rejectUnknownKeys(obj, allowed, where) {
  const unknown = Object.keys(obj).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new Error(`${where}: unknown field(s) ${unknown.join(', ')}`);
}

/**
 * Validate a parsed JSON value and fill defaults.
 * @param {unknown} input
 * @returns {TapeScript}
 */
export function parseTapeScript(input) {
  if (!isRecord(input)) throw new Error('tape script must be a JSON object');
  rejectUnknownKeys(
    input,
    ['$schema', 'name', 'coin', 'durationMs', 'stepMs', 'path', 'noise', 'ticks', 'tick', 'events', 'demo', 'provenance'],
    'script',
  );

  // Every video this produces shows a price that never traded. The field makes the author say so.
  if (input.provenance !== 'synthetic') throw new Error('script: provenance must be "synthetic"');

  const coin = input.coin;
  if (typeof coin !== 'string' || !/^([a-z0-9]+:)?[A-Za-z0-9]{1,20}$/.test(coin)) {
    throw new Error('script: coin must be a Hyperliquid coin name such as "BTC" or "xyz:TSLA"');
  }
  const name = input.name ?? coin.toLowerCase().replace(':', '-');
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(name)) {
    throw new Error('script: name must be lowercase letters, digits and dashes');
  }

  const durationMs = input.durationMs;
  if (!finite(durationMs) || durationMs <= 0 || durationMs > MAX_DURATION_MS) {
    throw new Error(`script: durationMs must be in (0, ${MAX_DURATION_MS}]`);
  }
  const stepMs = input.stepMs ?? 50;
  if (!finite(stepMs) || stepMs < MIN_STEP_MS || stepMs > MAX_DURATION_MS || !Number.isInteger(stepMs)) {
    throw new Error(`script: stepMs must be an integer in [${MIN_STEP_MS}, ${MAX_DURATION_MS}]`);
  }

  if (!Array.isArray(input.path) || input.path.length < 1 || input.path.length > MAX_PATH_POINTS) {
    throw new Error(`script: path needs between 1 and ${MAX_PATH_POINTS} keyframes`);
  }
  /** @type {Keyframe[]} */
  const path = input.path.map((raw, index) => {
    const where = `path[${index}]`;
    if (!isRecord(raw)) throw new Error(`${where}: must be an object`);
    rejectUnknownKeys(raw, ['t', 'p', 'ease'], where);
    if (!finite(raw.t) || raw.t < 0 || raw.t > durationMs) throw new Error(`${where}: t must be within [0, durationMs]`);
    if (!finite(raw.p) || raw.p <= 0) throw new Error(`${where}: p must be a positive price`);
    if (raw.ease !== undefined && !EASINGS.includes(/** @type {never} */ (raw.ease))) {
      throw new Error(`${where}: ease must be one of ${EASINGS.join(', ')}`);
    }
    return /** @type {Keyframe} */ ({ t: raw.t, p: raw.p, ...(raw.ease ? { ease: raw.ease } : {}) });
  });
  if (path[0]?.t !== 0) throw new Error('path[0]: the first keyframe must be at t = 0');
  for (let i = 1; i < path.length; i += 1) {
    if (path[i].t <= path[i - 1].t) throw new Error(`path[${i}]: keyframe times must strictly increase`);
  }

  const rawNoise = input.noise ?? {};
  if (!isRecord(rawNoise)) throw new Error('script: noise must be an object');
  rejectUnknownKeys(rawNoise, ['bps', 'seed'], 'noise');
  const noise = { bps: rawNoise.bps ?? 0, seed: rawNoise.seed ?? 1 };
  if (!finite(noise.bps) || noise.bps < 0 || noise.bps > 200) throw new Error('noise: bps must be in [0, 200]');
  if (!Number.isInteger(noise.seed)) throw new Error('noise: seed must be an integer');

  // How the price arrives: held, then jumping at irregular times like a live book, rather than
  // moving on every step. Each upward jump of an open winner is one payout chime in the app.
  // The web chart samples the price every 200 ms and allows one payout chime per 220 ms, so
  // chimes can never be closer than 400 ms: moves faster than minMs merge into a steady beat.
  const rawTicks = input.ticks ?? {};
  if (!isRecord(rawTicks)) throw new Error('script: ticks must be an object');
  rejectUnknownKeys(rawTicks, ['meanMs', 'minMs', 'burst', 'reversal'], 'ticks');
  const ticks = {
    meanMs: rawTicks.meanMs ?? 750,
    minMs: rawTicks.minMs ?? 400,
    burst: rawTicks.burst ?? 0.3,
    reversal: rawTicks.reversal ?? 0.15,
  };
  if (!finite(ticks.meanMs) || ticks.meanMs < 0 || ticks.meanMs > 5_000) throw new Error('ticks: meanMs must be in [0, 5000] (0 = move every step)');
  if (!finite(ticks.minMs) || ticks.minMs < 0 || (ticks.meanMs > 0 && ticks.minMs > ticks.meanMs)) throw new Error('ticks: minMs must be in [0, meanMs]');
  if (!finite(ticks.burst) || ticks.burst < 0 || ticks.burst > 1) throw new Error('ticks: burst must be in [0, 1]');
  if (!finite(ticks.reversal) || ticks.reversal < 0 || ticks.reversal > 0.5) throw new Error('ticks: reversal must be in [0, 0.5]');

  const tick = input.tick ?? null;
  if (tick !== null && (!finite(tick) || tick < MIN_TICK)) throw new Error(`script: tick must be a finite number ≥ ${MIN_TICK}`);

  const rawEvents = input.events ?? [];
  if (!Array.isArray(rawEvents) || rawEvents.length > MAX_EVENTS) {
    throw new Error(`script: events must be an array of at most ${MAX_EVENTS} items`);
  }
  /** @type {TapeEvent[]} */
  const events = rawEvents.map((raw, index) => {
    const where = `events[${index}]`;
    if (!isRecord(raw)) throw new Error(`${where}: must be an object`);
    if (!ACTIONS.includes(/** @type {never} */ (raw.do))) throw new Error(`${where}: do must be one of ${ACTIONS.join(', ')}`);
    if (!finite(raw.t) || raw.t < 0 || raw.t > durationMs) throw new Error(`${where}: t must be within [0, durationMs]`);
    if (raw.do === 'open') {
      rejectUnknownKeys(raw, ['t', 'do', 'side'], where);
      if (!SIDES.includes(/** @type {never} */ (raw.side))) throw new Error(`${where}: side must be long or short`);
      return { t: raw.t, do: 'open', side: /** @type {'long' | 'short'} */ (raw.side) };
    }
    rejectUnknownKeys(raw, ['t', 'do'], where);
    return { t: raw.t, do: 'close' };
  });
  events.sort((a, b) => a.t - b.t);
  let holding = false;
  for (const event of events) {
    if (event.do === 'open' && holding) throw new Error(`events: open at ${event.t} ms while a position is already open`);
    if (event.do === 'close' && !holding) throw new Error(`events: close at ${event.t} ms with no open position`);
    holding = event.do === 'open';
  }

  const rawDemo = input.demo ?? {};
  if (!isRecord(rawDemo)) throw new Error('script: demo must be an object');
  rejectUnknownKeys(rawDemo, ['balanceUsd', 'notionalUsd'], 'demo');
  const demo = { balanceUsd: rawDemo.balanceUsd ?? null, notionalUsd: rawDemo.notionalUsd ?? null };
  for (const [key, value] of Object.entries(demo)) {
    if (value !== null && (!finite(value) || value <= 0)) throw new Error(`demo: ${key} must be a positive number`);
  }
  if (demo.balanceUsd !== null && demo.notionalUsd !== null && demo.notionalUsd > demo.balanceUsd) {
    throw new Error('demo: notionalUsd cannot exceed balanceUsd');
  }

  return {
    name,
    coin,
    durationMs,
    stepMs,
    path,
    noise,
    ticks,
    tick,
    events,
    demo: /** @type {TapeScript['demo']} */ (demo),
    provenance: 'synthetic',
  };
}
