import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createStudioServer, recordOptions } from './server.mjs';
import { buildCliCommand, shellQuote } from './studio.js';

const script = {
  name: 'studio-test',
  provenance: 'synthetic',
  coin: 'BTC',
  durationMs: 4000,
  path: [{ t: 0, p: 64000 }, { t: 3000, p: 64300 }],
  events: [{ t: 500, do: 'open', side: 'long' }, { t: 3500, do: 'close' }],
};

describe('tape studio server', () => {
  let server;
  let base;
  let outDir;
  let release;
  let onJobSettled;
  const recorded = [];

  before(async () => {
    outDir = await mkdtemp(join(tmpdir(), 'tape-studio-'));
    // A fake recorder: holds until released, then writes a stand-in MP4 where the real one would go.
    const record = async (options) => {
      recorded.push(options);
      options.log('recording');
      await new Promise((resolve) => {
        release = resolve;
      });
      await writeFile(options.out, 'mp4');
      return { out: options.out, poster: options.out.replace(/\.mp4$/, '.jpg') };
    };
    const log = (line) => {
      if (/\] (?:wrote |failed:)/.test(line)) onJobSettled?.();
    };
    server = createStudioServer({ port: 0, outDir, record, log });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
    const { port } = server.address();
    base = `http://127.0.0.1:${port}`;
  });
  after(async () => {
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    await rm(outDir, { recursive: true, force: true });
  });

  const post = (path, body, origin = base) =>
    fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) });

  test('serves the page and the examples with strict CSP headers', async () => {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    const csp = page.headers.get('content-security-policy') ?? '';
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /object-src 'none'/);
    assert.match(await page.text(), /Tape studio/);
    const examples = await (await fetch(`${base}/api/examples`)).json();
    assert.ok(examples.examples.some((e) => e.file === 'btc-long.json'));
    assert.deepEqual(examples.devices, ['iphone-17-pro', 'story', 'iphone-air']);
  });

  test('compiles a script into a preview, and reports what the parser refuses', async () => {
    const ok = await (await post('/api/compile', { script })).json();
    assert.equal(ok.ok, true);
    assert.equal(ok.points[0][0], 0);
    assert.equal(ok.points.at(-1)[0], script.durationMs / 50);
    assert.ok(ok.high >= ok.low);
    const bad = await (await post('/api/compile', { script: { ...script, provenance: 'real' } })).json();
    assert.deepEqual(bad, { ok: false, error: 'script: provenance must be "synthetic"' });
  });

  test('refuses other origins and other host names', async () => {
    assert.equal((await post('/api/compile', { script }, 'https://example.com')).status, 403);
    assert.equal((await post('/api/compile', { script }, 'null')).status, 403);
    // fetch drops a Host header, so this one goes through node:http.
    const status = await new Promise((resolve, reject) => {
      const req = request(`${base}/`, { headers: { host: 'attacker.example' } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(status, 421);
  });

  test('records one tape at a time and serves the result', async () => {
    const started = await (await post('/api/record', { script, options: { fps: 30, tailMs: 1000 } })).json();
    assert.equal(started.ok, true);
    assert.equal((await post('/api/record', { script })).status, 409);
    assert.equal(recorded[0].url, 'https://bloxwap.app');
    assert.equal(recorded[0].headed, false);
    assert.equal((await (await fetch(`${base}/api/record/${started.id}`)).json()).state, 'running');

    const settled = new Promise((resolve) => {
      onJobSettled = () => {
        onJobSettled = undefined;
        resolve();
      };
    });
    release();
    await settled;
    const job = await (await fetch(`${base}/api/record/${started.id}`)).json();
    assert.equal(job.state, 'done');
    assert.match(job.file, /^studio-test-[a-z0-9]+\.mp4$/);
    const video = await fetch(`${base}/api/record/${started.id}/video`);
    assert.equal(video.headers.get('content-type'), 'video/mp4');
    assert.equal(await video.text(), 'mp4');
  });

  test('rejects a script or options the recorder cannot use', async () => {
    assert.equal((await post('/api/record', { script: { ...script, coin: 'not a coin' } })).status, 400);
    assert.equal((await post('/api/record', { script, options: { device: 'pixel' } })).status, 400);
    assert.equal((await post('/api/record', { script, options: { device: 'toString' } })).status, 400);
    assert.equal((await post('/api/compile', null)).status, 400);
    assert.equal((await post('/api/record', 42)).status, 400);
    assert.equal((await fetch(`${base}/toString`)).status, 404);
    assert.equal((await fetch(`${base}/constructor`)).status, 404);
  });
});

describe('studio recording options', () => {
  test('fills defaults and keeps only the app origin', () => {
    assert.deepEqual(recordOptions({}), { url: 'https://bloxwap.app', device: 'iphone-17-pro', fps: 120, tailMs: 4000, leadInMs: 6000, audio: true, live: false });
    assert.equal(recordOptions({ live: true }).live, true);
    assert.equal(recordOptions({ url: 'http://localhost:3000/trade/BTC' }).url, 'http://localhost:3000');
    assert.equal(recordOptions({ audio: false }).audio, false);
  });

  test('refuses other protocols, prototype keys and out-of-range numbers', () => {
    assert.throws(() => recordOptions({ url: 'file:///etc/passwd' }), /http or https/);
    assert.throws(() => recordOptions({ device: 'toString' }), /device/);
    assert.throws(() => recordOptions({ device: 'constructor' }), /device/);
    assert.throws(() => recordOptions({ fps: 480 }), /fps/);
    assert.throws(() => recordOptions({ tailMs: -1 }), /tailMs/);
  });
});

describe('studio client security hardening', () => {
  test('POSIX-quotes CLI arguments and rejects invalid script names', () => {
    assert.equal(shellQuote("a'b; $(id)"), "'a'\\''b; $(id)'");
    assert.equal(
      buildCliCommand('btc-long', {
        url: "http://localhost:3000/trade?a='1'&b=$(whoami)",
        device: 'story',
        fps: 60,
        live: true,
        tailMs: 2500,
        audio: false,
      }),
      "bun run tape -- --script 'btc-long.json' --url 'http://localhost:3000/trade?a='\\''1'\\''&b=$(whoami)' --device 'story' --fps '60' --live --tail '2500' --no-audio",
    );
    assert.throws(() => buildCliCommand('demo; echo pwned #', { url: 'https://bloxwap.app', device: 'iphone-17-pro', fps: 120, tailMs: 4000, audio: true }), /Invalid script name/);
  });

  test('never assigns innerHTML and validates imported JSON through /api/compile before loading', async () => {
    const src = await readFile(join(dirname(fileURLToPath(import.meta.url)), 'studio.js'), 'utf8');
    assert.equal(/\.innerHTML\s*=/.test(src), false);
    assert.match(src, /fetch\('\/api\/compile'/);
    assert.match(src, /\$\('copy'\)\.disabled\s*=\s*true/);
  });
});
