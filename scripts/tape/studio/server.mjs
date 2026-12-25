#!/usr/bin/env node
// bun run tape:studio — a local page for writing tape scripts and recording them.
// The page edits a script, previews the compiled price path, and asks this server to record it with
// the same recorder `bun run tape` uses. It listens on 127.0.0.1 only and refuses requests from any
// other origin, because a request here launches a browser and writes files.

import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { compileTape } from '../compile.mjs';
import { DEVICES, recordTape } from '../record.mjs';
import { parseTapeScript } from '../script.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLES = join(HERE, '..', 'examples');
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/studio.js': ['studio.js', 'text/javascript; charset=utf-8'],
  '/studio.css': ['studio.css', 'text/css; charset=utf-8'],
};
const MAX_BODY = 256 * 1024;
/** Points sent to the page for the preview chart. */
const PREVIEW_POINTS = 800;
const DEFAULT_APP_URL = 'https://bloxwap.app';

/**
 * Recording options from the page, checked here because they reach a browser and ffmpeg.
 * @param {unknown} raw
 */
export function recordOptions(raw) {
  const o = typeof raw === 'object' && raw !== null ? /** @type {Record<string, unknown>} */ (raw) : {};
  const url = new URL(typeof o.url === 'string' && o.url ? o.url : DEFAULT_APP_URL);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('app URL must be http or https');
  const device = typeof o.device === 'string' ? o.device : 'iphone-17-pro';
  if (!Object.hasOwn(DEVICES, device)) throw new Error(`device must be one of ${Object.keys(DEVICES).join(', ')}`);
  const number = (key, fallback, min, max) => {
    const n = o[key] === undefined ? fallback : Number(o[key]);
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${key} must be between ${min} and ${max}`);
    return n;
  };
  return {
    url: url.origin,
    device: /** @type {keyof typeof DEVICES} */ (device),
    fps: number('fps', 120, 1, 240),
    tailMs: number('tailMs', 4000, 0, 15_000),
    leadInMs: number('leadInMs', 6000, 0, 30_000),
    audio: o.audio !== false,
    live: o.live === true,
  };
}

/** Evenly thinned bids for the chart, always keeping the last. */
function preview(bids) {
  const stride = Math.max(1, Math.ceil(bids.length / PREVIEW_POINTS));
  const out = [];
  for (let i = 0; i < bids.length; i += stride) out.push([i, bids[i]]);
  if (out.at(-1)?.[0] !== bids.length - 1) out.push([bids.length - 1, bids.at(-1)]);
  return out;
}

/** @param {unknown} input */
export function compileForStudio(input) {
  const script = parseTapeScript(input);
  const tape = compileTape(script);
  let low = tape.bids[0];
  let high = tape.bids[0];
  for (let i = 1; i < tape.bids.length; i += 1) {
    if (tape.bids[i] < low) low = tape.bids[i];
    if (tape.bids[i] > high) high = tape.bids[i];
  }
  return {
    script,
    stepMs: tape.stepMs,
    tick: tape.tick,
    first: tape.bids[0],
    last: tape.bids.at(-1),
    low,
    high,
    points: preview(tape.bids),
  };
}

/**
 * @param {{ port: number, outDir: string, record?: typeof recordTape, log?: (line: string) => void }} config
 */
export function createStudioServer(config) {
  const record = config.record ?? recordTape;
  const log = config.log ?? (() => {});
  /** @type {Map<string, { id: string, state: 'running' | 'done' | 'failed', log: string[], error?: string, out?: string, poster?: string, name: string }>} */
  const jobs = new Map();
  let running = null;
  let counter = 0;
  const allowedFor = (port) => ({
    origins: new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]),
    hosts: new Set([`127.0.0.1:${port}`, `localhost:${port}`]),
  });
  let { origins, hosts } = allowedFor(config.port);

  const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' https://api.hyperliquid.xyz; img-src 'self'; media-src 'self'; object-src 'none'; base-uri 'none'";
  const send = (res, status, body, type = 'application/json; charset=utf-8') => {
    res.writeHead(status, {
      'content-type': type,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': CSP,
    });
    res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
  };
  const fail = (res, status, error) => send(res, status, { ok: false, error });

  async function readJson(req) {
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) throw Object.assign(new Error('send JSON'), { status: 415 });
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw Object.assign(new Error('request too large'), { status: 413 });
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw Object.assign(new Error('request is not JSON'), { status: 400 });
    }
  }

  async function sendFile(res, path, type) {
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) return fail(res, 404, 'not found');
    res.writeHead(200, { 'content-type': type, 'content-length': info.size, 'cache-control': 'no-store' });
    createReadStream(path).pipe(res);
  }

  function startJob(script, options) {
    const id = `${Date.now().toString(36)}${(counter++).toString(36)}`;
    const job = { id, state: /** @type {const} */ ('running'), log: [], name: script.name };
    jobs.set(id, job);
    running = id;
    const out = join(config.outDir, `${script.name}-${id}.mp4`);
    const line = (text) => {
      job.log.push(text);
      log(`[${id}] ${text}`);
    };
    record({ script, tape: compileTape(script), out, keepFrames: false, headed: false, log: line, ...options })
      .then((result) => Object.assign(job, { state: 'done', out: result.out, poster: result.poster }))
      .catch((error) => Object.assign(job, { state: 'failed', error: error instanceof Error ? error.message : String(error) }))
      .finally(() => {
        running = null;
        line(job.state === 'done' ? `wrote ${job.out}` : `failed: ${job.error}`);
      });
    return job;
  }

  const server = createServer(async (req, res) => {
    try {
      // A page on another site, or a rebound DNS name, must not reach a server that launches browsers.
      if (!hosts.has(String(req.headers.host))) return fail(res, 421, 'unexpected host');
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
      if (req.method === 'POST' && !origins.has(String(req.headers.origin))) return fail(res, 403, 'cross-origin request refused');

      if (req.method === 'GET' && Object.hasOwn(STATIC, url.pathname)) {
        const [file, type] = STATIC[url.pathname];
        return send(res, 200, await readFile(join(HERE, file), 'utf8'), type);
      }
      if (req.method === 'GET' && url.pathname === '/api/examples') {
        const files = (await readdir(EXAMPLES)).filter((f) => f.endsWith('.json')).sort();
        const examples = await Promise.all(files.map(async (f) => ({ file: f, script: JSON.parse(await readFile(join(EXAMPLES, f), 'utf8')) })));
        return send(res, 200, { ok: true, examples, devices: Object.keys(DEVICES), defaults: recordOptions({}) });
      }
      if (req.method === 'POST' && url.pathname === '/api/compile') {
        const body = await readJson(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(res, 400, 'request body must be a JSON object');
        try {
          return send(res, 200, { ok: true, ...compileForStudio(body.script) });
        } catch (error) {
          return send(res, 200, { ok: false, error: error instanceof Error ? error.message : String(error) });
        }
      }
      if (req.method === 'POST' && url.pathname === '/api/record') {
        const body = await readJson(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(res, 400, 'request body must be a JSON object');
        if (running) return fail(res, 409, 'a recording is already running');
        let script;
        let options;
        try {
          script = parseTapeScript(body.script);
          options = recordOptions(body.options);
        } catch (error) {
          return fail(res, 400, error instanceof Error ? error.message : String(error));
        }
        const job = startJob(script, options);
        return send(res, 202, { ok: true, id: job.id });
      }
      const match = /^\/api\/record\/([a-z0-9]+)(?:\/(video|poster))?$/.exec(url.pathname);
      if (req.method === 'GET' && match) {
        const job = jobs.get(match[1]);
        if (!job) return fail(res, 404, 'no such recording');
        if (match[2] === 'video') return job.out ? sendFile(res, job.out, 'video/mp4') : fail(res, 404, 'not recorded yet');
        if (match[2] === 'poster') return job.poster ? sendFile(res, job.poster, 'image/jpeg') : fail(res, 404, 'not recorded yet');
        return send(res, 200, {
          ok: true,
          state: job.state,
          log: job.log,
          error: job.error,
          file: job.out ? basename(job.out) : undefined,
          path: job.out,
        });
      }
      return fail(res, 404, 'not found');
    } catch (error) {
      const status = typeof error?.status === 'number' ? error.status : 500;
      return fail(res, status, error instanceof Error ? error.message : String(error));
    }
  });
  server.on('listening', () => {
    const addr = server.address();
    if (addr && typeof addr === 'object') ({ origins, hosts } = allowedFor(addr.port));
  });
  return server;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { values } = parseArgs({ options: { port: { type: 'string', default: '3917' }, out: { type: 'string', default: 'artifacts/tape/studio' } } });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('--port must be a port number');
  const server = createStudioServer({ port, outDir: resolve(values.out), log: (line) => console.log(line) });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Tape studio: http://127.0.0.1:${port}/  (recordings go to ${resolve(values.out)})`);
  });
}
