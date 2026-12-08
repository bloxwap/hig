import { describe, expect, it } from 'vitest';

import { FPS, MAX_VIDEO_SECONDS, OUTRO_SECONDS, planReplay, REPLAY_INTERVAL_MS, revealSchedule, type ReplayPlan } from './replay-plan';

const SECOND = 1_000;
const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const YEAR = 365 * DAY;

// Use a fixed, unaligned clock so boundary-rounding tests cannot pass by coincidence.
const NOW = 1_800_000_037_000;

/** Recently closed trade whose trailing canonical padding extends beyond now. */
function justClosed(durationMs: number, opts?: { now?: number; fps?: number }): ReplayPlan {
  const now = opts?.now ?? NOW;
  return planReplay(now - MINUTE - durationMs, now - MINUTE, { now, fps: opts?.fps });
}

/** Inclusive endpoints: rows = span / interval + 1. */
function rowsIn(plan: ReplayPlan): number {
  return Math.floor((plan.toMs - plan.fromMs) / plan.intervalMs) + 1;
}

/** Dense short durations, then geometric steps through five years. */
function sweepDurations(): number[] {
  const durations: number[] = [];
  for (let s = 1; s <= 600; s++) durations.push(s * SECOND);
  for (let ms = 600 * SECOND; ms <= 5 * YEAR; ms = Math.ceil(ms * 1.05)) durations.push(ms);
  durations.push(5 * YEAR);
  return durations;
}

describe('planReplay', () => {
  it('plans identically regardless of share time, stays within budget, and preserves all invariants across 1s–5y', () => {
    const broken: unknown[] = [];
    for (const duration of sweepDurations()) {
      const openedAt = NOW - MINUTE - duration;
      const closedAt = NOW - MINUTE;
      const plan = planReplay(openedAt, closedAt, { now: NOW });
      const stale = planReplay(openedAt, closedAt, { now: NOW + 30 * DAY });
      const { requestToMs: freshRequest, ...freshRest } = plan;
      const { requestToMs: staleRequest, ...staleRest } = stale;
      const rows = rowsIn(plan);
      const ok =
        JSON.stringify(freshRest) === JSON.stringify(staleRest) &&
        freshRequest === Math.min(plan.toMs, NOW) &&
        staleRequest === Math.min(stale.toMs, NOW + 30 * DAY) &&
        plan.totalSeconds > 0 &&
        plan.totalSeconds <= MAX_VIDEO_SECONDS &&
        plan.intervalMs === REPLAY_INTERVAL_MS[plan.interval] &&
        plan.fromMs < plan.toMs &&
        plan.fromMs % plan.intervalMs === 0 &&
        plan.toMs % plan.intervalMs === 0 &&
        // Check rows, not interval span, against the inclusive cap.
        rows <= 5_000 &&
        plan.bucket >= 1 &&
        Number.isInteger(plan.bucket) &&
        plan.candles * plan.bucket >= rows &&
        plan.candles >= 1 &&
        plan.candles <= 180 &&
        plan.requestFromMs === plan.fromMs &&
        plan.requestToMs === Math.min(plan.toMs, NOW) &&
        Number.isInteger(plan.totalFrames) &&
        Math.abs(plan.totalFrames - plan.totalSeconds * plan.fps) <= 0.5 &&
        (plan.candles >= 30 || plan.interval === '1m');
      if (!ok) broken.push({ duration, plan, stale, rows });
    }
    expect(broken).toEqual([]);
  });

  it("never plans past HL's 5000-candle response cap, counted inclusively", () => {
    // An epoch-starting trade exceeds available daily history.
    const plan = planReplay(0, NOW - MINUTE, { now: NOW });
    expect(plan.interval).toBe('1d');
    // Inclusive cap: 4,999 intervals span 5,000 rows.
    expect((plan.toMs - plan.fromMs) / plan.intervalMs).toBe(4_999);
    expect(rowsIn(plan)).toBe(5_000);
    expect(plan.bucket).toBe(28);
    expect(plan.candles).toBe(179);
    expect(plan.candles).toBeLessThanOrEqual(180);
  });

  it('picks the coarsest interval that still yields a watchable reveal', () => {
    // Short trades fall back to 1m below the reveal floor; long trades aggregate once 1d
    // exceeds the point budget.
    const table: [number, string, number, number][] = [
      [30 * SECOND, '1m', 1, 6],
      [10 * MINUTE, '1m', 1, 16],
      [15 * MINUTE, '1m', 1, 21],
      [25 * MINUTE, '1m', 1, 33],
      [HOUR, '1m', 1, 76],
      [2 * HOUR, '5m', 1, 31],
      [3 * HOUR, '5m', 1, 47],
      [6 * HOUR, '15m', 1, 31],
      [8 * HOUR, '15m', 1, 41],
      [DAY, '1h', 1, 31],
      [3 * DAY, '1h', 1, 91],
      [7 * DAY, '4h', 1, 55],
      [30 * DAY, '1d', 1, 39],
      [180 * DAY, '1d', 2, 111],
      [YEAR, '1d', 3, 136],
      [2 * YEAR, '1d', 5, 155],
      [5 * YEAR, '1d', 11, 170],
    ];
    for (const [duration, interval, bucket, candles] of table) {
      const plan = justClosed(duration);
      expect([duration, plan.interval, plan.bucket, plan.candles]).toEqual([duration, interval, bucket, candles]);
    }
  });

  it('takes an interval that lands exactly on the 30-candle floor', () => {
    // Exactly meeting the floor must retain 5m rather than falling back to 1m.
    const fiveMinute = justClosed(112 * MINUTE);
    expect(fiveMinute.interval).toBe('5m');
    expect(rowsIn(fiveMinute)).toBe(30);
    expect(fiveMinute.candles).toBe(30);
    // Exercise the same equality edge at a coarser interval.
    const hourly = justClosed(23 * HOUR);
    expect(hourly.interval).toBe('1h');
    expect(rowsIn(hourly)).toBe(30);
    expect(hourly.candles).toBe(30);
  });

  it('pads the window by 12% of the hold and rounds out to interval boundaries', () => {
    const openedAt = 1_740_000_000_000;
    const closedAt = openedAt + HOUR;
    const plan = planReplay(openedAt, closedAt, { now: closedAt + DAY });
    // Outward rounding turns 7m12s of padding into eight minutes per side.
    expect(plan.interval).toBe('1m');
    expect(openedAt - plan.fromMs).toBe(8 * MINUTE);
    expect(plan.toMs - closedAt).toBe(8 * MINUTE);
    expect(plan.fromMs % MINUTE).toBe(0);
    expect(plan.toMs % MINUTE).toBe(0);
    expect(plan.candles).toBe(77);
  });

  it('floors the padding at 2 intervals', () => {
    // The minimum pad gives short trades two full candles around the markers.
    const openedAt = 1_740_000_000_000;
    const closedAt = openedAt + 30 * SECOND;
    const plan = planReplay(openedAt, closedAt, { now: closedAt + HOUR });
    expect(openedAt - plan.fromMs).toBe(2 * MINUTE);
    expect(plan.toMs - closedAt).toBeGreaterThanOrEqual(2 * MINUTE);
  });

  it('caps the padding at 20 intervals', () => {
    // Cap proportional padding on multi-year holds.
    const openedAt = 1_740_000_000_000;
    const closedAt = openedAt + 2 * YEAR;
    const plan = planReplay(openedAt, closedAt, { now: closedAt + 400 * DAY });
    expect(plan.interval).toBe('1d');
    expect(plan.fromMs).toBe(Math.floor((openedAt - 20 * DAY) / DAY) * DAY);
    expect(plan.toMs).toBe(Math.ceil((closedAt + 20 * DAY) / DAY) * DAY);
  });

  it('asks HL only for candles that already exist, and keeps the plan whole', () => {
    const closedAt = NOW - 10 * SECOND;
    const openedAt = closedAt - 30 * MINUTE;
    const plan = planReplay(openedAt, closedAt, { now: NOW });
    expect(plan.toMs).toBe(NOW - 37 * SECOND + 5 * MINUTE);
    expect(plan.candles).toBe(40);
    // Keep the forming exit candle by leaving the clamped request end unaligned.
    expect(plan.requestFromMs).toBe(plan.fromMs);
    expect(plan.requestToMs).toBe(NOW);
    expect(plan.requestToMs % MINUTE).not.toBe(0);
    // The renderer must tolerate fewer rows than the canonical plan.
    const requestedRows = Math.floor((plan.requestToMs - plan.requestFromMs) / plan.intervalMs) + 1;
    expect(requestedRows).toBeLessThan(plan.candles);
    // Leading padding also includes the unaligned open’s outward rounding.
    expect(openedAt - plan.fromMs).toBe(4 * MINUTE + 27 * SECOND);
  });

  it('paces the reveal at ~10 candles a second between the floor and the budget', () => {
    expect(justClosed(3 * HOUR).replaySeconds).toBeCloseTo(4.7);
    expect(justClosed(10 * MINUTE).replaySeconds).toBe(4);
    const long = justClosed(YEAR);
    expect(long.candles).toBeGreaterThan(130);
    expect(long.replaySeconds).toBe(MAX_VIDEO_SECONDS - OUTRO_SECONDS);
    expect(long.totalSeconds).toBe(MAX_VIDEO_SECONDS);
  });

  it('returns a coherent minimum plan for degenerate input instead of throwing', () => {
    const degenerate: [number, number][] = [
      [NOW, NOW - SECOND],
      [NOW, NOW],
      [Number.NaN, NOW],
      [NOW - HOUR, Number.NaN],
      [NOW - HOUR, Number.POSITIVE_INFINITY],
      [Number.NEGATIVE_INFINITY, NOW],
      [-5, NOW],
      [NOW - HOUR, -NOW],
    ];
    for (const [openedAt, closedAt] of degenerate) {
      const plan = planReplay(openedAt, closedAt, { now: NOW });
      expect([openedAt, closedAt, plan]).toEqual([
        openedAt,
        closedAt,
        {
          interval: '1m',
          intervalMs: MINUTE,
          // Thirty inclusive rows require a 29-minute span.
          fromMs: NOW - 37 * SECOND - 29 * MINUTE,
          toMs: NOW - 37 * SECOND,
          requestFromMs: NOW - 37 * SECOND - 29 * MINUTE,
          requestToMs: NOW - 37 * SECOND,
          bucket: 1,
          candles: 30,
          replaySeconds: 4,
          outroSeconds: OUTRO_SECONDS,
          totalSeconds: 4 + OUTRO_SECONDS,
          fps: FPS,
          totalFrames: 180,
        },
      ]);
    }
  });

  it('plans a future-dated window from its duration, not from how future it is', () => {
    // Exchange timestamps can be ahead of a skewed client clock; this must not change the
    // cached plan.
    const openedAt = NOW + 10 * MINUTE;
    const closedAt = NOW + 70 * MINUTE;
    const atShare = planReplay(openedAt, closedAt, { now: NOW });
    const muchLater = planReplay(openedAt, closedAt, { now: NOW + 2 * HOUR });

    const { requestFromMs: _a, requestToMs: _b, ...frameFacts } = atShare;
    const { requestFromMs: _c, requestToMs: _d, ...laterFrameFacts } = muchLater;
    expect(frameFacts).toEqual(laterFrameFacts);
    expect(atShare.interval).toBe('1m');
    expect(atShare.candles).toBe(76);
    expect(atShare.requestFromMs).toBe(atShare.requestToMs);
    expect(muchLater.requestToMs).toBeGreaterThan(atShare.requestToMs);
  });

  it('never hands candleSnapshot a backwards range', () => {
    // Far-future row caps can push canonical start beyond now; fetch ranges must not invert.
    for (const closedAt of [Number.MAX_SAFE_INTEGER, NOW + 100 * 365 * DAY, NOW + 14 * 365 * DAY]) {
      const plan = planReplay(NOW - HOUR, closedAt, { now: NOW });
      expect(plan.requestFromMs).toBeLessThanOrEqual(plan.requestToMs);
      expect(plan.totalSeconds).toBeLessThanOrEqual(MAX_VIDEO_SECONDS);
    }
  });

  it('keeps the plan for a trade whose close is in the future but whose open is not', () => {
    // A partly future trade still has usable history; retain the plan and shorten only the
    // request.
    const plan = planReplay(NOW - HOUR, NOW + 5 * MINUTE, { now: NOW });
    expect(plan.interval).toBe('1m');
    expect(plan.candles).toBe(83);
    expect(plan.toMs).toBeGreaterThan(NOW);
    expect(plan.requestToMs).toBe(NOW);
  });

  it('survives a garbage options bag', () => {
    const plan = planReplay(NOW - 3 * HOUR, NOW - MINUTE, {
      now: NOW,
      fps: 0,
      maxVideoSeconds: Number.NaN,
      outroSeconds: -4,
    });
    expect(plan.fps).toBe(FPS);
    expect(plan.outroSeconds).toBe(OUTRO_SECONDS);
    expect(plan.totalSeconds).toBeLessThanOrEqual(MAX_VIDEO_SECONDS);
    expect(Number.isFinite(planReplay(NOW - HOUR, NOW, { now: Number.NaN }).requestToMs)).toBe(true);
  });

  it('lets maxVideoSeconds tighten the ceiling but never lift it', () => {
    const args = [NOW - 2 * HOUR, NOW - MINUTE] as const;
    expect(planReplay(...args, { now: NOW, maxVideoSeconds: 8 }).totalSeconds).toBe(6);
    expect(planReplay(NOW - YEAR, NOW - MINUTE, { now: NOW, maxVideoSeconds: 8 }).totalSeconds).toBe(8);
    expect(planReplay(NOW - YEAR, NOW - MINUTE, { now: NOW, maxVideoSeconds: 600 }).totalSeconds).toBe(MAX_VIDEO_SECONDS);
    const empty = planReplay(...args, { now: NOW, maxVideoSeconds: 0 });
    expect(empty.totalSeconds).toBe(0);
    expect(empty.replaySeconds).toBe(0);
    expect(empty.totalFrames).toBe(0);
  });

  it("hands the outro's seconds back to the reveal when it is dropped, and vice versa", () => {
    // Without an outro, reveal duration follows its pace rather than filling the budget.
    const plan = planReplay(NOW - YEAR, NOW - MINUTE, { now: NOW, outroSeconds: 0 });
    expect(plan.outroSeconds).toBe(0);
    expect(plan.replaySeconds).toBeCloseTo(13.6);
    expect(plan.totalSeconds).toBeLessThanOrEqual(MAX_VIDEO_SECONDS);
    const swallowed = planReplay(NOW - YEAR, NOW - MINUTE, { now: NOW, outroSeconds: 100 });
    expect(swallowed.outroSeconds).toBe(MAX_VIDEO_SECONDS);
    expect(swallowed.replaySeconds).toBe(0);
    expect(swallowed.totalSeconds).toBe(MAX_VIDEO_SECONDS);
  });

  it('rounds the frame count rather than truncating it', () => {
    // Pin literals: 25fps × 6.1s is 152.5 frames and must round up.
    const quarter = justClosed(8 * HOUR, { fps: 25 });
    expect(quarter.totalSeconds).toBe(6.1);
    expect(quarter.totalFrames).toBe(153);
    const uneven = justClosed(3 * HOUR, { fps: 25 });
    expect(uneven.totalSeconds).toBe(6.7);
    expect(uneven.totalFrames).toBe(168);
    expect(justClosed(3 * HOUR).totalFrames).toBe(201);
    expect(justClosed(HOUR).totalFrames).toBe(288);
    expect(justClosed(3 * HOUR, { fps: 60 }).totalFrames).toBe(402);
  });
});

describe('revealSchedule', () => {
  // Separate entry/exit beats enough to measure the faster middle.
  const plan = justClosed(3 * DAY);
  const CANDLES = 91;
  const ENTRY = 20;
  const EXIT = 70;
  const replayFrames = Math.round(plan.replaySeconds * plan.fps);
  const schedule = revealSchedule(plan, { candleCount: CANDLES, entryIndex: ENTRY, exitIndex: EXIT });

  /** Frames whose revealed index falls in [from, to) — i.e. how long that
   *  stretch of chart is on screen. */
  function framesAcross(s: { at: (frame: number) => number }, frames: number, from: number, to: number): number {
    let count = 0;
    for (let frame = 0; frame < frames; frame++) {
      const index = s.at(frame);
      if (index >= from && index < to) count++;
    }
    return count;
  }

  it('stays monotonic, visits every candle in bounds, and holds the last candle through the outro', () => {
    const regressions: number[] = [];
    const visited = new Set<number>();
    let previous = Number.NEGATIVE_INFINITY;
    for (let frame = 0; frame < plan.totalFrames; frame++) {
      const index = schedule.at(frame);
      if (index < previous) regressions.push(frame);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThanOrEqual(CANDLES - 1);
      if (frame < replayFrames) visited.add(Math.floor(index));
      previous = index;
    }
    expect(regressions).toEqual([]);
    for (let index = 0; index < CANDLES; index++) expect(visited.has(index)).toBe(true);
    expect(schedule.at(0)).toBe(0);
    expect(schedule.at(replayFrames - 1)).toBe(CANDLES - 1);
    expect(schedule.at(plan.totalFrames - 1)).toBe(CANDLES - 1);
    expect(schedule.at(-5)).toBe(0);
    expect(schedule.at(plan.totalFrames + 100)).toBe(CANDLES - 1);
    expect(schedule.at(Number.NaN)).toBe(0);
  });

  it('returns a fractional index so the in-progress candle can grow', () => {
    // Fractional indices let the renderer grow segments instead of jumping whole candles.
    let fractional = 0;
    let smallest = Number.POSITIVE_INFINITY;
    for (let frame = 1; frame < replayFrames - 1; frame++) {
      const index = schedule.at(frame);
      if (!Number.isInteger(index)) fractional++;
      const step = index - schedule.at(frame - 1);
      if (step > 0) smallest = Math.min(smallest, step);
    }
    expect(fractional).toBeGreaterThan((replayFrames - 2) / 2);
    expect(smallest).toBeLessThan(1);
    expect(smallest).toBeGreaterThan(0);
  });

  it('dwells on the candles around entry and exit', () => {
    const flat = framesAcross(schedule, replayFrames, 60, 65);
    // Compare equal-width five-candle stretches.
    expect(framesAcross(schedule, replayFrames, ENTRY - 2, ENTRY + 3)).toBeGreaterThan(flat);
    expect(framesAcross(schedule, replayFrames, EXIT - 2, EXIT + 3)).toBeGreaterThan(flat);
    expect(flat).toBeGreaterThan(0);
  });

  it('lands the markers on the first frame that reveals their candle', () => {
    expect(schedule.at(schedule.entryFrame)).toBeGreaterThanOrEqual(ENTRY);
    expect(schedule.at(schedule.entryFrame - 1)).toBeLessThan(ENTRY);
    expect(schedule.at(schedule.exitFrame)).toBeGreaterThanOrEqual(EXIT);
    expect(schedule.at(schedule.exitFrame - 1)).toBeLessThan(EXIT);
    expect(schedule.entryFrame).toBeLessThan(schedule.exitFrame);
    expect(schedule.exitFrame).toBeLessThanOrEqual(replayFrames - 1);
  });

  it('agrees with a brute-force scan of at() on every marker it can produce', () => {
    // A second floating-point inversion could schedule a marker one frame after its candle
    // appeared.
    let random = 0x9e3779b9;
    const next = (): number => {
      random = (random + 0x6d2b79f5) | 0;
      let t = Math.imul(random ^ (random >>> 15), 1 | random);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const firstFrameReaching = (s: { at: (frame: number) => number }, frames: number, index: number): number => {
      for (let frame = 0; frame < frames; frame++) if (s.at(frame) >= index) return frame;
      return frames - 1;
    };
    const disagreements: unknown[] = [];
    for (let trial = 0; trial < 200; trial++) {
      const duration = Math.round(30 * SECOND * Math.exp(next() * Math.log((2 * YEAR) / (30 * SECOND))));
      const fps = [24, 25, 30, 60][Math.floor(next() * 4)];
      const candidate = planReplay(NOW - MINUTE - duration, NOW - MINUTE, { now: NOW, fps });
      const count = 2 + Math.floor(next() * 200);
      const entryIndex = Math.floor(next() * count);
      const exitIndex = Math.floor(next() * count);
      const s = revealSchedule(candidate, { candleCount: count, entryIndex, exitIndex });
      const frames = Math.min(Math.max(1, Math.round(candidate.replaySeconds * candidate.fps)), Math.max(1, candidate.totalFrames));
      const expectedEntry = firstFrameReaching(s, frames, Math.min(entryIndex, count - 1));
      const expectedExit = firstFrameReaching(s, frames, Math.min(exitIndex, count - 1));
      if (s.entryFrame !== expectedEntry || s.exitFrame !== expectedExit) {
        disagreements.push({ duration, fps, count, entryIndex, exitIndex, got: [s.entryFrame, s.exitFrame] });
      }
    }
    expect(disagreements).toEqual([]);
  });

  it('puts a marker on candle 0 at frame 0 and one on the last candle at the last reveal frame', () => {
    const edges = revealSchedule(plan, { candleCount: CANDLES, entryIndex: 0, exitIndex: CANDLES - 1 });
    expect(edges.entryFrame).toBe(0);
    expect(edges.exitFrame).toBe(replayFrames - 1);
  });

  it('rounds a fractional marker index to the nearest candle', () => {
    // Nearest-candle rounding must not systematically drag fractional marker indices backward.
    const rounded = revealSchedule(plan, { candleCount: CANDLES, entryIndex: 5.7, exitIndex: 70.2 });
    const exact = revealSchedule(plan, { candleCount: CANDLES, entryIndex: 6, exitIndex: 70 });
    expect(rounded.entryFrame).toBe(exact.entryFrame);
    expect(rounded.exitFrame).toBe(exact.exitFrame);
    expect(rounded.entryFrame).not.toBe(revealSchedule(plan, { candleCount: CANDLES, entryIndex: 5, exitIndex: 70 }).entryFrame);
  });

  it('clamps out-of-range and non-finite candle arguments', () => {
    const clamped = revealSchedule(plan, { candleCount: 10, entryIndex: -4, exitIndex: 999 });
    expect(clamped.entryFrame).toBe(0);
    expect(clamped.exitFrame).toBe(replayFrames - 1);
    expect(revealSchedule(plan, { candleCount: 40, entryIndex: Number.NaN, exitIndex: 1 }).entryFrame).toBe(0);
    for (const args of [
      { candleCount: 1, entryIndex: 0, exitIndex: 0 },
      { candleCount: 0, entryIndex: 5, exitIndex: 9 },
      { candleCount: Number.NaN, entryIndex: Number.NaN, exitIndex: Number.POSITIVE_INFINITY },
    ]) {
      const degenerate = revealSchedule(plan, args);
      expect(degenerate.at(0)).toBe(0);
      expect(degenerate.at(plan.totalFrames - 1)).toBe(0);
      expect(degenerate.entryFrame).toBe(0);
    }
  });

  it('holds the finished chart when the plan left no room to reveal', () => {
    const noReveal = planReplay(NOW - 2 * HOUR, NOW - MINUTE, { now: NOW, outroSeconds: 100 });
    const held = revealSchedule(noReveal, { candleCount: 40, entryIndex: 5, exitIndex: 30 });
    expect(held.at(0)).toBe(39);
    expect(held.at(noReveal.totalFrames - 1)).toBe(39);
    expect(held.entryFrame).toBe(0);
  });

  it('keeps the reveal inside a hand-built plan whose seconds disagree with its frames', () => {
    // Caller-built plans can exceed their frame budget; clamp reveal so markers remain inside
    // the clip.
    const mismatched: ReplayPlan = { ...plan, replaySeconds: 100, fps: 30, totalFrames: 10 };
    const held = revealSchedule(mismatched, { candleCount: 40, entryIndex: 5, exitIndex: 30 });
    expect(held.at(9)).toBe(39);
    expect(held.entryFrame).toBeLessThanOrEqual(9);
    expect(held.exitFrame).toBeLessThanOrEqual(9);
    expect(held.at(0)).toBe(0);
  });

  it('truncates a fractional frame instead of rounding past it', () => {
    // Fractional frame inputs belong to the containing frame, not the nearest frame.
    expect(schedule.at(0.5)).toBe(schedule.at(0));
    expect(schedule.at(0.99)).toBe(schedule.at(0));
    expect(schedule.at(7.6)).toBe(schedule.at(7));
  });

  it('floors a fractional candle count rather than revealing a bar that is not there', () => {
    // Fractional candle counts floor to the number actually available.
    const partial = revealSchedule(plan, { candleCount: 1.6, entryIndex: 0, exitIndex: 0 });
    expect(partial.at(0)).toBe(0);
    expect(partial.at(plan.totalFrames - 1)).toBe(0);
    expect(partial.exitFrame).toBe(0);
  });
});
