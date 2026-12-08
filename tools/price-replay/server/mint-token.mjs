#!/usr/bin/env bun
/**
 * Mint test share links using the worker codec and SHARE_TOKEN_KEY from .dev.vars. Run with
 * Bun; --help lists options. Derive missing entry/exit prices from HL candles unless --offline.
 */

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { planReplay } from '../vendor/trading-core/hyperliquid/replay-plan.ts';
import { decodeTradeToken, encodeTradeToken, tradeTokenKey } from './lib/trade-token.ts';

const WORKER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const USAGE = `mint-token — mint a signed /t/:tradeId link against your local wrangler dev

Usage: bun scripts/mint-token.mjs [flags]

  --coin <sym>      Coin, HIP-3 "dex:SYMBOL" allowed        (default ETH)
  --side <l|s>      long or short                           (default long)
  --lev <n>         Leverage; 0 = unknown → notional basis  (default 10)
  --hours <n>       Hold duration, ending at --closed       (default 2)
  --opened <when>   Open time, ms epoch or ISO; wins over --hours
  --closed <when>   Close time, ms epoch or ISO date        (default 10 min ago)
  --entry <px>      Entry price   (default: close nearest openedAt from HL)
  --exit <px>       Exit price    (default: close nearest closedAt from HL)
  --pct <n>         Sealed percent (default: derived from entry/exit/side/lev)
  --origin <url>    Base URL for the printed link           (default http://localhost:3004)
  --offline         Skip the HL candle fetch; requires --entry and --exit
  -h, --help        This text

Key + candle endpoint come from .dev.vars (SHARE_TOKEN_KEY, HL_INFO_URL);
matching environment variables override the file.`;

function fail(message) {
  console.error(`mint-token: ${message}`);
  process.exit(1);
}

/** KEY=VALUE lines, comments and blanks skipped, surrounding quotes stripped. */
function readDevVars(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return {};
  }
  const vars = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) {
      value = value.slice(1, -1);
    }
    vars[key] = value;
  }
  return vars;
}

function parseArgs(argv) {
  const flags = { offline: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      console.log(USAGE);
      process.exit(0);
    }
    if (arg === '--offline') {
      flags.offline = true;
      continue;
    }
    if (!arg.startsWith('--')) fail(`unexpected argument ${arg} (see --help)`);
    const value = argv[i + 1];
    if (value === undefined) fail(`${arg} needs a value (see --help)`);
    i += 1;
    switch (arg) {
      case '--coin': flags.coin = value; break;
      case '--side': flags.side = value; break;
      case '--lev': flags.lev = Number(value); break;
      case '--hours': flags.hours = Number(value); break;
      case '--opened': flags.opened = value; break;
      case '--closed': flags.closed = value; break;
      case '--entry': flags.entry = Number(value); break;
      case '--exit': flags.exit = Number(value); break;
      case '--pct': flags.pct = Number(value); break;
      case '--origin': flags.origin = value; break;
      default: fail(`unknown flag ${arg} (see --help)`);
    }
  }
  return flags;
}

/** Parse a positive finite number as epoch milliseconds, otherwise use Date.parse. */
function parseWhen(text) {
  const asNumber = Number(text);
  if (Number.isFinite(asNumber) && asNumber > 0) return asNumber;
  const asDate = Date.parse(text);
  if (Number.isFinite(asDate)) return asDate;
  fail(`--closed ${text} is neither an ms epoch nor a parseable date`);
}

/** Fetch candleSnapshot closes as {t, p}. */
async function fetchCloses(infoUrl, coin, interval, fromMs, toMs) {
  const res = await fetch(infoUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'accept-encoding': 'gzip' },
    body: JSON.stringify({ type: 'candleSnapshot', req: { coin, interval, startTime: fromMs, endTime: toMs } }),
  });
  if (!res.ok) throw new Error(`candleSnapshot answered HTTP ${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error('candleSnapshot body was not an array');
  const series = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) continue;
    const t = Number(row.t);
    const p = Number(row.c);
    if (Number.isFinite(t) && Number.isFinite(p)) series.push({ t, p });
  }
  return series;
}

/** The close whose timestamp lands nearest `at`. */
function closeNearest(series, at) {
  let best = series[0];
  for (const tick of series) {
    if (Math.abs(tick.t - at) < Math.abs(best.t - at)) best = tick;
  }
  return best.p;
}

const flags = parseArgs(process.argv.slice(2));

const devVars = readDevVars(join(WORKER_ROOT, '.dev.vars'));
const secret = process.env.SHARE_TOKEN_KEY ?? devVars.SHARE_TOKEN_KEY;
if (!secret || secret.trim().length === 0) {
  fail('no SHARE_TOKEN_KEY. Run `cp .env.example .dev.vars` in apps/video first — the token must be signed with the key your `wrangler dev` verifies against.');
}
const infoUrl = process.env.HL_INFO_URL ?? devVars.HL_INFO_URL ?? 'https://api.hyperliquid-testnet.xyz/info';

const coin = flags.coin ?? 'ETH';
const side = flags.side === 's' || flags.side === 'short' ? 'short'
  : flags.side === undefined || flags.side === 'l' || flags.side === 'long' ? 'long'
  : fail(`--side must be long or short, got ${flags.side}`);
const leverage = flags.lev ?? 10;
const hours = flags.hours ?? 2;
if (!Number.isFinite(leverage) || leverage < 0) fail('--lev must be a number >= 0');
if (!Number.isFinite(hours) || hours <= 0) fail('--hours must be a number > 0');

// Default ten minutes back so the replay’s post-close padding has historical candles.
const closedAt = flags.closed !== undefined ? parseWhen(flags.closed) : Date.now() - 10 * 60_000;
const openedAt = flags.opened !== undefined ? parseWhen(flags.opened) : closedAt - hours * 3_600_000;
if (openedAt >= closedAt) fail(`opened (${openedAt}) must be before closed (${closedAt})`);

let entryPx = flags.entry;
let exitPx = flags.exit;
if (entryPx === undefined || exitPx === undefined) {
  if (flags.offline) fail('--offline needs both --entry and --exit; there is nothing to derive them from');
  // Use the shared replay planner’s request window.
  const plan = planReplay(openedAt, closedAt);
  let series;
  try {
    series = await fetchCloses(infoUrl, coin, plan.interval, plan.requestFromMs, plan.requestToMs);
  } catch (error) {
    fail(`could not fetch ${coin} candles from ${infoUrl} (${error.message}). Pass --entry/--exit --offline, or check the endpoint.`);
  }
  if (series.length === 0) {
    fail(`${infoUrl} has no ${coin} candles in this window — likely a coin this cluster does not list (local default is testnet). Try --coin BTC, or pass --entry/--exit --offline.`);
  }
  entryPx ??= closeNearest(series, openedAt);
  exitPx ??= closeNearest(series, closedAt);
}

const movePct = (side === 'long' ? 1 : -1) * ((exitPx - entryPx) / entryPx) * 100;
const pct = flags.pct ?? Math.round(movePct * (leverage > 0 ? leverage : 1) * 100) / 100;

const key = await tradeTokenKey(secret);
const trade = { coin, side, entryPx, exitPx, openedAt, closedAt, leverage, pct, basis: leverage > 0 ? 'm' : 'n' };
const token = await encodeTradeToken(trade, key);

// Verify the token round-trips through the local decoder.
if ((await decodeTradeToken(token, key)) === null) {
  fail('minted a token our own decoder refuses — the codec and this script have diverged');
}

const origin = (flags.origin ?? 'http://localhost:3004').replace(/\/+$/, '');
const basisLabel = trade.basis === 'm' ? `margin (${leverage}x)` : 'notional (leverage unknown)';
console.log(`  coin    ${coin} ${side}`);
const heldHours = Math.round(((closedAt - openedAt) / 3_600_000) * 100) / 100;
console.log(`  window  ${new Date(openedAt).toISOString()} → ${new Date(closedAt).toISOString()} (${heldHours}h)`);
console.log(`  price   ${entryPx} → ${exitPx}`);
console.log(`  pct     ${pct >= 0 ? '+' : ''}${pct}% on ${basisLabel}`);
console.log('');
console.log(`${origin}/t/${token}`);
