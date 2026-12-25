import { Linking } from 'react-native';

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:']);
const RELATIVE_WEB_HREF = /^(?:\/(?![/\\])|#|\?)/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function hasDisallowedCode(value: string, maxControlCode: number): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= maxControlCode || code === 0x7f) return true;
  }
  return false;
}

/** True when `href` parses as an absolute `https:`, `http:`, or `mailto:` URL without control characters. */
export function isSafeExternalUrl(href: string): boolean {
  if (hasDisallowedCode(href, 0x1f)) return false;
  const trimmed = href.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

/** Returns `href` when safe to bind on a React Native Web `<Pressable href>` (allowed external scheme or relative path). */
export function safeWebHref(href: string): string | undefined {
  if (hasDisallowedCode(href, 0x1f)) return undefined;
  const trimmed = href.trim();
  if (!trimmed) return undefined;
  if (RELATIVE_WEB_HREF.test(trimmed) || isSafeExternalUrl(trimmed)) return href;
  return undefined;
}

/** Opens `href` through `Linking.openURL` only when its scheme is on the `https:`/`http:`/`mailto:` allowlist. */
export function openSafeUrl(href: string, onError?: (error: unknown) => void): void {
  if (!isSafeExternalUrl(href)) {
    onError?.(new Error('Unsupported URL scheme'));
    return;
  }
  void Linking.openURL(href).catch(onError ?? (() => {}));
}

/**
 * Validates a WebSocket URL passed to `HigFeed.start`.
 * Requires `wss://` (with no userinfo or control characters), or explicit loopback `ws://` when `allowDevLoopback` is true.
 */
export function validateFeedWsUrl(wsUrl: string, allowDevLoopback: boolean): string | null {
  if (!wsUrl || hasDisallowedCode(wsUrl, 0x20)) return null;
  let parsed: URL;
  try {
    parsed = new URL(wsUrl);
  } catch {
    return null;
  }
  if (!parsed.hostname || parsed.username || parsed.password) return null;
  if (parsed.protocol === 'wss:') return wsUrl;
  if (parsed.protocol === 'ws:' && allowDevLoopback && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return wsUrl;
  }
  return null;
}
