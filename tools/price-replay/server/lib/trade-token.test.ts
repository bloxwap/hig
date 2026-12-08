import { describe, expect, it } from 'vitest';
import {
  MAX_COIN_LENGTH,
  TRADE_TOKEN_SIG_BYTES,
  TRADE_TOKEN_VERSION,
  base64UrlDecode,
  base64UrlEncode,
  constantTimeEqual,
  decodeTradeToken,
  encodeTradeToken,
  tradeTokenKey,
  type SharedTrade,
} from './trade-token';

// Import test globals explicitly because tsconfig does not include vitest/globals.

const KEY = await tradeTokenKey('share-secret-under-test');
const OTHER_KEY = await tradeTokenKey('a-different-secret-entirely');

/** A believable closed trade: 20x BTC long held ~28 hours, +19.42% on margin. */
const BTC_TRADE: SharedTrade = {
  coin: 'BTC',
  side: 'long',
  entryPx: 104250.5,
  exitPx: 109980,
  openedAt: 1755999600000,
  closedAt: 1756100400000,
  leverage: 20,
  pct: 19.42,
  basis: 'm',
  who: '',
  ref: '',
};

const ASCII = new TextEncoder();

/** Sign arbitrary payload bytes to test validation independently of a valid seal. */
async function mintBytes(bytes: Uint8Array, key: CryptoKey): Promise<string> {
  const segment = base64UrlEncode(bytes);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, ASCII.encode(segment)));
  return `${segment}.${base64UrlEncode(mac.subarray(0, TRADE_TOKEN_SIG_BYTES))}`;
}

/**
 * Build raw JSON containing numeric overflow; JSON.stringify would replace non-finite values
 * with null.
 */
function mintJson(json: string, key: CryptoKey): Promise<string> {
  return mintBytes(ASCII.encode(json), key);
}

function mintArray(payload: unknown[], key: CryptoKey): Promise<string> {
  return mintJson(JSON.stringify(payload), key);
}

/** Mutable current-version payload for malformed-field tests. */
function btcPayload(): unknown[] {
  return [TRADE_TOKEN_VERSION, 'BTC', 1, 104250.5, 109980, 1755999600000, 1756100400000, 20, 19.42, 'm', '', ''];
}

/** Swap one character for a different, still-legal base64url character. */
function flipCharAt(token: string, index: number): string {
  const replacement = token[index] === 'A' ? 'B' : 'A';
  return token.slice(0, index) + replacement + token.slice(index + 1);
}

describe('encodeTradeToken / decodeTradeToken round trip', () => {
  it('returns the same trade it was given', async () => {
    const decoded = await decodeTradeToken(await encodeTradeToken(BTC_TRADE, KEY), KEY);
    expect(decoded).toEqual(BTC_TRADE);
  });

  it('round trips a short on notional basis with unknown leverage', async () => {
    const trade: SharedTrade = {
      coin: 'HYPE',
      side: 'short',
      entryPx: 42.317,
      exitPx: 39.8,
      openedAt: 1756000000000,
      closedAt: 1756003600000,
      leverage: 0,
      pct: -5.95,
      basis: 'n',
      who: '',
      ref: '',
    };
    expect(await decodeTradeToken(await encodeTradeToken(trade, KEY), KEY)).toEqual(trade);
  });

  it('round trips HIP-3 dex:SYMBOL, non-ASCII UTF-8, and MAX_COIN_LENGTH coins', async () => {
    for (const coin of ['xyz:MU', 'BTC€', '🚀MOON', 'ЮАНЬ', 'x'.repeat(MAX_COIN_LENGTH)]) {
      const trade: SharedTrade = { ...BTC_TRADE, coin };
      expect(await decodeTradeToken(await encodeTradeToken(trade, KEY), KEY), coin).toEqual(trade);
    }
  });

  it('preserves fractional prices and a signed percent exactly', async () => {
    const trade: SharedTrade = { ...BTC_TRADE, entryPx: 0.0000123456, exitPx: 0.0000098, pct: -73.1875 };
    const decoded = await decodeTradeToken(await encodeTradeToken(trade, KEY), KEY);
    expect(decoded?.entryPx).toBe(0.0000123456);
    expect(decoded?.exitPx).toBe(0.0000098);
    expect(decoded?.pct).toBe(-73.1875);
  });

  it('normalizes zero, negative, or non-finite leverage to 0 and downgrades margin basis to notional', async () => {
    for (const leverage of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const decoded = await decodeTradeToken(await encodeTradeToken({ ...BTC_TRADE, leverage, basis: 'm' }, KEY), KEY);
      expect(decoded?.leverage).toBe(0);
      expect(decoded?.basis).toBe('n');
    }
  });
});

describe('token shape', () => {
  it('is URL safe, unpadded, and survives a real URL parse', async () => {
    const token = await encodeTradeToken({ ...BTC_TRADE, coin: '🚀MOON' }, KEY);
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(token).not.toContain('=');
    const url = new URL(`https://share.bloxwap.com/t/${token}`);
    expect(url.pathname.slice('/t/'.length)).toBe(token);
  });

  it('matches the compact wire payload golden and 16-byte signature budget', async () => {
    const token = await encodeTradeToken(BTC_TRADE, KEY);
    const dot = token.indexOf('.');
    expect(token.length).toBeLessThan(200);
    expect(base64UrlDecode(token.slice(dot + 1))?.length).toBe(TRADE_TOKEN_SIG_BYTES);
    const payload = new TextDecoder().decode(base64UrlDecode(token.slice(0, dot))!);
    expect(payload).toBe('[2,"BTC",1,104250.5,109980,1755999600000,1756100400000,20,19.42,"m","",""]');
  });
});

describe('tamper rejection', () => {
  it('rejects a flipped character at payload or signature boundaries', async () => {
    const token = await encodeTradeToken(BTC_TRADE, KEY);
    const dot = token.indexOf('.');
    const indices = [0, Math.floor(dot / 2), dot - 1, dot + 1, Math.floor((dot + 1 + token.length) / 2), token.length - 1];
    for (const i of indices) {
      expect(await decodeTradeToken(flipCharAt(token, i), KEY), `index ${i}`).toBeNull();
    }
  });

  it('rejects the classic edit: +19.42% rewritten as +900%', async () => {
    const forged = btcPayload();
    forged[8] = 900;
    const segment = base64UrlEncode(ASCII.encode(JSON.stringify(forged)));
    const original = await encodeTradeToken(BTC_TRADE, KEY);
    expect(await decodeTradeToken(`${segment}.${original.slice(original.indexOf('.') + 1)}`, KEY)).toBeNull();
  });

  it('rejects a token signed with a different key', async () => {
    expect(await decodeTradeToken(await encodeTradeToken(BTC_TRADE, OTHER_KEY), KEY)).toBeNull();
    expect(await decodeTradeToken(await encodeTradeToken(BTC_TRADE, KEY), OTHER_KEY)).toBeNull();
  });

  it('rejects an unsigned payload with a truncated, empty, or oversized signature', async () => {
    const token = await encodeTradeToken(BTC_TRADE, KEY);
    const [segment, sig] = token.split('.');
    expect(await decodeTradeToken(`${segment}.${sig.slice(0, 10)}`, KEY)).toBeNull();
    expect(await decodeTradeToken(`${segment}.`, KEY)).toBeNull();
    expect(await decodeTradeToken(`${segment}.${sig}${sig}`, KEY)).toBeNull();
    expect(await decodeTradeToken(segment, KEY)).toBeNull();
  });
});

describe('malformed input rejection', () => {
  it('returns null and never throws for malformed token shapes', async () => {
    const junk = [
      '',
      '.',
      '..',
      'a.b.c',
      'nodothere',
      '.onlysig',
      'onlypayload.',
      'AAAA.$$$$',
      '$$$$.AAAA',
      'AAAA.AAAAAAAAAAAAAAAAAAAAAA=',
      'AA+A.AAAAAAAAAAAAAAAAAAAAAA',
      'AA/A.AAAAAAAAAAAAAAAAAAAAAA',
      'A.AAAAAAAAAAAAAAAAAAAAAA',
      ' AAAA.AAAAAAAAAAAAAAAAAAAAAA',
    ];
    for (const token of junk) {
      await expect(decodeTradeToken(token, KEY), JSON.stringify(token)).resolves.toBeNull();
    }
  });

  it('returns null for a non-string token without throwing', async () => {
    // Unexpected non-string input remains a null decode result.
    for (const value of [undefined, null, 42, {}, []] as unknown[]) {
      await expect(decodeTradeToken(value as string, KEY)).resolves.toBeNull();
    }
  });

  it('rejects a correctly signed payload that is not valid JSON', async () => {
    expect(await decodeTradeToken(await mintJson('{not json', KEY), KEY)).toBeNull();
    expect(await decodeTradeToken(await mintJson('', KEY), KEY)).toBeNull();
  });

  it('rejects a correctly signed payload that is not valid UTF-8', async () => {
    // Invalid UTF-8 byte 0xff must be rejected rather than replaced with U+FFFD.
    const bytes = new Uint8Array([...ASCII.encode('[1,"'), 0xff, ...ASCII.encode('",1,1,1,1,1,1,1,"n"]')]);
    expect(await decodeTradeToken(await mintBytes(bytes, KEY), KEY)).toBeNull();
  });

  it('rejects correctly signed JSON that is not an array', async () => {
    for (const json of ['null', '1', '"BTC"', '{"coin":"BTC"}', 'true']) {
      expect(await decodeTradeToken(await mintJson(json, KEY), KEY)).toBeNull();
    }
  });

  it('rejects a payload segment past the size cap before hashing it', async () => {
    const huge = `${'A'.repeat(4096)}.AAAAAAAAAAAAAAAAAAAAAA`;
    expect(await decodeTradeToken(huge, KEY)).toBeNull();
  });
});

describe('payload validation', () => {
  it('rejects any version other than the current one', async () => {
    // Reject older positional schemas, including pre-who/ref v1.
    for (const version of [0, 1, 99, -1, '2', null, 2.5]) {
      const payload = btcPayload();
      payload[0] = version;
      expect(await decodeTradeToken(await mintArray(payload, KEY), KEY)).toBeNull();
    }
  });

  it('rejects an arity of 9 or 11', async () => {
    expect(await decodeTradeToken(await mintArray(btcPayload().slice(0, 9), KEY), KEY)).toBeNull();
    expect(await decodeTradeToken(await mintArray([...btcPayload(), 'extra'], KEY), KEY)).toBeNull();
    expect(await decodeTradeToken(await mintArray([], KEY), KEY)).toBeNull();
  });

  it('rejects Infinity in any numeric slot', async () => {
    // Raw JSON numeric overflow parses to infinity and must be rejected.
    for (const slot of [3, 4, 5, 6, 7, 8]) {
      const slots = btcPayload().map((v, i) => (i === slot ? '1e999' : JSON.stringify(v)));
      expect(await decodeTradeToken(await mintJson(`[${slots.join(',')}]`, KEY), KEY)).toBeNull();
      const negative = btcPayload().map((v, i) => (i === slot ? '-1e999' : JSON.stringify(v)));
      expect(await decodeTradeToken(await mintJson(`[${negative.join(',')}]`, KEY), KEY)).toBeNull();
    }
  });

  it('rejects a non-number (including JSON-null NaN) in any numeric slot', async () => {
    for (const slot of [3, 4, 5, 6, 7, 8]) {
      for (const value of ['20', null, true]) {
        const payload = btcPayload();
        payload[slot] = value;
        expect(await decodeTradeToken(await mintArray(payload, KEY), KEY)).toBeNull();
      }
    }
  });

  it('rejects a non-positive price, which would divide the renderer by zero', async () => {
    for (const slot of [3, 4]) {
      for (const value of [0, -1]) {
        const payload = btcPayload();
        payload[slot] = value;
        expect(await decodeTradeToken(await mintArray(payload, KEY), KEY)).toBeNull();
      }
    }
  });

  it('rejects a side outside {0, 1}', async () => {
    for (const side of [2, -1, '1', null, true, 0.5]) {
      const payload = btcPayload();
      payload[2] = side;
      expect(await decodeTradeToken(await mintArray(payload, KEY), KEY)).toBeNull();
    }
  });

  it('rejects an unknown basis', async () => {
    for (const basis of ['x', 'M', 'N', '', 'margin', 1, null]) {
      const payload = btcPayload();
      payload[9] = basis;
      expect(await decodeTradeToken(await mintArray(payload, KEY), KEY)).toBeNull();
    }
  });

  it('rejects a margin-basis claim with no leverage behind it', async () => {
    // A correctly signed payload can still make an invalid margin-basis claim.
    const payload = btcPayload();
    payload[7] = 0;
    expect(await decodeTradeToken(await mintArray(payload, KEY), KEY)).toBeNull();
  });

  it('rejects a negative leverage', async () => {
    const payload = btcPayload();
    payload[7] = -20;
    expect(await decodeTradeToken(await mintArray(payload, KEY), KEY)).toBeNull();
  });

  it('rejects a coin that is empty, oversized, non-string, or carries a control character', async () => {
    const bad: unknown[] = ['', 'x'.repeat(MAX_COIN_LENGTH + 1), 42, null, [], {}, 'BT\u0000C', 'BT\nC', 'BT\u001bC', 'BTC\u007f'];
    for (const coin of bad) {
      const payload = btcPayload();
      payload[1] = coin;
      expect(await decodeTradeToken(await mintArray(payload, KEY), KEY)).toBeNull();
    }
  });
});

describe('base64url', () => {
  it('round trips every byte value, empty input, and all three tail lengths', () => {
    const cases = [
      new Uint8Array(0),
      new Uint8Array([0]),
      new Uint8Array([0, 255]),
      new Uint8Array([0, 127, 255]),
      new Uint8Array([1, 2, 3, 4]),
      Uint8Array.from({ length: 256 }, (_, i) => i),
    ];
    for (const bytes of cases) {
      const encoded = base64UrlEncode(bytes);
      expect(encoded).toMatch(/^[A-Za-z0-9_-]*$/);
      expect(base64UrlDecode(encoded)).toEqual(bytes);
    }
  });

  it('emits no padding and no standard-base64 characters', () => {
    // 0xfb 0xff produces '+' and '/' under standard base64.
    const encoded = base64UrlEncode(new Uint8Array([0xfb, 0xff, 0xfe, 0xff, 0xff]));
    expect(encoded).not.toMatch(/[+/=]/);
    expect(base64UrlDecode(encoded)).toEqual(new Uint8Array([0xfb, 0xff, 0xfe, 0xff, 0xff]));
  });

  it('rejects padding, foreign alphabets, whitespace, and impossible lengths', () => {
    expect(base64UrlDecode('AAA=')).toBeNull();
    expect(base64UrlDecode('AA==')).toBeNull();
    expect(base64UrlDecode('AA+A')).toBeNull();
    expect(base64UrlDecode('AA/A')).toBeNull();
    expect(base64UrlDecode('AA A')).toBeNull();
    expect(base64UrlDecode('AA\nA')).toBeNull();
    expect(base64UrlDecode('AAAAA')).toBeNull(); // 4n+1 is not producible
    expect(base64UrlDecode('é')).toBeNull();
  });

  it('rejects a non-canonical tail whose leftover bits are not zero', () => {
    // AB has nonzero discarded tail bits and aliases AA under loose decoding; require canonical
    // spelling.
    expect(base64UrlDecode('AA')).toEqual(new Uint8Array([0]));
    expect(base64UrlDecode('AB')).toBeNull();
    expect(base64UrlDecode('AAB')).toBeNull();
  });
});

describe('constantTimeEqual', () => {
  it('is true only for identical byte runs', () => {
    expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
    expect(constantTimeEqual(new Uint8Array(0), new Uint8Array(0))).toBe(true);
    expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
    expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([9, 2, 3]))).toBe(false);
    expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2]))).toBe(false);
  });
});

describe('tradeTokenKey', () => {
  it('refuses to build a signing key from an empty secret', async () => {
    await expect(tradeTokenKey('')).rejects.toThrow();
    await expect(tradeTokenKey('   ')).rejects.toThrow();
    await expect(tradeTokenKey(undefined as unknown as string)).rejects.toThrow();
  });

  it('produces a sign-only, non-extractable key', async () => {
    const key = await tradeTokenKey('secret');
    expect(key.extractable).toBe(false);
    expect(key.usages).toEqual(['sign']);
  });

  it('is deterministic — the same secret verifies its own tokens', async () => {
    const token = await encodeTradeToken(BTC_TRADE, await tradeTokenKey('same-secret'));
    expect(await decodeTradeToken(token, await tradeTokenKey('same-secret'))).toEqual(BTC_TRADE);
  });
});

describe('encodeTradeToken refuses to mint what decodeTradeToken would refuse', () => {
  // Reject invalid mint inputs before a recipient encounters an unreadable token.
  it('rejects a coin the decoder would reject', async () => {
    for (const coin of ['', 'x'.repeat(MAX_COIN_LENGTH + 1)]) {
      await expect(encodeTradeToken({ ...BTC_TRADE, coin }, KEY)).rejects.toThrow(TypeError);
    }
  });

  it('rejects a non-finite number in any numeric slot', async () => {
    for (const field of ['entryPx', 'exitPx', 'openedAt', 'closedAt', 'pct'] as const) {
      for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        await expect(encodeTradeToken({ ...BTC_TRADE, [field]: value }, KEY)).rejects.toThrow(
          new RegExp(`${field} must be a finite number`),
        );
      }
    }
  });

  it('rejects a side that is neither long nor short', async () => {
    await expect(encodeTradeToken({ ...BTC_TRADE, side: 'sideways' as never }, KEY)).rejects.toThrow(TypeError);
  });

  it('seals a Hyperliquid-shaped referral code or empty string and refuses free text', async () => {
    const sealed = await encodeTradeToken({ ...BTC_TRADE, ref: 'JOE123' }, KEY);
    expect((await decodeTradeToken(sealed, KEY))?.ref).toBe('JOE123');
    expect((await decodeTradeToken(await encodeTradeToken({ ...BTC_TRADE, ref: '' }, KEY), KEY))?.ref).toBe('');
    for (const ref of ['joe123', 'free text', 'bloxwap.xyz/r', 'A'.repeat(21)]) {
      await expect(encodeTradeToken({ ...BTC_TRADE, ref }, KEY)).rejects.toThrow(TypeError);
    }
  });
});
