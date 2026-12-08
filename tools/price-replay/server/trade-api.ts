/**
 * Verify the share token server-side and return trade, replay plan, and numeric close-price
 * ticks. Downsample by the plan’s stride while retaining the last close. Empty history remains
 * a valid result; unavailable history returns 502. Keep short caching while the padded window
 * is still in the future.
 */

import { planReplay, type ReplayPlan } from '../vendor/trading-core/hyperliquid/replay-plan';
import type { Tick } from '../vendor/trading-core/chart-math';
import { decodeTradeToken, tradeTokenKey, type SharedTrade } from './lib/trade-token';
import { json, SECURITY_HEADERS } from './security';
import type { Env } from './env';

/** Fallback for missing or malformed HL_INFO_URL. */
const DEFAULT_HL_INFO_URL = 'https://api.hyperliquid.xyz/info';

/**
 * This renderer uses 60 fps; ship that choice in the replay plan so preview and encoder share
 * timing.
 */
const VIDEO_FPS = 60;

export type TradeApiBody = { ok: true; trade: SharedTrade; plan: ReplayPlan; series: Tick[] };

/**
 * Accept absolute HTTP(S) endpoints, otherwise fall back to mainnet. This validates URL shape,
 * not an origin allowlist.
 */
export function resolveHlInfoUrl(env: Env): string {
  const raw = env.HL_INFO_URL?.trim();
  if (!raw) return DEFAULT_HL_INFO_URL;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return DEFAULT_HL_INFO_URL;
    return url.toString();
  } catch {
    return DEFAULT_HL_INFO_URL;
  }
}

/**
 * Fetch candleSnapshot and parse t/c into numeric ticks, dropping invalid rows. The injectable
 * fetch supports tests; upstream failures propagate for route-level 502 mapping.
 */
export async function fetchPriceSeries(
  infoUrl: string,
  args: { coin: string; interval: ReplayPlan['interval']; fromMs: number; toMs: number },
  fetchImpl: typeof fetch = fetch,
): Promise<Tick[]> {
  const res = await fetchImpl(infoUrl, {
    method: 'POST',
    // Request gzip to avoid zstd responses that the worker fetch path may not decode.
    headers: { 'content-type': 'application/json', 'accept-encoding': 'gzip' },
    body: JSON.stringify({
      type: 'candleSnapshot',
      req: { coin: args.coin, interval: args.interval, startTime: args.fromMs, endTime: args.toMs },
    }),
  });
  if (!res.ok) throw new Error(`fetchPriceSeries: candleSnapshot answered HTTP ${res.status}`);

  const rows: unknown = await res.json();
  if (!Array.isArray(rows)) throw new Error('fetchPriceSeries: candleSnapshot body was not an array');

  const series: Tick[] = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) continue;
    const { t, c } = row as Record<string, unknown>;
    const tick: Tick = { t: Number(t), p: Number(c) };
    if (Number.isFinite(tick.t) && Number.isFinite(tick.p)) series.push(tick);
  }
  return series;
}

/**
 * Keep the first close per stride and always the final raw close. A stride of one returns the
 * original series.
 */
export function downsampleSeries(series: Tick[], bucket: number): Tick[] {
  const stride = Math.max(1, Math.floor(bucket));
  if (stride <= 1 || series.length <= stride) return series;
  const out: Tick[] = [];
  for (let i = 0; i < series.length; i += stride) out.push(series[i]);
  const last = series[series.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

/**
 * Use short caching until the padded replay end passes. Afterwards select the long immutable
 * cache policy; this time check does not prove upstream history is complete or finalized.
 */
export function seriesCacheControl(plan: ReplayPlan, now: number): string {
  return plan.toMs <= now
    ? 'public, max-age=300, s-maxage=86400, stale-while-revalidate=86400, immutable'
    : 'public, max-age=30';
}

/**
 * Verify token, plan replay, and fetch history. Map invalid tokens and upstream failures to
 * responses; fetchImpl permits isolated tests.
 */
export async function tradeApiResponse(tradeId: string, env: Env, fetchImpl?: typeof fetch, nowMs?: number): Promise<Response> {
  const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const secret = env.SHARE_TOKEN_KEY;
  if (typeof secret !== 'string' || secret.trim().length === 0) {
    return json({ ok: false, error: 'share_tokens_unavailable' }, 503);
  }

  const trade = await decodeTradeToken(tradeId, await tradeTokenKey(secret));
  if (!trade) return json({ ok: false, error: 'not_found' }, 404);

  const plan = planReplay(trade.openedAt, trade.closedAt, { fps: VIDEO_FPS });

  let raw: Tick[];
  try {
    raw = await fetchPriceSeries(
      resolveHlInfoUrl(env),
      { coin: trade.coin, interval: plan.interval, fromMs: plan.requestFromMs, toMs: plan.requestToMs },
      fetchImpl,
    );
  } catch {
    return json({ ok: false, error: 'series_unavailable' }, 502);
  }

  const body: TradeApiBody = { ok: true, trade, plan, series: downsampleSeries(raw, plan.bucket) };
  return new Response(JSON.stringify(body), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': seriesCacheControl(plan, now),
      ...SECURITY_HEADERS,
    },
  });
}

type EdgeCacheStorage = CacheStorage & { default?: Cache };

/** Missing runtime Cache API means bypass caching. */
function edgeDefaultCache(): Cache | null {
  return (globalThis as typeof globalThis & { caches?: EdgeCacheStorage }).caches?.default ?? null;
}

/**
 * Explicit edge caching avoids depending on header-driven cache rules. Store only successful
 * responses marked immutable; cache failures fall through to normal serving.
 */
export async function cachedTradeApiResponse(
  request: Request,
  tradeId: string,
  env: Env,
  fetchImpl?: typeof fetch,
  nowMs?: number,
): Promise<Response> {
  const cache = edgeDefaultCache();
  if (!cache) return tradeApiResponse(tradeId, env, fetchImpl, nowMs);

  // Use the full URL as a GET key; headers and cookies do not vary the generated response.
  const key = new Request(new URL(request.url).toString(), { method: 'GET' });
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) return hit;

  const response = await tradeApiResponse(tradeId, env, fetchImpl, nowMs);
  if (response.ok && (response.headers.get('cache-control') ?? '').includes('immutable')) {
    await cache.put(key, response.clone()).catch(() => undefined);
  }
  return response;
}
