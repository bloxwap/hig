/**
 * Parse replay responses before rendering, including rejecting non-finite numbers such as JSON
 * 1e999. Keep client types separate from server imports.
 */

import type { ReplayPlan, ReplayInterval } from '../vendor/trading-core/hyperliquid/replay-plan';
import type { Tick } from '../vendor/trading-core/chart-math';

export type TradeBasis = 'm' | 'n';

/** Client subset of src/lib/trade-token.ts. */
export type SharedTrade = {
  coin: string;
  side: 'long' | 'short';
  entryPx: number;
  exitPx: number;
  openedAt: number;
  closedAt: number;
  /** Zero represents unknown leverage; margin-basis rendering requires known leverage. */
  leverage: number;
  /** Signed. Margin-basis when `basis` is 'm', notional-basis when 'n'. */
  pct: number;
  basis: TradeBasis;
  /** The sharer's referral code for the footer; '' or absent keeps the brand footer. */
  ref?: string;
};

export type ReplayData = { trade: SharedTrade; plan: ReplayPlan; series: Tick[] };

export type ReplayFetchReason = 'network' | 'http' | 'refused' | 'malformed';

export class ReplayFetchError extends Error {
  readonly reason: ReplayFetchReason;
  constructor(reason: ReplayFetchReason, message: string) {
    super(message);
    this.name = 'ReplayFetchError';
    this.reason = reason;
  }
}

const REPLAY_INTERVALS: readonly ReplayInterval[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function asRecord(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ReplayFetchError('malformed', `trade body: ${what} was not an object`);
  }
  return value as Record<string, unknown>;
}

function readFinite(record: Record<string, unknown>, field: string, what: string): number {
  const value = record[field];
  if (!isFiniteNumber(value)) {
    throw new ReplayFetchError('malformed', `trade body: ${what}.${field} was not a finite number`);
  }
  return value;
}

/** Require finite numbers without validating price positivity or timestamp ordering. */
function parseTrade(value: unknown): SharedTrade {
  const record = asRecord(value, 'trade');
  const coin = record.coin;
  if (typeof coin !== 'string' || coin.length === 0) {
    throw new ReplayFetchError('malformed', 'trade body: trade.coin was not a non-empty string');
  }
  const side = record.side;
  if (side !== 'long' && side !== 'short') {
    throw new ReplayFetchError('malformed', "trade body: trade.side was not 'long' or 'short'");
  }
  const basis = record.basis;
  if (basis !== 'm' && basis !== 'n') {
    throw new ReplayFetchError('malformed', "trade body: trade.basis was not 'm' or 'n'");
  }
  return {
    coin,
    side,
    basis,
    entryPx: readFinite(record, 'entryPx', 'trade'),
    exitPx: readFinite(record, 'exitPx', 'trade'),
    openedAt: readFinite(record, 'openedAt', 'trade'),
    closedAt: readFinite(record, 'closedAt', 'trade'),
    leverage: readFinite(record, 'leverage', 'trade'),
    pct: readFinite(record, 'pct', 'trade'),
    ref: typeof record.ref === 'string' ? record.ref : '',
  };
}

function parsePlan(value: unknown): ReplayPlan {
  const record = asRecord(value, 'plan');
  const interval = record.interval;
  if (typeof interval !== 'string' || !REPLAY_INTERVALS.includes(interval as ReplayInterval)) {
    throw new ReplayFetchError('malformed', 'trade body: plan.interval was not a known replay interval');
  }
  return {
    interval: interval as ReplayInterval,
    intervalMs: readFinite(record, 'intervalMs', 'plan'),
    fromMs: readFinite(record, 'fromMs', 'plan'),
    toMs: readFinite(record, 'toMs', 'plan'),
    requestFromMs: readFinite(record, 'requestFromMs', 'plan'),
    requestToMs: readFinite(record, 'requestToMs', 'plan'),
    bucket: readFinite(record, 'bucket', 'plan'),
    candles: readFinite(record, 'candles', 'plan'),
    replaySeconds: readFinite(record, 'replaySeconds', 'plan'),
    outroSeconds: readFinite(record, 'outroSeconds', 'plan'),
    totalSeconds: readFinite(record, 'totalSeconds', 'plan'),
    fps: readFinite(record, 'fps', 'plan'),
    totalFrames: readFinite(record, 'totalFrames', 'plan'),
  };
}

/**
 * Require an array and retain rows with finite t and p. Empty series are valid; ticks are not
 * sorted or range-checked here.
 */
function parseSeries(value: unknown): Tick[] {
  if (!Array.isArray(value)) {
    throw new ReplayFetchError('malformed', 'trade body: series was not an array');
  }
  const series: Tick[] = [];
  for (const row of value) {
    if (typeof row !== 'object' || row === null) continue;
    const { t, p } = row as Record<string, unknown>;
    if (isFiniteNumber(t) && isFiniteNumber(p)) series.push({ t, p });
  }
  return series;
}

/** Fetch a replay from the same-origin API and classify request, response and parsing failures. */
export async function fetchReplay(tradeId: string): Promise<ReplayData> {
  let response: Response;
  try {
    response = await fetch(`/api/trade/${encodeURIComponent(tradeId)}`);
  } catch (error) {
    throw new ReplayFetchError('network', `trade fetch failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    throw new ReplayFetchError('http', `trade fetch answered HTTP ${response.status}`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ReplayFetchError('malformed', 'trade body was not JSON');
  }

  const record = asRecord(body, 'body');
  if (record.ok !== true) {
    // Retain the API error string to distinguish refusals.
    const detail = typeof record.error === 'string' ? ` (${record.error})` : '';
    throw new ReplayFetchError('refused', `trade body was ok:false${detail}`);
  }

  return { trade: parseTrade(record.trade), plan: parsePlan(record.plan), series: parseSeries(record.series) };
}
