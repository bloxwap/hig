/**
 * Versioned share-link trade payload with a truncated HMAC seal. Carries prices, timestamps,
 * percent, basis, and optional display/referral labels; omits size and dollar PnL. who must be
 * a short display label, never a full EVM address. Margin basis requires known positive
 * leverage. The seal detects payload edits; it does not prove execution or authorize access.
 * Minting policy belongs to the endpoint. WebCrypto keeps the codec portable.
 */

export type TradeBasis = 'm' | 'n';

export type SharedTrade = {
  coin: string;
  side: 'long' | 'short';
  entryPx: number;
  exitPx: number;
  openedAt: number;
  closedAt: number;
  /** 0 when unknown — never render a margin-basis percent in that case. */
  leverage: number;
  /** Signed. Margin-basis when `basis` is 'm', notional-basis when 'n'. */
  pct: number;
  basis: TradeBasis;
  /**
   * Display-only username or pre-shortened address; empty when absent. Both codec paths reject
   * full EVM addresses.
   */
  who: string;
  /** The sharer's referral code, rendered verbatim in the footer CTA.
   *  '' when absent. */
  ref: string;
};

/**
 * Require the exact positional schema version; v2 adds who/ref at slots 10/11. Guessing another
 * version could silently misread fields.
 */
export const TRADE_TOKEN_VERSION = 2;

/**
 * Use the first 16 HMAC-SHA256 bytes, encoded as 22 base64url characters. This seal is for
 * public share data, not authorization.
 */
export const TRADE_TOKEN_SIG_BYTES = 16;

/** Bound symbol length in URLs and fixed-size renderer text. */
export const MAX_COIN_LENGTH = 32;

/** Bound display/referral labels for compact URLs and renderer layout. */
const MAX_LABEL_LENGTH = 24;

/**
 * A referral code as Hyperliquid issues it (capitals and digits, 1–20). The mint accepts only this
 * or '' for ref, and the renderers print nothing else: the footer and the card never carry free text.
 */
export const REFERRAL_CODE_PATTERN = /^[A-Z0-9]{1,20}$/;

/** Reject resolvable EVM addresses in the display-only who field. */
const FULL_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** Bound payload text before hashing/decoding, independently of route-level path limits. */
const MAX_PAYLOAD_CHARS = 2048;

/** Positional array arity: [v, coin, side, entryPx, exitPx, openedAt, closedAt, leverage, pct, basis, who, ref]. */
const TOKEN_ARITY = 12;

/** Reject controls that can disrupt renderer text layout. */
// eslint-disable-next-line no-control-regex -- matching C0 controls and DEL is the point.
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

const B64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** charCode → 6-bit value, -1 for anything not in the alphabet. */
const B64URL_REVERSE = (() => {
  const table = new Int8Array(128).fill(-1);
  for (let i = 0; i < B64URL_ALPHABET.length; i += 1) table[B64URL_ALPHABET.charCodeAt(i)] = i;
  return table;
})();

/**
 * Encode UTF-8 bytes directly as unpadded base64url, avoiding binary-string conversion and
 * large argument spreads.
 */
export function base64UrlEncode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64URL_ALPHABET[(n >> 18) & 63] + B64URL_ALPHABET[(n >> 12) & 63] + B64URL_ALPHABET[(n >> 6) & 63] + B64URL_ALPHABET[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += B64URL_ALPHABET[(n >> 18) & 63] + B64URL_ALPHABET[(n >> 12) & 63];
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64URL_ALPHABET[(n >> 18) & 63] + B64URL_ALPHABET[(n >> 12) & 63] + B64URL_ALPHABET[(n >> 6) & 63];
  }
  return out;
}

/**
 * Strict base64url decode: reject padding, whitespace, alternate alphabet, and nonzero unused
 * tail bits. Return null for malformed input.
 */
export function base64UrlDecode(text: string): Uint8Array | null {
  const len = text.length;
  // A 4n+1 length leaves too few bits for a final byte.
  if (len % 4 === 1) return null;
  const out = new Uint8Array((len >> 2) * 3 + (len % 4 === 0 ? 0 : (len % 4) - 1));
  let o = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < len; i += 1) {
    const code = text.charCodeAt(i);
    const value = code < 128 ? B64URL_REVERSE[code] : -1;
    if (value < 0) return null;
    acc = ((acc << 6) | value) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o] = (acc >> bits) & 0xff;
      o += 1;
    }
  }
  if (bits > 0 && (acc & ((1 << bits) - 1)) !== 0) return null;
  return out;
}

/**
 * Compare every byte for equal-length inputs without data-dependent early exit. JavaScript
 * execution does not guarantee constant-time behavior.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  // Signature length is fixed and public, so a length mismatch may return early.
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Import a non-extractable signing key; truncated tags are compared locally. */
export async function tradeTokenKey(secret: string): Promise<CryptoKey> {
  // Reject empty configuration so tokens cannot be sealed with a publicly guessable key.
  if (typeof secret !== 'string' || secret.trim().length === 0) {
    throw new Error('tradeTokenKey: refusing to build a signing key from an empty secret');
  }
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

/** Authenticate the literal base64url payload segment that appears in the URL. */
async function signPayloadSegment(segment: string, key: CryptoKey): Promise<Uint8Array> {
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(segment));
  return new Uint8Array(mac, 0, TRADE_TOKEN_SIG_BYTES);
}

/**
 * Encode payload.tag using a 16-byte HMAC tag. Reject malformed labels and non-finite fields at
 * mint time; the decoder also validates positive prices and schema constraints.
 */
export async function encodeTradeToken(trade: SharedTrade, key: CryptoKey): Promise<string> {
  // Normalize unknown/invalid leverage to zero and require positive leverage for margin basis.
  // The caller remains responsible for supplying pct in the selected basis.
  const leverage = Number.isFinite(trade.leverage) && trade.leverage > 0 ? trade.leverage : 0;
  const basis: TradeBasis = leverage > 0 && trade.basis === 'm' ? 'm' : 'n';

  if (typeof trade.coin !== 'string' || trade.coin.length === 0 || trade.coin.length > MAX_COIN_LENGTH || CONTROL_CHARS.test(trade.coin)) {
    throw new TypeError(`encodeTradeToken: coin must be 1-${MAX_COIN_LENGTH} chars with no control characters`);
  }
  if (trade.side !== 'long' && trade.side !== 'short') {
    throw new TypeError(`encodeTradeToken: side must be 'long' or 'short'`);
  }
  for (const [name, value] of [
    ['who', trade.who],
    ['ref', trade.ref],
  ] as const) {
    if (typeof value !== 'string' || value.length > MAX_LABEL_LENGTH || CONTROL_CHARS.test(value)) {
      throw new TypeError(
        `encodeTradeToken: ${name} must be a string of at most ${MAX_LABEL_LENGTH} chars with no control characters ('' when absent)`,
      );
    }
  }
  if (FULL_ADDRESS.test(trade.who)) {
    // Require callers to shorten wallet addresses before minting.
    throw new TypeError('encodeTradeToken: who must not be a full wallet address');
  }
  if (trade.ref !== '' && !REFERRAL_CODE_PATTERN.test(trade.ref)) {
    throw new TypeError("encodeTradeToken: ref must be a referral code (capitals and digits, 1-20) or ''");
  }
  for (const [name, value] of [
    ['entryPx', trade.entryPx],
    ['exitPx', trade.exitPx],
    ['openedAt', trade.openedAt],
    ['closedAt', trade.closedAt],
    ['pct', trade.pct],
  ] as const) {
    if (!Number.isFinite(value)) throw new TypeError(`encodeTradeToken: ${name} must be a finite number, got ${String(value)}`);
  }

  const payload = [
    TRADE_TOKEN_VERSION,
    trade.coin,
    trade.side === 'long' ? 1 : 0,
    trade.entryPx,
    trade.exitPx,
    trade.openedAt,
    trade.closedAt,
    leverage,
    trade.pct,
    basis,
    trade.who,
    trade.ref,
  ];
  const segment = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  return `${segment}.${base64UrlEncode(await signPayloadSegment(segment, key))}`;
}

/** Return null for invalid token shape, seal, encoding, or decoded fields. */
export async function decodeTradeToken(token: string, key: CryptoKey): Promise<SharedTrade | null> {
  if (typeof token !== 'string') return null;

  // Require exactly one separator with both payload and tag present.
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) return null;
  if (token.indexOf('.', dot + 1) !== -1) return null;

  const segment = token.slice(0, dot);
  if (segment.length > MAX_PAYLOAD_CHARS) return null;

  const provided = base64UrlDecode(token.slice(dot + 1));
  if (!provided || provided.length !== TRADE_TOKEN_SIG_BYTES) return null;

  let expected: Uint8Array;
  try {
    expected = await signPayloadSegment(segment, key);
  } catch {
    // Treat unusable signing keys as verification failure.
    return null;
  }
  if (!constantTimeEqual(provided, expected)) return null;

  // A valid seal does not establish schema validity; validate decoded fields too.
  const bytes = base64UrlDecode(segment);
  if (!bytes) return null;

  let parsed: unknown;
  try {
    // Reject malformed UTF-8; explicitly strip a leading BOM with ignoreBOM: false.
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes));
  } catch {
    return null;
  }

  if (!Array.isArray(parsed) || parsed.length !== TOKEN_ARITY) return null;
  if (parsed[0] !== TRADE_TOKEN_VERSION) return null;

  const coin = parsed[1];
  if (typeof coin !== 'string' || coin.length === 0 || coin.length > MAX_COIN_LENGTH || CONTROL_CHARS.test(coin)) return null;

  const side = parsed[2];
  if (side !== 0 && side !== 1) return null;

  const entryPx = parsed[3];
  const exitPx = parsed[4];
  const openedAt = parsed[5];
  const closedAt = parsed[6];
  const leverage = parsed[7];
  const pct = parsed[8];
  if (!isFiniteNumber(entryPx) || !isFiniteNumber(exitPx)) return null;
  if (!isFiniteNumber(openedAt) || !isFiniteNumber(closedAt)) return null;
  if (!isFiniteNumber(leverage) || !isFiniteNumber(pct)) return null;
  // Require positive prices for renderer price-ratio calculations.
  if (entryPx <= 0 || exitPx <= 0) return null;
  if (leverage < 0) return null;

  const basis = parsed[9];
  if (basis !== 'm' && basis !== 'n') return null;
  // Margin-basis claims require positive leverage.
  if (basis === 'm' && leverage <= 0) return null;

  // Enforce display-label constraints even for correctly sealed payloads.
  const who = parsed[10];
  const ref = parsed[11];
  for (const value of [who, ref]) {
    if (typeof value !== 'string' || value.length > MAX_LABEL_LENGTH || CONTROL_CHARS.test(value)) return null;
  }
  if (FULL_ADDRESS.test(who as string)) return null;

  return {
    coin,
    side: side === 1 ? 'long' : 'short',
    entryPx,
    exitPx,
    openedAt,
    closedAt,
    leverage,
    pct,
    basis,
    who: who as string,
    ref: ref as string,
  };
}

/** Reject non-finite numbers, including JSON numeric overflow such as 1e999. */
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
