import type { Tick } from '../vendor/trading-core/chart-math';
import type { SharedTrade } from './replay-data';

/** Exact execution anchors keep sub-candle trades from sharing one approximate candle close. */
export function replayPriceSeries(trade: SharedTrade, points: readonly Tick[]): Tick[] {
  const prices = new Map<number, number>();
  for (const { t, p } of points) if (Number.isFinite(t) && Number.isFinite(p) && p > 0) prices.set(t, p);
  prices.set(trade.openedAt, trade.entryPx);
  prices.set(trade.closedAt, trade.exitPx);
  return Array.from(prices, ([t, p]) => ({ t, p })).sort((a, b) => a.t - b.t);
}

/** Net return over the held interval; padded candles never count as part of the trade. */
export function replayReturnPath(trade: SharedTrade, points: readonly Tick[]): number[] {
  const finalPct = Math.round(trade.pct * 100) / 100;
  const span = trade.closedAt - trade.openedAt;
  const direction = trade.side === 'long' ? 1 : -1;
  const leverage = trade.basis === 'm' ? trade.leverage : 1;
  const rawReturn = (price: number) => direction * (price / trade.entryPx - 1) * 100 * leverage;
  // Fees and funding explain the difference between executed price return and settled net.
  const adjustment = finalPct - rawReturn(trade.exitPx);
  return points.map(({ t, p }) => {
    if (t >= trade.closedAt) return finalPct;
    if (t <= trade.openedAt || span <= 0) return 0;
    return rawReturn(p) + adjustment * ((t - trade.openedAt) / span);
  });
}
