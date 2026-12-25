import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { compileTape, easeAt, hlTick, rawPath, snap, tickDecimals } from './compile.mjs';
import { installAudioTap } from './audio-tap.mjs';
import { installTape } from './inject.mjs';
import { concatList, muxArgs } from './record.mjs';
import { parseTapeScript } from './script.mjs';

const base = () => ({
  provenance: 'synthetic',
  coin: 'BTC',
  durationMs: 10_000,
  stepMs: 100,
  path: [
    { t: 0, p: 64_000 },
    { t: 4_000, p: 64_500 },
    { t: 8_000, p: 64_200, ease: 'spring' },
  ],
  noise: { bps: 3, seed: 11 },
  events: [
    { t: 1_000, do: 'open', side: 'long' },
    { t: 9_000, do: 'close' },
  ],
});

describe('parseTapeScript', () => {
  test('fills defaults', () => {
    const { stepMs: _stepMs, ...withoutStep } = base();
    const script = parseTapeScript(withoutStep);
    assert.equal(script.name, 'btc');
    assert.equal(script.stepMs, 50);
    assert.deepEqual(script.ticks, { meanMs: 750, minMs: 400, burst: 0.3, reversal: 0.15 });
    assert.equal(script.tick, null);
    assert.deepEqual(script.demo, { balanceUsd: null, notionalUsd: null });
  });

  test('the shipped example is valid', () => {
    const example = JSON.parse(readFileSync(join(import.meta.dirname, 'examples', 'btc-long.json'), 'utf8'));
    assert.equal(parseTapeScript(example).coin, 'BTC');
  });

  test('refuses invalid scripts', () => {
    const refusals = /** @type {[string, (s: any) => void, RegExp][]} */ ([
      ['missing provenance', (s) => delete s.provenance, /provenance/],
      ['unknown field', (s) => (s.speed = 2), /unknown field/],
      ['first keyframe after 0', (s) => (s.path[0].t = 10), /t = 0/],
      ['keyframes out of order', (s) => (s.path[2].t = 3_000), /strictly increase/],
      ['keyframe past the end', (s) => (s.path[2].t = 20_000), /within/],
      ['unknown easing', (s) => (s.path[1].ease = 'bounce'), /ease must be/],
      ['close with nothing open', (s) => (s.events = [{ t: 1, do: 'close' }]), /no open position/],
      ['two opens', (s) => s.events.splice(1, 0, { t: 2_000, do: 'open', side: 'short' }), /already open/],
      ['bad side', (s) => (s.events[0].side = 'up'), /long or short/],
      ['notional above balance', (s) => (s.demo = { balanceUsd: 100, notionalUsd: 200 }), /cannot exceed/],
      ['bad coin', (s) => (s.coin = 'BTC/USD'), /coin/],
      ['burst above 1', (s) => (s.ticks = { burst: 2 }), /burst/],
      ['unknown ticks field', (s) => (s.ticks = { jitter: 1 }), /unknown field/],
      ['minMs above meanMs', (s) => (s.ticks = { meanMs: 300, minMs: 500 }), /minMs/],
    ]);
    for (const [name, mutate, message] of refusals) {
      const script = base();
      mutate(script);
      assert.throws(() => parseTapeScript(script), message, name);
    }
  });

  test('sorts events by time', () => {
    const script = base();
    script.events.reverse();
    assert.deepEqual(
      parseTapeScript(script).events.map((e) => e.do),
      ['open', 'close'],
    );
  });
});

describe('compile', () => {
  test('Hyperliquid tick: five significant figures, integers always allowed', () => {
    assert.equal(hlTick(64_000), 1);
    assert.equal(hlTick(150_000), 1);
    assert.equal(hlTick(1_872), 0.1);
    assert.equal(hlTick(0.4321), 0.00001);
    assert.equal(hlTick(0.00001234), 1e-6);
    assert.equal(tickDecimals(1), 0);
    assert.equal(tickDecimals(0.1), 1);
    assert.equal(tickDecimals(0.00001), 5);
    assert.equal(snap(1872.0499999, 0.1, 1), 1872);
  });

  test('every easing maps 0→0 and 1→1', () => {
    for (const ease of ['linear', 'ease', 'spring', undefined]) {
      assert.equal(easeAt(/** @type {any} */ (ease), 0), 0);
      assert.equal(easeAt(/** @type {any} */ (ease), 1), 1);
    }
    // The spring overshoots before settling.
    assert.ok(Math.max(...Array.from({ length: 99 }, (_, i) => easeAt('spring', (i + 1) / 100))) > 1);
  });

  test('the raw path passes exactly through every keyframe, noise included', () => {
    const script = parseTapeScript(base());
    const path = rawPath(script);
    assert.equal(path.length, 101);
    for (const keyframe of script.path) assert.ok(Math.abs(path[keyframe.t / script.stepMs] - keyframe.p) < 1e-9);
    // Held after the last keyframe, back on it at the end.
    assert.ok(Math.abs(path[100] - 64_200) < 1e-9);
  });

  test('noise moves the line between keyframes, deterministically per seed', () => {
    const quiet = rawPath(parseTapeScript({ ...base(), noise: { bps: 0, seed: 1 } }));
    const a = rawPath(parseTapeScript(base()));
    const b = rawPath(parseTapeScript(base()));
    const c = rawPath(parseTapeScript({ ...base(), noise: { bps: 3, seed: 12 } }));
    assert.deepEqual(a, b);
    assert.notDeepEqual(a, c);
    assert.notDeepEqual(a, quiet);
    // Deviation stays on the order of the requested basis points (3 bps of 64k ≈ 19).
    const worst = Math.max(...a.map((p, i) => Math.abs(p - quiet[i])));
    assert.ok(worst > 1 && worst < 19 * 5, `worst deviation ${worst}`);
  });

  test('bids sit on the tick grid half a tick under the scripted mid', () => {
    const tape = compileTape(
      parseTapeScript({
        ...base(),
        coin: 'ETH',
        path: [
          { t: 0, p: 1_872 },
          { t: 5_000, p: 1_900 },
        ],
        noise: { bps: 0, seed: 1 },
        ticks: { meanMs: 0 },
      }),
    );
    assert.equal(tape.tick, 0.1);
    assert.equal(tape.decimals, 1);
    for (const bid of tape.bids) assert.equal(Number((bid / 0.1).toFixed(6)) % 1, 0, `${bid} is off-grid`);
    assert.ok(Math.abs(tape.bids[0] + tape.tick / 2 - 1_872) <= tape.tick / 2 + 1e-9);
    assert.ok(Math.abs(tape.bids[50] + tape.tick / 2 - 1_900) <= tape.tick / 2 + 1e-9);
  });

  test('organic ticks: the price holds, then jumps at uneven times, with some pullbacks', () => {
    const script = parseTapeScript({
      ...base(),
      stepMs: 50,
      durationMs: 20_000,
      path: [
        { t: 0, p: 64_000 },
        { t: 20_000, p: 64_400, ease: 'linear' },
      ],
      noise: { bps: 0, seed: 5 },
    });
    const { bids } = compileTape(script);
    const changes = bids.flatMap((bid, i) => (i > 0 && bid !== bids[i - 1] ? [i] : []));
    const gaps = changes.slice(1).map((at, i) => (at - changes[i]) * 50);
    // Far fewer moves than steps, never faster than the app's 400 ms chime rhythm, and uneven:
    // quick doubles just above the floor and longer holds.
    assert.ok(changes.length > 15 && changes.length < 60, `${changes.length} moves`);
    assert.ok(Math.min(...gaps) >= 400, `shortest gap ${Math.min(...gaps)}`);
    assert.ok(
      gaps.some((g) => g <= 550),
      'no quick doubles',
    );
    assert.ok(Math.max(...gaps) >= 1_200, `longest gap ${Math.max(...gaps)}`);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length);
    assert.ok(sd / mean > 0.35, `gap spread ${(sd / mean).toFixed(2)} is too even`);
    // A steady climb still prints some downticks.
    assert.ok(
      changes.some((i) => bids[i] < bids[i - 1]),
      'no pullbacks',
    );
    // Keyframes are still met.
    assert.equal(bids[0], 64_000);
    assert.equal(bids.at(-1), 64_400);
  });

  test('ticks are deterministic, independent of the noise path, and meanMs 0 moves every step', () => {
    const script = { ...base(), stepMs: 50, noise: { bps: 0, seed: 5 } };
    assert.deepEqual(compileTape(parseTapeScript(script)).bids, compileTape(parseTapeScript(script)).bids);
    const smooth = compileTape(parseTapeScript({ ...script, ticks: { meanMs: 0, reversal: 0 } })).bids;
    const raw = rawPath(parseTapeScript(script)).map((p) => snap(p - 0.5, 1, 0));
    assert.deepEqual(smooth, raw);
  });

  test('a script tick overrides the inferred one', () => {
    assert.equal(compileTape(parseTapeScript({ ...base(), tick: 0.5 })).tick, 0.5);
  });

  test('handles adjacent same-step keyframes, extreme prices and non-finite inputs without NaN or RangeError', () => {
    assert.equal(easeAt('linear', Number.NaN), 0);
    assert.equal(easeAt('ease', Number.NaN), 0);
    assert.equal(easeAt('spring', Number.NaN), 0);
    assert.equal(tickDecimals(0), 0);
    assert.equal(tickDecimals(1e-200), 100);
    assert.equal(snap(100, 1e-105, 105), 100);
    assert.throws(() => hlTick(Number.POSITIVE_INFINITY), /positive/);
    assert.throws(() => parseTapeScript({ ...base(), tick: 1e-200 }), /tick/);
    const sameStep = compileTape(
      parseTapeScript({
        ...base(),
        durationMs: 1_000,
        stepMs: 50,
        path: [{ t: 0, p: 100 }, { t: 1, p: 200 }, { t: 1_000, p: 300 }],
        events: [],
      }),
    );
    assert.ok(sameStep.bids.every(Number.isFinite));
    const huge = compileTape(
      parseTapeScript({
        ...base(),
        durationMs: 1_000,
        stepMs: 50,
        noise: { bps: 50, seed: 1 },
        path: [{ t: 0, p: 1e308 }, { t: 1_000, p: 1e308 }],
        events: [],
      }),
    );
    assert.ok(huge.bids.every(Number.isFinite));
  });
});

describe('installTape', () => {
  /** Minimal browser-like WebSocket: listeners, send log, and a way to push server frames. */
  class FakeSocket extends EventTarget {
    static OPEN = 1;
    /** @type {FakeSocket[]} */
    static instances = [];
    constructor(url) {
      super();
      this.url = url;
      this.readyState = 1;
      /** @type {string[]} */
      this.sent = [];
      FakeSocket.instances.push(this);
    }
    send(data) {
      this.sent.push(data);
    }
    /** @param {unknown} msg */
    serverSends(msg) {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(msg) }));
    }
  }

  const saved = { WebSocket: globalThis.WebSocket, fetch: globalThis.fetch };
  afterEach(() => {
    /** @type {any} */ (globalThis).__tape?.stop();
    delete (/** @type {any} */ (globalThis).__tape);
    globalThis.WebSocket = saved.WebSocket;
    globalThis.fetch = saved.fetch;
    FakeSocket.instances = [];
  });

  /** @param {(input: any, init: any) => Promise<Response>} [fetchImpl] */
  function install(fetchImpl) {
    globalThis.WebSocket = /** @type {any} */ (FakeSocket);
    globalThis.fetch = /** @type {any} */ (fetchImpl ?? (async () => new Response('{}')));
    const tape = compileTape(parseTapeScript({ ...base(), noise: { bps: 0, seed: 1 }, ticks: { meanMs: 0 } }));
    installTape({ ...tape, hosts: ['api.hyperliquid.xyz'], idleBps: 0 });
    return /** @type {any} */ (globalThis).__tape;
  }

  /** @param {any} ws */
  function received(ws) {
    /** @type {any[]} */
    const frames = [];
    ws.addEventListener('message', (/** @type {MessageEvent} */ event) => frames.push(JSON.parse(event.data)));
    return frames;
  }

  test('leaves other hosts untouched', () => {
    install();
    const ws = new WebSocket('wss://tapsiren-trend.fly.dev/ws');
    const frames = received(ws);
    /** @type {any} */ (FakeSocket.instances[0]).serverSends({ channel: 'bbo', data: { coin: 'BTC', bbo: [] } });
    assert.equal(frames.length, 1);
    assert.ok(ws instanceof WebSocket);
  });

  test('rewrites the coin in allMids and drops its real bbo frames', () => {
    const tape = install();
    const ws = new WebSocket('wss://api.hyperliquid.xyz/ws');
    const frames = received(ws);
    const server = FakeSocket.instances[0];
    server.serverSends({ channel: 'allMids', data: { mids: { BTC: '60984.5', ETH: '1872.15' } } });
    server.serverSends({
      channel: 'bbo',
      data: {
        coin: 'BTC',
        time: 1,
        bbo: [
          { px: '60984', sz: '1', n: 1 },
          { px: '60985', sz: '1', n: 1 },
        ],
      },
    });
    server.serverSends({ channel: 'bbo', data: { coin: 'ETH', time: 1, bbo: [] } });
    assert.equal(frames.length, 2);
    assert.deepEqual(frames[0].data.mids, { BTC: tape.mid().toFixed(1), ETH: '1872.15' });
    assert.equal(frames[0].data.mids.BTC, '64000.5');
    assert.equal(frames[1].data.coin, 'ETH');
  });

  test('replaces l2Book snapshots with a ladder around the tape', () => {
    install();
    const ws = new WebSocket('wss://api.hyperliquid.xyz/ws');
    const frames = received(ws);
    FakeSocket.instances[0].serverSends({
      channel: 'l2Book',
      data: { coin: 'BTC', time: 1, levels: [[{ px: '60973.0' }], [{ px: '60974.0' }]] },
    });
    const [bids, asks] = frames[0].data.levels;
    assert.equal(bids[0].px, '64000');
    assert.equal(asks[0].px, '64001');
    assert.equal(bids.length, 20);
  });

  test('emits synthetic bbo frames to sockets subscribed to the coin', (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const tape = install();
    try {
      const ws = new WebSocket('wss://api.hyperliquid.xyz/ws');
      const frames = received(ws);
      ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'bbo', coin: 'BTC' } }));
      assert.equal(FakeSocket.instances[0].sent.length, 1, 'the subscription still reaches the server');
      t.mock.timers.tick(450);
      const bbo = frames.filter((f) => f.channel === 'bbo');
      assert.ok(bbo.length >= 2, `got ${bbo.length} bbo frames`);
      assert.deepEqual(
        bbo[0].data.bbo.map((/** @type {any} */ l) => l.px),
        ['64000', '64001'],
      );
      ws.send(JSON.stringify({ method: 'unsubscribe', subscription: { type: 'bbo', coin: 'BTC' } }));
      const before = frames.length;
      t.mock.timers.tick(450);
      assert.equal(frames.length, before);
    } finally {
      tape.stop();
    }
  });

  test('onmessage handlers receive rewritten frames too', () => {
    install();
    const ws = new WebSocket('wss://api.hyperliquid.xyz/ws');
    /** @type {any[]} */
    const seen = [];
    ws.onmessage = (event) => seen.push(JSON.parse(event.data));
    FakeSocket.instances[0].serverSends({ channel: 'allMids', data: { mids: { BTC: '1' } } });
    assert.equal(seen[0].data.mids.BTC, '64000.5');
  });

  test('rewrites WS post info responses by request id', () => {
    install();
    const ws = new WebSocket('wss://api.hyperliquid.xyz/ws');
    const frames = received(ws);
    ws.send(JSON.stringify({ method: 'post', id: 7, request: { type: 'info', payload: { type: 'allMids' } } }));
    FakeSocket.instances[0].serverSends({
      channel: 'post',
      data: { id: 7, response: { type: 'info', payload: { type: 'allMids', data: { BTC: '1', ETH: '2' } } } },
    });
    assert.deepEqual(frames[0].data.response.payload.data, { BTC: '64000.5', ETH: '2' });
  });

  test('rewrites HTTP info: allMids, candles rescaled onto the tape, asset contexts', async () => {
    const replies = {
      allMids: { BTC: '60000.5', ETH: '1872' },
      candleSnapshot: [
        { t: 1, o: '30000', h: '30500', l: '29500', c: '30000' },
        { t: 2, o: '30000', h: '32500', l: '29900', c: '32000.25' },
      ],
      metaAndAssetCtxs: [{ universe: [{ name: 'ETH' }, { name: 'BTC' }] }, [{ markPx: '1872' }, { markPx: '60000', funding: '0.0001' }]],
    };
    install(
      async (_url, init) =>
        new Response(JSON.stringify(/** @type {any} */ (replies)[JSON.parse(init.body).type]), { headers: { 'content-length': '999' } }),
    );
    const post = async (payload) =>
      (await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', body: JSON.stringify(payload) })).json();
    assert.deepEqual(await post({ type: 'allMids' }), { BTC: '64000.5', ETH: '1872' });
    const candles = await post({ type: 'candleSnapshot', req: { coin: 'BTC', interval: '1m' } });
    assert.equal(candles[1].c, '64001'); // the tape mid 64000.5, snapped to the 1-dollar grid
    assert.equal(candles[0].c, '60000');
    const [, ctxs] = await post({ type: 'metaAndAssetCtxs' });
    assert.deepEqual(ctxs[1], { markPx: '64000.5', midPx: '64000.5', oraclePx: '64000.5', funding: '0.0001' });
    assert.equal(ctxs[0].markPx, '1872');
    assert.deepEqual(await post({ type: 'candleSnapshot', req: { coin: 'ETH' } }), replies.candleSnapshot);
  });

  test('start() plays the compiled path and returns a wall-clock stamp once', (t) => {
    let now = 1_000;
    t.mock.method(performance, 'now', () => now);
    t.mock.method(Date, 'now', () => 1_700_000_000_000);
    const tape = install();
    assert.equal(tape.startedAt, null);
    const wall = tape.start();
    assert.equal(wall, 1_700_000_000_000);
    assert.equal(tape.start(), null);
    now += 450;
    // Four steps into an eased climb from 64000 toward 64500: above the start, far below the top.
    assert.ok(tape.mid() > 64_000.5 && tape.mid() < 64_100, `mid ${tape.mid()}`);
  });
});

describe('concatList', () => {
  test('starts on the newest pre-roll frame and gives the last frame the remaining time', () => {
    const list = concatList(
      [
        { file: 'a.jpg', ts: 9.9 },
        { file: 'b.jpg', ts: 9.95 },
        { file: 'c.jpg', ts: 10.03 },
        { file: 'd.jpg', ts: 10.08 },
        { file: 'e.jpg', ts: 12 },
      ],
      10,
      10.5,
    );
    assert.equal(
      list,
      [
        'ffconcat version 1.0',
        "file 'b.jpg'",
        'duration 0.030000',
        "file 'c.jpg'",
        'duration 0.050000',
        "file 'd.jpg'",
        'duration 0.420000',
        "file 'd.jpg'",
        '',
      ].join('\n'),
    );
  });

  test('refuses an empty window', () => {
    assert.throws(() => concatList([{ file: 'a.jpg', ts: 20 }], 10, 11), /no frames/);
  });
});

describe('installAudioTap', () => {
  /** A Web Audio stand-in: nodes record their outgoing edges. */
  class FakeAudioNode {
    constructor(context) {
      this.context = context;
      /** @type {Set<any>} */
      this.edges = new Set();
    }
    connect(target) {
      this.edges.add(target);
      return target;
    }
    disconnect(target) {
      if (target === undefined) this.edges.clear();
      else this.edges.delete(target);
    }
  }
  class FakeDestination extends FakeAudioNode {}
  class FakeStreamDestination extends FakeAudioNode {
    stream = { id: 'tap' };
  }
  class FakeContext {
    destination = new FakeDestination(this);
    createMediaStreamDestination() {
      return new FakeStreamDestination(this);
    }
  }
  class FakeRecorder extends EventTarget {
    /** @type {FakeRecorder[]} */
    static made = [];
    static isTypeSupported = (type) => type === 'audio/webm;codecs=opus';
    constructor(stream, options) {
      super();
      this.stream = stream;
      this.options = options;
      this.state = 'inactive';
      /** @type {((event: { data: Blob }) => void) | null} */
      this.ondataavailable = null;
      FakeRecorder.made.push(this);
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3])]) });
      this.dispatchEvent(new Event('stop'));
    }
  }

  const keys = ['AudioNode', 'AudioDestinationNode', 'MediaRecorder', '__tapeAudio'];
  /** @type {Record<string, unknown>} */
  const saved = {};
  afterEach(() => {
    for (const key of keys) {
      if (saved[key] === undefined) delete /** @type {any} */ (globalThis)[key];
      else /** @type {any} */ (globalThis)[key] = saved[key];
    }
    FakeRecorder.made = [];
  });

  function install() {
    for (const key of keys) saved[key] = /** @type {any} */ (globalThis)[key];
    Object.assign(globalThis, { AudioNode: FakeAudioNode, AudioDestinationNode: FakeDestination, MediaRecorder: FakeRecorder });
    installAudioTap();
    return /** @type {any} */ (globalThis).__tapeAudio;
  }

  test('duplicates speaker connections into one recorded stream, leaving other edges alone', async (t) => {
    t.mock.method(performance, 'now', () => 1_000);
    const tape = install();
    const ctx = new FakeContext();
    const gain = new FakeAudioNode(ctx);
    const filter = new FakeAudioNode(ctx);
    filter.connect(gain);
    assert.equal(filter.edges.size, 1, 'node-to-node edges are not tapped');
    gain.connect(ctx.destination);
    assert.equal(gain.edges.size, 2);
    const [, tap] = [...gain.edges];
    assert.ok(tap instanceof FakeStreamDestination);

    tape.start();
    assert.equal(FakeRecorder.made.length, 1);
    assert.equal(FakeRecorder.made[0].stream, tap.stream);
    assert.equal(FakeRecorder.made[0].options.mimeType, 'audio/webm;codecs=opus');

    gain.disconnect(ctx.destination);
    assert.equal(gain.edges.size, 0, 'disconnecting the speakers also drops the tap');

    const result = await tape.stop();
    assert.equal(result.base64, Buffer.from([1, 2, 3]).toString('base64'));
    assert.equal(result.contexts, 1);
    assert.equal(result.offsetMs, 0);
  });

  test('a context that first sounds after start() records with an offset', async (t) => {
    let now = 1_000;
    t.mock.method(performance, 'now', () => now);
    const tape = install();
    tape.start();
    assert.equal(FakeRecorder.made.length, 0, 'nothing to record yet');
    now += 60;
    const ctx = new FakeContext();
    new FakeAudioNode(ctx).connect(ctx.destination);
    assert.equal(FakeRecorder.made.length, 1);
    const result = await tape.stop();
    assert.equal(result.offsetMs, 60);
  });

  test('stop() without any audio returns null', async () => {
    const tape = install();
    tape.start();
    assert.equal(await tape.stop(), null);
  });
});

describe('muxArgs', () => {
  const base = { listPath: 'f.ffconcat', offsetMs: 0, durationSec: 7.5, fps: 30, width: 1080, height: 1920, out: 'o.mp4' };
  const after = (args, flag) => args[args.indexOf(flag) + 1];

  test('page audio becomes AAC-LC, delayed to the tape start and cut to the video', () => {
    const args = muxArgs({ ...base, audioPath: 'a.webm', offsetMs: 412.6, withAudio: true });
    assert.deepEqual(
      args.filter((a, i) => args[i - 1] === '-i'),
      ['f.ffconcat', 'a.webm'],
    );
    assert.equal(after(args, '-c:a'), 'aac');
    assert.equal(after(args, '-profile:a'), 'aac_low');
    assert.equal(after(args, '-af'), 'adelay=413:all=1,apad,aresample=48000');
    assert.equal(after(args, '-t'), '7.500');
  });

  test('a page that played nothing still gets a silent AAC track', () => {
    const args = muxArgs({ ...base, audioPath: null, withAudio: true });
    assert.equal(after(args, '-i'), 'f.ffconcat');
    assert.ok(args.includes('anullsrc=r=48000:cl=stereo'));
    assert.equal(after(args, '-af'), 'apad,aresample=48000');
  });

  test('--no-audio drops the track', () => {
    const args = muxArgs({ ...base, audioPath: null, withAudio: false });
    assert.ok(args.includes('-an'));
    assert.ok(!args.includes('-c:a'));
  });
});
