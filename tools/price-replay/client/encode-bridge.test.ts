/** Exercise the bridge protocol with a stub encoder. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_HOST_ORIGINS, BASE64_CHUNK_CHARS, base64Encode, installEncodeBridge } from './encode-bridge';

type ParentPost = { message: Record<string, unknown>; targetOrigin: string; transfer?: unknown[] };
type BridgeMessage = Record<string, unknown> & { type: string };

function makeEnv(opts: { embed?: boolean; referrer?: string; native?: boolean } = {}) {
  const messageListeners: Array<(event: { origin: string; data: unknown }) => void> = [];
  const parentPosts: ParentPost[] = [];
  const nativePosts: string[] = [];
  const fakeWindow = {
    addEventListener: (type: string, listener: (event: { origin: string; data: unknown }) => void) => {
      if (type === 'message') messageListeners.push(listener);
    },
    parent: {
      postMessage: (message: Record<string, unknown>, targetOrigin: string, transfer?: unknown[]) => {
        parentPosts.push({ message, targetOrigin, transfer });
      },
    },
    ...(opts.native === true ? { ReactNativeWebView: { postMessage: (m: string) => nativePosts.push(m) } } : {}),
  };
  const fakeDocument = {
    body: { dataset: (opts.embed === true ? { embed: '1' } : {}) as DOMStringMap },
    referrer: opts.referrer ?? 'https://bloxwap.com/share-sheet',
  };
  (globalThis as Record<string, unknown>).window = fakeWindow;
  (globalThis as Record<string, unknown>).document = fakeDocument;
  return {
    emit: (origin: string, data: unknown) => {
      for (const listener of messageListeners) listener({ origin, data });
    },
    parentPosts,
    nativeMessages: (): BridgeMessage[] => nativePosts.map((m) => JSON.parse(m) as BridgeMessage),
    listenerCount: () => messageListeners.length,
    globalEncode: () => (fakeWindow as { __bloxwapEncode?: () => void }).__bloxwapEncode,
  };
}

function sampleBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) bytes[i] = (i * 31 + 7) & 0xff;
  return bytes;
}

/** Return fresh progress objects so mutation cannot affect later events. */
function makeJob(bytes: Uint8Array, progress: number[] = [0, 50, 100]) {
  return vi.fn(async (onProgress: (pct: number) => void): Promise<ArrayBuffer> => {
    for (const pct of progress) onProgress(pct);
    return bytes.slice(0).buffer;
  });
}

/** Use atob because the client tsconfig does not provide Buffer. */
function decodeBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Drain the bridge's microtask chain without real macrotask timer delays. */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

describe('installEncodeBridge', () => {
  afterEach(() => vi.restoreAllMocks());
  it('installs nothing outside embed mode', () => {
    const env = makeEnv({ embed: false, native: true });
    installEncodeBridge(() => makeJob(sampleBytes(8)));
    expect(env.listenerCount()).toBe(0);
    expect(env.globalEncode()).toBeUndefined();
  });

  it('answers an error when the replay data is not ready', async () => {
    const env = makeEnv({ embed: true, native: true });
    installEncodeBridge(() => null);
    env.globalEncode()!();
    await flush();
    expect(env.nativeMessages()).toEqual([{ type: 'bloxwap-video-error' }]);
  });

  it('streams rounded/clamped progress, aligned chunks, and done in order on the native channel', async () => {
    expect(BASE64_CHUNK_CHARS % 4).toBe(0);
    const env = makeEnv({ embed: true, native: true });
    const bytes = sampleBytes(200_000); // 266,668 base64 chars → 2 chunks
    const job = makeJob(bytes, [0, 33.6, 140]);
    installEncodeBridge(() => job);

    env.emit('https://bloxwap.com', { type: 'bloxwap-video-encode' });
    await flush();

    expect(job).toHaveBeenCalledTimes(1);
    const messages = env.nativeMessages();
    expect(messages.slice(0, 3)).toEqual([
      { type: 'bloxwap-video-progress', pct: 0 },
      { type: 'bloxwap-video-progress', pct: 34 },
      { type: 'bloxwap-video-progress', pct: 100 },
    ]);
    const chunks = messages.slice(3, -1);
    expect(messages[messages.length - 1]).toEqual({ type: 'bloxwap-video-done' });
    expect(chunks).toHaveLength(2);
    chunks.forEach((chunk, i) => {
      expect(chunk.type).toBe('bloxwap-video-chunk');
      expect(chunk.i).toBe(i);
      expect(chunk.n).toBe(2);
      expect((chunk.data as string).length).toBeLessThanOrEqual(BASE64_CHUNK_CHARS);
    });
    const reassembled = decodeBase64(chunks.map((c) => c.data as string).join(''));
    expect(reassembled).toEqual(bytes);
  });

  it('rejects encode requests from non-allowed origins', async () => {
    const env = makeEnv({ embed: true });
    const job = makeJob(sampleBytes(8));
    installEncodeBridge(() => job);

    env.emit('https://evil.example', { type: 'bloxwap-video-encode' });
    env.emit('null', { type: 'bloxwap-video-encode' }); // opaque origins serialize as "null"
    env.emit('https://bloxwap.com.evil.example', { type: 'bloxwap-video-encode' });
    await flush();
    expect(job).not.toHaveBeenCalled();
    expect(env.parentPosts).toHaveLength(0);

    for (const origin of ALLOWED_HOST_ORIGINS) {
      env.emit(origin, { type: 'bloxwap-video-encode' });
    }
    await flush();
    expect(job).toHaveBeenCalledTimes(1); // Concurrent requests share one job.
  });

  it('ignores non-encode messages from allowed origins', async () => {
    const env = makeEnv({ embed: true });
    const job = makeJob(sampleBytes(8));
    installEncodeBridge(() => job);
    env.emit('https://bloxwap.com', { type: 'something-else' });
    env.emit('https://bloxwap.com', 'bloxwap-video-encode');
    env.emit('https://bloxwap.com', null);
    await flush();
    expect(job).not.toHaveBeenCalled();
  });

  it('runs a single flight for concurrent requests', async () => {
    const env = makeEnv({ embed: true });
    let resolveJob!: (buffer: ArrayBuffer) => void;
    const job = vi.fn(
      (onProgress: (pct: number) => void) =>
        new Promise<ArrayBuffer>((resolve) => {
          onProgress(10);
          resolveJob = resolve;
        }),
    );
    installEncodeBridge(() => job);

    env.emit('https://bloxwap.com', { type: 'bloxwap-video-encode' });
    env.globalEncode()!(); // a duplicate mid-flight must not restart the encode
    await flush();
    expect(job).toHaveBeenCalledTimes(1);

    resolveJob(sampleBytes(16).slice(0).buffer);
    await flush();
    const mp4Posts = env.parentPosts.filter((p) => p.message.type === 'bloxwap-video-mp4');
    expect(mp4Posts).toHaveLength(1); // same channel asked twice → one delivery
    expect(env.parentPosts[0].message).toEqual({ type: 'bloxwap-video-progress', pct: 10 });
  });

  it('serves repeat requests from the cache without re-encoding', async () => {
    const env = makeEnv({ embed: true, referrer: 'https://devnet.bloxwap.com/sheet' });
    const bytes = sampleBytes(64);
    const job = makeJob(bytes);
    installEncodeBridge(() => job);

    env.emit('https://devnet.bloxwap.com', { type: 'bloxwap-video-encode' });
    await flush();
    env.emit('https://devnet.bloxwap.com', { type: 'bloxwap-video-encode' });
    await flush();

    expect(job).toHaveBeenCalledTimes(1);
    const mp4Posts = env.parentPosts.filter((p) => p.message.type === 'bloxwap-video-mp4');
    expect(mp4Posts).toHaveLength(2);
    for (const post of mp4Posts) {
      expect(post.targetOrigin).toBe('https://devnet.bloxwap.com');
      expect(post.transfer).toEqual([post.message.buffer]);
      expect(new Uint8Array(post.message.buffer as ArrayBuffer)).toEqual(bytes);
    }
    // Each send transfers a fresh copy, so the cache survives.
    expect(mp4Posts[0].message.buffer).not.toBe(mp4Posts[1].message.buffer);
  });

  it('never posts to a parent whose referrer is not an allowed origin', async () => {
    const env = makeEnv({ embed: true, referrer: 'https://evil.example/frame' });
    const job = makeJob(sampleBytes(8));
    installEncodeBridge(() => job);
    // The request passes the origin check; the send is what must be suppressed.
    env.emit('https://bloxwap.com', { type: 'bloxwap-video-encode' });
    await flush();
    expect(job).toHaveBeenCalledTimes(1);
    expect(env.parentPosts).toHaveLength(0);
  });

  it('reports encode failure as an error on the requesting channel', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const env = makeEnv({ embed: true });
    installEncodeBridge(() => async () => {
      throw new Error('no encoder');
    });
    env.emit('https://bloxwap.com', { type: 'bloxwap-video-encode' });
    await flush();
    expect(env.parentPosts.map((p) => p.message)).toEqual([{ type: 'bloxwap-video-error' }]);
  });

  it('reports a synchronously-throwing job as an error, not a crash', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const env = makeEnv({ embed: true, native: true });
    installEncodeBridge(() => () => {
      throw new Error('sync boom');
    });
    env.globalEncode()!();
    await flush();
    expect(env.nativeMessages()).toEqual([{ type: 'bloxwap-video-error' }]);
  });
});

describe('base64Encode', () => {
  it('matches the RFC 4648 test vectors', () => {
    const text = new TextEncoder();
    const vectors: Array<[string, string]> = [
      ['', ''],
      ['f', 'Zg=='],
      ['fo', 'Zm8='],
      ['foo', 'Zm9v'],
      ['foob', 'Zm9vYg=='],
      ['fooba', 'Zm9vYmE='],
      ['foobar', 'Zm9vYmFy'],
    ];
    for (const [input, expected] of vectors) {
      expect(base64Encode(text.encode(input)), JSON.stringify(input)).toBe(expected);
    }
  });

  it('round-trips across every tail length', () => {
    for (const length of [0, 1, 2, 3, 4, 5, 6, 7, 1024]) {
      const bytes = sampleBytes(length);
      expect(decodeBase64(base64Encode(bytes)), `length ${length}`).toEqual(bytes);
    }
  });
});
