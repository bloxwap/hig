// Display formatting for numbers, clocks and countdowns. Components that draw figures import this module; `./environment.js` holds
// what every provider needs.
const defNum: Intl.NumberFormatOptions = /* @__PURE__ */ Object.freeze({});
const defLev: Intl.NumberFormatOptions = /* @__PURE__ */ Object.freeze({style: 'decimal', maximumFractionDigits: 2});
const defTick: Intl.NumberFormatOptions = /* @__PURE__ */ Object.freeze({style: 'decimal'});
const defDig: Intl.NumberFormatOptions = /* @__PURE__ */ Object.freeze({maximumFractionDigits: 0, useGrouping: false});
const numFmts = /* @__PURE__ */ new Map<string, Intl.NumberFormat>();
interface CachedFormat {l: string; o: number; z: boolean; n: string[]; v: unknown[]; f: Intl.NumberFormat}
let objFmts = /* @__PURE__ */ new WeakMap<object, CachedFormat>();
let numCtor: typeof Intl.NumberFormat | undefined;

function put<K, V>(m: Map<K, V>, k: K, v: V, n = 64): V {
 if (m.size >= n) m.delete(m.keys().next().value!);
 m.set(k, v);
 return v;
}

function optKey(k: string, o: object, omit = 0): {k: string; n: string[]; v: unknown[]} | null {
 const p = Object.getPrototypeOf(o);
 if (p !== Object.prototype && p !== null) return null;
 const n = Object.getOwnPropertyNames(o), v: unknown[] = [];
 for (let i = 0; i < n.length; i++) {
  const a = n[i]!, d = Object.getOwnPropertyDescriptor(o, a)!;
  if (!('value' in d) || (omit && !d.enumerable)) return null;
  const x = d.value, t = typeof x;
  v.push(x);
  if (omit && (a === 'signDisplay' || (omit > 1 && a === 'currencySign'))) continue;
  if (x !== undefined) {
   if (t !== 'string' && t !== 'boolean' && !(t === 'number' && Number.isFinite(x))) return null;
   k += `${a.length}:${a}${t[0]}${t === 'string' ? `${(x as string).length}:${x}` : `${x};`}`;
  }
 }
 return {k, n, v};
}

function strip(o: Intl.NumberFormatOptions, omit: number): Intl.NumberFormatOptions {
 if (!omit) return o;
 const {signDisplay: _, ...a} = o;
 if (omit < 2) return a;
 const {currencySign: __, ...b} = a;
 return b;
}

function same(o: object, e: CachedFormat, omit: number): boolean {
 if (e.z) return true;
 const p = Object.getPrototypeOf(o);
 if (p !== Object.prototype && p !== null) return false;
 const n = Object.getOwnPropertyNames(o);
 if (n.length !== e.n.length) return false;
 for (let i = 0; i < n.length; i++) {
  const a = n[i]!, d = Object.getOwnPropertyDescriptor(o, a)!;
  if (a !== e.n[i] || !('value' in d) || (omit && !d.enumerable) || d.value !== e.v[i]) return false;
 }
 return true;
}

function numFmt(l: string, o: Intl.NumberFormatOptions, omit = 0): Intl.NumberFormat {
 const C = Intl.NumberFormat;
 if (C !== numCtor) { numFmts.clear(); objFmts = new WeakMap(); numCtor = C; }
 if (typeof l !== 'string') return new C(l, strip(o, omit));
 const e = objFmts.get(o);
 if (e && e.l === l && e.o === omit && same(o, e, omit)) return e.f;
 const r = optKey(`${omit}:${l.length}:${l}`, o, omit);
 if (!r) return new C(l, strip(o, omit));
 const f = numFmts.get(r.k) ?? put(numFmts, r.k, new C(l, strip(o, omit)));
 objFmts.set(o, {l, o: omit, z: Object.isFrozen(o), n: r.n, v: r.v, f});
 return f;
}
/**
 * Display only. Keep raw decimal strings in transaction logic. A `signDisplay` the runtime's Intl ignores (Hermes on iOS draws
 * `12.34%` for `exceptZero`) is composed by {@link formatSignedNumber}, so every engine draws the same string; engines whose Intl
 * honours it format exactly as before.
 */
export function formatNumber(value: number | null | undefined, locale = 'en-US', options: Intl.NumberFormatOptions = defNum): string {
 if (value == null || !Number.isFinite(value)) return '—';
 const opts = options ?? defNum;
 try {
  const sign = opts.signDisplay as SignDisplay | undefined;
  return sign !== undefined && sign !== 'auto' && !intlSignDisplaySupported(sign) ? formatSignedNumber(value, locale, opts) : numFmt(locale, opts).format(value);
 } catch { return '—'; }
}
/** `Intl.NumberFormatOptions['signDisplay']`, with ES2023's `negative`, which the TypeScript lib in use may not list. */
export type SignDisplay = NonNullable<Intl.NumberFormatOptions['signDisplay']> | 'negative';
const signOk = /* @__PURE__ */ new Map<string, boolean>();
/** Whether this runtime's `Intl.NumberFormat` draws `signDisplay` (each mode is checked once, in decimal, currency and percent). */
export function intlSignDisplaySupported(mode: SignDisplay): boolean {
 const known = signOk.get(mode);
 if (known !== undefined) return known;
 const expected: Record<string, ReadonlyArray<readonly [number, string, string, string]>> = {
  always: [[1, '+1', '+$1.00', '+100%'], [0, '+0', '+$0.00', '+0%'], [-1, '-1', '-$1.00', '-100%']],
  exceptZero: [[1, '+1', '+$1.00', '+100%'], [0, '0', '$0.00', '0%'], [-0, '0', '$0.00', '0%'], [-1, '-1', '-$1.00', '-100%']],
  negative: [[1, '1', '$1.00', '100%'], [-0, '0', '$0.00', '0%'], [-1, '-1', '-$1.00', '-100%']],
  never: [[1, '1', '$1.00', '100%'], [-1, '1', '$1.00', '100%']],
 };
 let ok = false;
 try {
  const cases = expected[mode];
  if (cases) {
   const s = (o: Intl.NumberFormatOptions) => new Intl.NumberFormat('en-US', {...o, signDisplay: mode} as Intl.NumberFormatOptions);
   const a = s({}), b = s({style: 'currency', currency: 'USD'}), c = s({style: 'percent'});
   ok = cases.every(([v, p, u, q]) => a.format(v) === p && b.format(v) === u && c.format(v) === q);
  }
 } catch { /* Unsupported mode. */ }
 signOk.set(mode, ok);
 return ok;
}
const zeros = /* @__PURE__ */ new WeakMap<Intl.NumberFormat, {p?: string; n?: string}>();
const minusSign = /[-−‐-―﹣－]/u;
/**
 * `Intl.NumberFormat` with `signDisplay`, composed without asking Intl to draw the sign: the magnitude and the locale's own negative
 * form are formatted with `signDisplay` left out, and a plus takes the minus sign's place, so the sign keeps its side of the currency
 * sign, percent sign and digits and any bidi marks around it (`+$12.50`, `12,50 $` → `+12,50 $`, `$+12.50` in de-CH, `؜+١٢` in
 * Arabic). Zero follows the rounded figure: `exceptZero` draws `0.00` for 0.001 at two places, as Intl does. Where the negative form
 * has no minus (accounting parentheses), the locale's plus leads the positive form. Matches ICU's output for decimal, currency,
 * percent, unit and compact formats; display only.
 */
export function formatSignedNumber(value: number | null | undefined, locale = 'en-US', options: Intl.NumberFormatOptions = defNum): string {
 if (value == null || !Number.isFinite(value)) return '—';
 const opts = options ?? defNum;
 let s: SignDisplay | undefined, f: Intl.NumberFormat;
 try {
  s = opts.signDisplay as SignDisplay | undefined;
  const omit = opts === defNum ? 0 : s === 'never' && opts.currencySign !== undefined ? 2 : 1;
  f = numFmt(locale, opts, omit);
 } catch { return '—'; }
 if (s === undefined || s === 'auto') return f.format(value);
 const mag = Math.abs(value), neg = value < 0 || Object.is(value, -0);
 if (s === 'never') return f.format(mag);
 if ((s === 'always' && neg) || (s === 'negative' && !neg)) return f.format(value);
 let m: string | undefined;
 if (s === 'negative' || s === 'exceptZero') {
  let z = zeros.get(f);
  if (!z) zeros.set(f, z = {});
  if (value === 0) return (z.p ??= f.format(0));
  m = f.format(-mag);
  if (m === (z.n ??= f.format(-0))) return (z.p ??= f.format(0));
  if (neg) return m;
 } else if (s !== 'always') return f.format(value);
 m ??= f.format(-mag);
 const c = m.charCodeAt(0);
 if (c === 45 || c === 8722) return `+${m.slice(1)}`;
 const at = m.search(minusSign);
 if (at >= 0) return `${m.slice(0, at)}+${m.slice(at + 1)}`;
 const d = numFmt(locale, defDig), g = d.format(-1).replace(d.format(1), '');
 return `${minusSign.test(g) ? g.replace(minusSign, '+') : '+'}${f.format(mag)}`;
}
/** Leverage multiplier display (`10×`). Never percent-styled; the `×` suffix is untranslated. Unknown → `—`. */
export function formatLeverage(value: number | null | undefined, locale = 'en-US', options?: Intl.NumberFormatOptions): string {
 const amount = formatNumber(value, locale, options === undefined ? defLev : {...options, style: 'decimal'});
 return amount === '—' ? amount : `${amount}×`;
}
/** Amount followed by an untranslated ticker such as `USDC` (not an ISO 4217 currency), joined by a no-break space. Unknown → `—`. */
export function formatTicker(value: number | null | undefined, ticker: string, locale = 'en-US', options?: Intl.NumberFormatOptions): string {
 const amount = formatNumber(value, locale, options === undefined ? defTick : {...options, style: 'decimal'});
 return amount === '—' ? amount : `${amount}\u00a0${ticker}`;
}
const clkFmts = /* @__PURE__ */ new Map<string, Intl.DateTimeFormat>();
let clkCtor: typeof Intl.DateTimeFormat | undefined;
function clkFmt(l: string, tz: string, o?: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
 const C = Intl.DateTimeFormat;
 if (clkCtor !== C) { clkFmts.clear(); clkCtor = C; }
 const r = o === undefined ? null : typeof l === 'string' && typeof tz === 'string' ? optKey(`${l.length}:${l}${tz.length}:${tz}`, o) : null;
 if (o !== undefined && !r) return new C(l, {timeZoneName: 'short', ...o, timeZone: tz});
 const k = r ? r.k : `${l}\0${tz}`;
 return clkFmts.get(k) ?? put(clkFmts, k, new C(l, o === undefined ? {timeZoneName: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz} : {timeZoneName: 'short', ...o, timeZone: tz}));
}
/** Clock display for funding and other protocol instants. The host must name the zone; the zone name is always shown. Unknown → `—`. */
export function formatZonedTime(value: Date | number | null | undefined, locale: string, timeZone: string, options?: Intl.DateTimeFormatOptions): string {
 const time = value instanceof Date ? value.getTime() : value;
 if (time == null || !Number.isFinite(time) || Math.abs(time) > 8640000000000000) return '—';
 try { return clkFmt(locale, timeZone, options).format(time); } catch { return '—'; }
}
/** Font 0.1.2 publishes CSS/Next loaders, native faces are derived by the optional pinned HIG font generator. */
/** Formats one unit with Intl (`2 hours`, `1d`), falling back to plain digits and the unit name where the runtime lacks unit formatting. */
function fmtUnit(v: number, u: 'day' | 'hour' | 'minute' | 'second', l: string, d: 'long' | 'narrow'): string {
 try { return numFmt(l, {style: 'unit', unit: u, unitDisplay: d}).format(v); }
 catch { return d === 'narrow' ? `${v}${u[0]}` : `${v} ${u}${v === 1 ? '' : 's'}`; }
}
interface CountdownWords {spoken: string; dayPrefix: string}
interface CountdownLocale {list: Intl.ListFormat | null; readings: Map<number, CountdownWords>}
const cdLocs = /* @__PURE__ */ new Map<string, CountdownLocale>();
let cdNumCtor: typeof Intl.NumberFormat | undefined;
let cdListCtor: typeof Intl.ListFormat | undefined;

function cdWords(total: number, days: number, hours: number, minutes: number, l: string): CountdownWords {
 const nC = globalThis.Intl?.NumberFormat, lC = globalThis.Intl?.ListFormat;
 if (cdNumCtor !== nC || cdListCtor !== lC) { cdLocs.clear(); cdNumCtor = nC; cdListCtor = lC; }
 let f = cdLocs.get(l);
 if (!f) {
  let list: Intl.ListFormat | null = null;
  try { if (lC) list = new lC(l, {style: 'narrow', type: 'unit'}); } catch { /* Fallback to comma-separated units. */ }
  f = put(cdLocs, l, {list, readings: new Map()}, 16);
 }
 const b = total < 60 ? total : Math.floor(total / 60) * 60, c = f.readings.get(b);
 if (c) return c;
 const w = total < 60 ? [fmtUnit(total, 'second', l, 'long')] : [days ? fmtUnit(days, 'day', l, 'long') : '', hours ? fmtUnit(hours, 'hour', l, 'long') : '', minutes ? fmtUnit(minutes, 'minute', l, 'long') : ''].filter(Boolean);
 let spoken: string;
 try { spoken = f.list ? f.list.format(w) : w.join(', '); } catch { spoken = w.join(', '); }
 return put(f.readings, b, {spoken, dayPrefix: days ? fmtUnit(days, 'day', l, 'narrow') + ' ' : ''}, 128);
}
/**
 * Time left until a market opens, rounded up to the second. `visible` is a clock: `2:14:33`, or `1d 04:12:09` past a day.
 * `spoken` names the largest units in words without seconds (`2 hours, 14 minutes`), so it changes once a minute and is
 * calm in an accessible name; under a minute it reads the seconds. Negative time reads as zero.
 */
export function formatCountdown(remainingMs: number, locale = 'en-US'): {visible: string; spoken: string} {
 if (!Number.isFinite(remainingMs)) return {visible: '—', spoken: '—'};
 const total = Math.max(0, Math.ceil(remainingMs / 1000));
 const days = Math.floor(total / 86400), hours = Math.floor(total % 86400 / 3600), minutes = Math.floor(total % 3600 / 60), seconds = total % 60;
 const pad = (n: number) => String(n).padStart(2, '0');
 const {dayPrefix, spoken} = cdWords(total, days, hours, minutes, locale);
 return {visible: `${dayPrefix}${days ? pad(hours) : hours}:${pad(minutes)}:${pad(seconds)}`, spoken};
}
/** Publish whole seconds remaining to an epoch-millisecond deadline, including zero at expiry. */
export function watchCountdown(at: number, publish: (seconds: number | null) => void): () => void {
 let timer: ReturnType<typeof setTimeout>;
 function tick() {
  const rem = at - Date.now();
  if (!Number.isFinite(rem) || rem > Number.MAX_SAFE_INTEGER) { publish(null); return; }
  const s = Math.max(0, Math.ceil(rem / 1000));
  publish(s);
  if (s > 0) timer = setTimeout(tick, Math.max(1, rem - (s - 1) * 1000));
 }
 tick();
 return () => clearTimeout(timer);
}
