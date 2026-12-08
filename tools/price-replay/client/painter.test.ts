import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { planReplay } from '../vendor/trading-core/hyperliquid/replay-plan';
import { buildScene, footerLabels } from './painter';
import type { SharedTrade } from './replay-data';

beforeEach(() => {
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo() {}
      lineTo() {}
      closePath() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('historical replay scene', () => {
  it.each(['m', 'n'] as const)('pins execution returns and labels the %s basis in the preview and export', (basis) => {
    const trade: SharedTrade = {
      coin: 'xyz:PLTR',
      side: 'long',
      entryPx: 100,
      exitPx: 101,
      openedAt: 20_000,
      closedAt: 40_000,
      leverage: basis === 'm' ? 10 : 0,
      pct: basis === 'm' ? 9 : 0.9,
      basis,
    };
    for (const width of [360, 1080]) {
      const scene = buildScene(
        {
          trade,
          plan: planReplay(trade.openedAt, trade.closedAt),
          series: [
            { t: 0, p: 90 },
            { t: 60_000, p: 110 },
          ],
        },
        { width, height: (width * 16) / 9 },
      );
      expect(scene.pctPath[scene.entryIndex]).toBe(0);
      expect(scene.pctPath[scene.exitIndex]).toBe(trade.pct);
      expect(scene.heroPath.at(-1)).toBe(trade.pct);
      expect(scene.heroCaption).toContain(basis === 'm' ? 'NET RETURN ON MARGIN' : 'NET RETURN ON NOTIONAL');
    }
  });
});

describe('replay footer', () => {
  it("prints the sharer's referral code and falls back to the brand footer for invalid codes", () => {
    const trade: SharedTrade = {
      coin: 'BTC',
      side: 'long',
      entryPx: 100,
      exitPx: 101,
      openedAt: 20_000,
      closedAt: 40_000,
      leverage: 10,
      pct: 10,
      basis: 'm',
      ref: 'JOE123',
    };
    const scene = buildScene(
      {
        trade,
        plan: planReplay(trade.openedAt, trade.closedAt),
        series: [
          { t: 0, p: 90 },
          { t: 60_000, p: 110 },
        ],
      },
      { width: 1080, height: 1920 },
    );
    expect(scene.footer).toEqual({ chip: 'CODE JOE123', caption: 'bloxwap.com/r/JOE123' });

    const brand = { chip: '@bloxwap', caption: 'bloxwap.app' };
    expect(footerLabels({})).toEqual(brand);
    for (const ref of ['', 'free text', 'joe123', 'A'.repeat(21)]) {
      expect(footerLabels({ ref })).toEqual(brand);
    }
  });
});
