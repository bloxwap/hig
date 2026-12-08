/**
 * Embed export protocol: allowed-origin messages request bloxwap-video-encode; native hosts
 * call window.__bloxwapEncode(). Iframes receive a transferred MP4 buffer and native hosts
 * receive JSON base64 chunks followed by done. Concurrent requests share one job; completed
 * bytes are cached.
 */

declare global {
  interface Window {
    /** Injected-call entrypoint for React Native WebView hosts. */
    __bloxwapEncode?: () => void;
    /** Native WebView message bridge, when injected by the host. */
    ReactNativeWebView?: { postMessage(message: string): void };
  }
}

/** Second lock after CSP frame-ancestors; keep in sync with src/security.ts. */
export const ALLOWED_HOST_ORIGINS: readonly string[] = [
  'https://bloxwap.com',
  'https://devnet.bloxwap.com',
  'https://bloxwap.app',
  'https://devnet.bloxwap.app',
];

/** Max base64 chars per chunk message; a multiple of 4 so chunks split on whole 3-byte groups. */
export const BASE64_CHUNK_CHARS = 256 * 1024;

/** Supply finite progress values; the bridge rounds and clamps them to 0–100. */
export type EncodeJob = (onProgress: (pct: number) => void) => Promise<ArrayBuffer>;

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Encode bytes directly to padded base64 without spreading a large array into a function call. */
export function base64Encode(bytes: Uint8Array): string {
  const parts: string[] = [];
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    parts.push(B64_ALPHABET[(n >> 18) & 63] + B64_ALPHABET[(n >> 12) & 63] + B64_ALPHABET[(n >> 6) & 63] + B64_ALPHABET[n & 63]);
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    parts.push(B64_ALPHABET[(n >> 18) & 63] + B64_ALPHABET[(n >> 12) & 63] + '==');
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    parts.push(B64_ALPHABET[(n >> 18) & 63] + B64_ALPHABET[(n >> 12) & 63] + B64_ALPHABET[(n >> 6) & 63] + '=');
  }
  return parts.join('');
}

type Channel = 'iframe' | 'native';

/**
 * Install the bridge when this page is an embed; a no-op otherwise. A null
 * `getEncodeJob` result (replay data not ready) is answered with an error.
 */
export function installEncodeBridge(getEncodeJob: () => EncodeJob | null): void {
  if (document.body.dataset.embed !== '1') return;

  let cached: Uint8Array | null = null;
  let running = false;
  let progressChannel: Channel | null = null;
  let waiting: Channel[] = [];

  const detectChannel = (): Channel => (window.ReactNativeWebView ? 'native' : 'iframe');

  /** Restrict iframe replies to an allowlisted referrer origin. */
  const referrerOrigin = (): string | null => {
    try {
      const origin = new URL(document.referrer).origin;
      return ALLOWED_HOST_ORIGINS.includes(origin) ? origin : null;
    } catch {
      return null;
    }
  };

  const send = (channel: Channel, message: Record<string, unknown>, transfer?: Transferable[]): void => {
    if (channel === 'native') {
      window.ReactNativeWebView?.postMessage(JSON.stringify(message));
      return;
    }
    const target = referrerOrigin();
    if (!target) return;
    window.parent.postMessage(message, target, transfer);
  };

  const deliver = (channel: Channel, bytes: Uint8Array): void => {
    if (channel === 'native') {
      const b64 = base64Encode(bytes);
      const n = Math.max(1, Math.ceil(b64.length / BASE64_CHUNK_CHARS));
      for (let i = 0; i < n; i += 1) {
        send('native', { type: 'bloxwap-video-chunk', i, n, data: b64.slice(i * BASE64_CHUNK_CHARS, (i + 1) * BASE64_CHUNK_CHARS) });
      }
      send('native', { type: 'bloxwap-video-done' });
      return;
    }
    // Transfer detaches the buffer, so each send hands over a fresh copy and the cache survives.
    const copy = bytes.slice(0);
    send('iframe', { type: 'bloxwap-video-mp4', buffer: copy.buffer }, [copy.buffer]);
  };

  const onRequest = (): void => {
    const channel = detectChannel();
    if (cached) {
      deliver(channel, cached);
      return;
    }
    if (running) {
      // Deduplicate waiting channels; progress stays on the first channel.
      if (!waiting.includes(channel)) waiting.push(channel);
      return;
    }
    const job = getEncodeJob();
    if (!job) {
      send(channel, { type: 'bloxwap-video-error' });
      return;
    }
    running = true;
    progressChannel = channel;
    waiting = [channel];
    // Route synchronous job throws through the same error handler as rejections.
    void Promise.resolve()
      .then(() =>
        job((pct) => {
          if (progressChannel !== null) {
            send(progressChannel, { type: 'bloxwap-video-progress', pct: Math.min(100, Math.max(0, Math.round(pct))) });
          }
        }),
      )
      .then((buffer) => {
        cached = new Uint8Array(buffer);
        for (const ch of waiting) deliver(ch, cached);
      })
      .catch((error: unknown) => {
        console.error('[video] bridge encode failed', error);
        for (const ch of waiting) send(ch, { type: 'bloxwap-video-error' });
      })
      .finally(() => {
        running = false;
        waiting = [];
        progressChannel = null;
      });
  };

  window.addEventListener('message', (event) => {
    if (!ALLOWED_HOST_ORIGINS.includes(event.origin)) return;
    const data: unknown = event.data;
    if (typeof data !== 'object' || data === null || (data as { type?: unknown }).type !== 'bloxwap-video-encode') return;
    onRequest();
  });

  window.__bloxwapEncode = onRequest;
}
