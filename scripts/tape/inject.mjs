// installTape runs inside the page, before any app code, through Playwright's addInitScript. It is
// serialized with Function.prototype.toString, so it must stay self-contained: no imports and no
// references to anything outside its own body.
//
// It leaves the real Hyperliquid connections in place and rewrites only what concerns the taped
// coin. Every other market, the signal stream and the app itself behave as they do for any visitor.
//   WebSocket  allMids (the coin's mid), bbo (real frames dropped, synthetic ones sent every step),
//              l2Book (synthetic ladder), trades / activeAssetCtx / candle (prices moved onto the
//              tape), post responses (same rules as HTTP info)
//   fetch      POST /info: allMids, l2Book, candleSnapshot, metaAndAssetCtxs
//
// Before window.__tape.start() the price idles around the first keyframe. start() plays the
// compiled bids in real time, then holds the last one.

/**
 * @typedef {import('./compile.mjs').CompiledTape & { hosts: string[], idleBps: number }} TapeConfig
 */

/** @param {TapeConfig} cfg */
export function installTape(cfg) {
  const g = /** @type {any} */ (globalThis);
  if (g.__tape) return;
  const { coin, stepMs, tick, decimals, bids, hosts, idleBps } = cfg;
  const FAST = ['bbo', 'l2Book', 'trades', 'activeAssetCtx', 'candle'];

  // ---- price clock -------------------------------------------------------------------------
  let seed = 0x9e3779b9;
  const uniform = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed + 0.5) / 4294967296;
  };
  const gaussian = () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
  const base = bids[0];
  let idleDev = 0; // price units, mean-reverting around the first keyframe while idle
  let startedAt = /** @type {number | null} */ (null);
  let carry = 0; // idle deviation at start(), faded out so the line does not jump

  const snap = (p) => Number((Math.round(p / tick) * tick).toFixed(decimals));
  const fmt = (p) => snap(p).toFixed(decimals);
  const currentBid = () => {
    if (startedAt === null) return snap(base + idleDev);
    const elapsed = performance.now() - startedAt;
    const index = Math.min(bids.length - 1, Math.max(0, Math.floor(elapsed / stepMs)));
    return snap(bids[index] + carry * Math.exp(-elapsed / 400));
  };
  const mid = () => currentBid() + tick / 2;
  // One more decimal than the book: a mid sits between two ticks.
  const midStr = () => mid().toFixed(decimals + 1);

  // ---- synthetic frames ----------------------------------------------------------------------
  const level = (px, i, k) => ({
    px: fmt(px),
    sz: (((i * 7919 + k * 104729) % 997) / 100 + 0.05).toFixed(5),
    n: 1 + ((i * 3 + k) % 9),
  });
  const book = () => {
    const bid = currentBid();
    const levels = [[], []];
    for (let i = 0; i < 20; i += 1) {
      levels[0].push(level(bid - i * tick, i, 1));
      levels[1].push(level(bid + (i + 1) * tick, i, 2));
    }
    return { coin, time: Date.now(), levels };
  };
  const bbo = () => {
    const bid = currentBid();
    return { coin, time: Date.now(), bbo: [level(bid, 0, 1), level(bid + tick, 0, 2)] };
  };
  const scaleCandle = (candle, factor) => {
    if (!candle || typeof candle !== 'object' || !Number.isFinite(factor)) return candle;
    const out = { ...candle };
    for (const key of ['o', 'h', 'l', 'c']) {
      if (Object.hasOwn(out, key)) {
        const scaled = Number(out[key]) * factor;
        if (Number.isFinite(scaled)) out[key] = fmt(scaled);
      }
    }
    return out;
  };
  const withCtxMid = (ctx) => ({ ...ctx, markPx: midStr(), midPx: midStr(), oraclePx: midStr() });

  /** Rewrite an info response (HTTP or WS post) for the coin. Returns the same object otherwise. */
  const rewriteInfo = (payload, data) => {
    if (!payload || typeof payload !== 'object' || data == null) return data;
    switch (payload.type) {
      case 'allMids':
        return data && typeof data === 'object' && Object.hasOwn(data, coin) ? { ...data, [coin]: midStr() } : data;
      case 'l2Book':
        return payload.coin === coin ? book() : data;
      case 'candleSnapshot': {
        if (payload.req?.coin !== coin || !Array.isArray(data) || data.length === 0) return data;
        // Keep the real candles' shape, rescaled so the last close meets the tape.
        const last = data[data.length - 1];
        const factor = last && typeof last === 'object' ? mid() / Number(last.c) : NaN;
        return Number.isFinite(factor) ? data.map((candle) => scaleCandle(candle, factor)) : data;
      }
      case 'metaAndAssetCtxs': {
        if (!Array.isArray(data) || data.length < 2) return data;
        const index = data[0]?.universe?.findIndex?.((asset) => asset && asset.name === coin) ?? -1;
        if (index < 0 || !data[1]?.[index] || typeof data[1][index] !== 'object') return data;
        const ctxs = data[1].slice();
        ctxs[index] = withCtxMid(ctxs[index]);
        return [data[0], ctxs];
      }
      default:
        return data;
    }
  };

  // ---- WebSocket -----------------------------------------------------------------------------
  const isHl = (url) => {
    try {
      return hosts.includes(new URL(String(url)).hostname);
    } catch {
      return false;
    }
  };
  /** @type {Set<any>} */
  const sockets = new Set();
  const NativeWebSocket = g.WebSocket;

  const deliver = (state, data) => {
    const event = new MessageEvent('message', { data });
    for (const [listener, once] of [...state.listeners]) {
      if (once) state.listeners.delete(listener);
      try {
        if (typeof listener === 'function') listener.call(state.ws, event);
        else listener.handleEvent(event);
      } catch (error) {
        setTimeout(() => {
          throw error;
        });
      }
    }
    if (typeof state.onmessage === 'function') state.onmessage.call(state.ws, event);
  };

  /** Returns the frame to deliver, or null to drop it. */
  const rewriteFrame = (state, raw) => {
    if (typeof raw !== 'string' || !raw.includes(coin)) return raw;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return raw;
    }
    const data = msg?.data;
    switch (msg?.channel) {
      case 'allMids':
        if (data?.mids && typeof data.mids === 'object' && Object.hasOwn(data.mids, coin)) data.mids[coin] = midStr();
        break;
      case 'bbo':
        if (data?.coin === coin) return null;
        break;
      case 'l2Book':
        if (data?.coin === coin) msg.data = book();
        break;
      case 'trades':
        if (Array.isArray(data)) msg.data = data.map((t) => (t && typeof t === 'object' && t.coin === coin ? { ...t, px: t.side === 'B' ? fmt(currentBid() + tick) : fmt(currentBid()) } : t));
        break;
      case 'activeAssetCtx':
        if (data?.coin === coin && data.ctx && typeof data.ctx === 'object') msg.data = { ...data, ctx: withCtxMid(data.ctx) };
        break;
      case 'candle': {
        if (data?.s === coin) {
          const factor = mid() / Number(data.c);
          if (Number.isFinite(factor)) msg.data = scaleCandle(data, factor);
        }
        break;
      }
      case 'post': {
        const payload = state.posts.get(data?.id);
        state.posts.delete(data?.id);
        const response = data?.response;
        if (payload && response?.type === 'info' && response.payload) {
          response.payload = { ...response.payload, data: rewriteInfo(payload, response.payload.data) };
        }
        break;
      }
      default:
        return raw;
    }
    return JSON.stringify(msg);
  };

  const trackOutgoing = (state, raw) => {
    if (typeof raw !== 'string') return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const sub = msg?.subscription;
    if ((msg?.method === 'subscribe' || msg?.method === 'unsubscribe') && sub && FAST.includes(sub.type) && sub.coin === coin) {
      const count = (state.interest.get(sub.type) ?? 0) + (msg.method === 'subscribe' ? 1 : -1);
      if (count > 0) state.interest.set(sub.type, count);
      else state.interest.delete(sub.type);
    }
    if (msg?.method === 'post' && msg.request?.type === 'info') state.posts.set(msg.id, msg.request.payload);
  };

  const wire = (ws) => {
    const state = { ws, listeners: new Map(), onmessage: null, interest: new Map(), posts: new Map() };
    const nativeAdd = ws.addEventListener.bind(ws);
    const nativeRemove = ws.removeEventListener.bind(ws);
    const nativeSend = ws.send.bind(ws);
    ws.addEventListener = (type, listener, options) => {
      if (type !== 'message') return nativeAdd(type, listener, options);
      if (listener) state.listeners.set(listener, typeof options === 'object' && !!options?.once);
    };
    ws.removeEventListener = (type, listener, options) => {
      if (type !== 'message') return nativeRemove(type, listener, options);
      state.listeners.delete(listener);
    };
    Object.defineProperty(ws, 'onmessage', {
      configurable: true,
      get: () => state.onmessage,
      set: (handler) => {
        state.onmessage = handler;
      },
    });
    ws.send = (raw) => {
      trackOutgoing(state, raw);
      return nativeSend(raw);
    };
    nativeAdd('message', (event) => {
      const out = rewriteFrame(state, event.data);
      if (out !== null) deliver(state, out);
    });
    nativeAdd('close', () => sockets.delete(state));
    sockets.add(state);
  };

  function TapeWebSocket(url, protocols) {
    const ws = protocols === undefined ? new NativeWebSocket(url) : new NativeWebSocket(url, protocols);
    if (isHl(url)) wire(ws);
    return ws;
  }
  TapeWebSocket.prototype = NativeWebSocket.prototype;
  for (const key of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) TapeWebSocket[key] = NativeWebSocket[key];
  g.WebSocket = TapeWebSocket;

  // ---- fetch ---------------------------------------------------------------------------------
  const nativeFetch = g.fetch.bind(g);
  g.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    const body = init?.body;
    let payload = null;
    if (typeof body === 'string' && isHl(url) && new URL(url).pathname === '/info') {
      try {
        payload = JSON.parse(body);
      } catch {
        payload = null;
      }
    }
    const response = await nativeFetch(input, init);
    if (!payload || !response.ok) return response;
    const data = await response.clone().json().catch(() => undefined);
    if (data === undefined) return response;
    const rewritten = rewriteInfo(payload, data);
    if (rewritten === data) return response;
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(JSON.stringify(rewritten), { status: response.status, statusText: response.statusText, headers });
  };

  // ---- emitter -------------------------------------------------------------------------------
  const emitter = setInterval(() => {
    if (startedAt === null) {
      // Ornstein–Uhlenbeck: wanders by about idleBps and keeps returning to the first keyframe.
      idleDev = idleDev * 0.9 + gaussian() * base * (idleBps / 10_000) * 0.45;
    }
    for (const state of sockets) {
      if (state.ws.readyState !== 1) continue;
      if (state.interest.has('bbo')) deliver(state, JSON.stringify({ channel: 'bbo', data: bbo() }));
      if (state.interest.has('l2Book')) deliver(state, JSON.stringify({ channel: 'l2Book', data: book() }));
    }
  }, stepMs);

  g.__tape = {
    coin,
    /** Begin the scripted path. Returns the wall-clock start in ms for the recorder's trim. */
    start() {
      if (startedAt !== null) return null;
      carry = idleDev;
      startedAt = performance.now();
      return Date.now();
    },
    mid,
    /** Stop emitting synthetic frames (tests; the page never needs it). */
    stop() {
      clearInterval(emitter);
    },
    get startedAt() {
      return startedAt;
    },
  };
}
