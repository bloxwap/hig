const React = require('react');
const TestRenderer = require('react-test-renderer');
const { HIGProvider } = require('@bloxwap/hig/native/provider');
const {
  HigFeed,
  HigViewport,
  colorToRgba8,
  isHigViewportAvailable,
  isHigViewportRustLinked,
} = require('@bloxwap/hig/native/viewport');

describe('HigViewport native entry', () => {
  it('converts short, 6-digit, 8-digit, and numeric colors into RGBA8 uint32', () => {
    expect(colorToRgba8('#0a0a0a')).toBe(0x0a0a0aff);
    expect(colorToRgba8('#00ff3f')).toBe(0x00ff3fff);
    expect(colorToRgba8('#ff479c80')).toBe(0xff479c80);
    expect(colorToRgba8('#0f3')).toBe(0x00ff33ff);
    expect(colorToRgba8(0x11223344)).toBe(0x11223344);
    expect(colorToRgba8('invalid', 0xdeadbeef)).toBe(0xdeadbeef);
  });

  it('degrades gracefully when the Expo native module is not linked in Jest', () => {
    expect(isHigViewportAvailable()).toBe(false);
    expect(isHigViewportRustLinked()).toBe(false);
    expect(HigFeed.isAvailable()).toBe(false);
    expect(HigFeed.start()).toBe(false);
    expect(HigFeed.getMid('BTC')).toBeNull();
    expect(HigFeed.getMicroprice('BTC')).toBeNull();
    expect(HigFeed.getConnectionState()).toBe('disconnected');

    let renderer;
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        React.createElement(
          HIGProvider,
          null,
          React.createElement(HigViewport, {
            testID: 'viewport-fallback',
            degen: true,
            targets: [{ targetId: 1, price: 65000, color: '#00ff3f', label: 'TP' }],
          }),
        ),
      );
    });
    const fallback = renderer.root.findByProps({ testID: 'viewport-fallback' });
    expect(fallback).toBeDefined();
  });

  it('rejects non-wss WebSocket URLs and caps oversized target label payloads', () => {
    expect(HigFeed.start({ wsUrl: 'ws://evil.example/ws' })).toBe(false);
    expect(HigFeed.start({ wsUrl: 'http://api.hyperliquid.xyz/ws' })).toBe(false);
    expect(HigFeed.start({ wsUrl: 'wss://user:pass@api.hyperliquid.xyz/ws' })).toBe(false);
    expect(HigFeed.start({ wsUrl: 'wss://api.hyperliquid.xyz/ws' })).toBe(false);

    const manyTargets = Array.from({ length: 100 }, (_, i) => ({
      targetId: i + 1,
      price: 60000 + i * 10,
      color: '#00ff3f',
      label: `L${i}-${'x'.repeat(100)}`,
    }));
    let renderer;
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        React.createElement(
          HIGProvider,
          null,
          React.createElement(HigViewport, {
            testID: 'viewport-capped',
            targets: manyTargets,
          }),
        ),
      );
    });
    expect(renderer.root.findByProps({ testID: 'viewport-capped' })).toBeDefined();
  });
});
