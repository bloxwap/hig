import { describe, expect, it } from 'vitest';
import { replayPriceSeries, replayReturnPath } from './replay-return';
import type { SharedTrade } from './replay-data';

const trade: SharedTrade = {
  coin: 'xyz:PLTR', side: 'long', entryPx: 100, exitPx: 101,
  openedAt: 20_000, closedAt: 40_000, leverage: 10, pct: 9, basis: 'm',
};

describe('historical replay returns', () => {
  it('anchors a short-duration trade between candles at the actual entry and exit', () => {
    const series = replayPriceSeries(trade, [{ t: 0, p: 90 }, { t: 60_000, p: 110 }]);
    expect(series).toEqual([{ t: 0, p: 90 }, { t: 20_000, p: 100 }, { t: 40_000, p: 101 }, { t: 60_000, p: 110 }]);
    expect(replayReturnPath(trade, series)).toEqual([0, 0, 9, 9]);
  });

  it('applies fees and funding only over the held interval, holding settled return after exit', () => {
    const series = replayPriceSeries(trade, [{ t: 0, p: 80 }, { t: 30_000, p: 100.5 }, { t: 60_000, p: 200 }]);
    const path = replayReturnPath(trade, series);
    expect(path[0]).toBe(0);
    expect(path[1]).toBe(0);
    expect(path[2]).toBeCloseTo(4.5);
    expect(path.slice(-2)).toEqual([9, 9]);
  });

  it('uses the supplied signed net return for short trades and fee-eaten gains', () => {
    const short = { ...trade, side: 'short' as const, exitPx: 99, pct: 9 };
    expect(replayReturnPath(short, replayPriceSeries(short, []))).toEqual([0, 9]);
    const feeLoss = { ...trade, pct: -0.5 };
    expect(replayReturnPath(feeLoss, replayPriceSeries(feeLoss, []))).toEqual([0, -0.5]);
  });

  it('keeps notional returns unleveraged and replaces candle prices at execution times', () => {
    const notional = { ...trade, leverage: 0, pct: 0.9, basis: 'n' as const };
    const series = replayPriceSeries(notional, [{ t: 20_000, p: 120 }, { t: 40_000, p: 150 }]);
    expect(series).toEqual([{ t: 20_000, p: 100 }, { t: 40_000, p: 101 }]);
    expect(replayReturnPath(notional, series)).toEqual([0, 0.9]);
  });
});
