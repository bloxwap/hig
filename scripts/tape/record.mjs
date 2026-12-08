// Drive the web app in a phone-sized headless Chromium, play a compiled tape into it, tap the real
// UP / DOWN / CLOSE controls at the scripted times, and capture the screen; ffmpeg turns the frames
// into a constant-frame-rate H.264 MP4.
//
// Two capture modes:
//   exact (default) — clock.mjs takes over the page's time. Each frame advances it by exactly 1/fps
//         and is then screenshotted, so every frame is a distinct, evenly spaced moment at any frame
//         rate (120 fps included). Taps land on their frame, and the sounds are rendered offline on
//         the same clock. Slower than real time: about 0.15 s of work per frame at 1206×2622.
//   live  — the DevTools screencast in real time (audio-tap.mjs for sound). Fast, but Chromium
//         delivers ~30 uneven frames a second, so motion judders; use it for drafts.

import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { installAudioTap } from './audio-tap.mjs';
import { installClock } from './clock.mjs';
import { installTape } from './inject.mjs';

const require = createRequire(import.meta.url);

/**
 * Phone frames. `iphone-17-pro` (the default) and `iphone-air` are each device's own geometry;
 * `story` is exactly 1080×1920 (9:16).
 */
export const DEVICES = {
  'iphone-17-pro': { viewport: { width: 402, height: 874 }, deviceScaleFactor: 3 },
  story: { viewport: { width: 432, height: 768 }, deviceScaleFactor: 2.5 },
  'iphone-air': { viewport: { width: 420, height: 912 }, deviceScaleFactor: 3 },
};

const HL_HOSTS = ['api.hyperliquid.xyz', 'api.hyperliquid-testnet.xyz'];
const OPEN_LABEL = { long: 'UP', short: 'DOWN' };

/**
 * Local storage the page reads at boot: no welcome sheet, analytics declined (no consent sheet over
 * the controls and no automated traffic in product analytics), sound on, the post-Demo signup
 * prompt marked as already shown (so the payout toast is the only banner at the close), and the
 * script's Demo sizing.
 * @param {{ balanceUsd: number | null, notionalUsd: number | null }} demo
 */
function seedStorage(demo) {
  try {
    localStorage.setItem('hold:onboarded', '1');
    localStorage.setItem('bloxwap:analytics-consent:v1', 'denied');
    localStorage.setItem('bloxwap:analytics-consent-at:v1', JSON.stringify({ state: 'denied', at: Date.now() }));
    localStorage.setItem('hold:signup-toast-prompted', '1');
    localStorage.setItem('hold:muted', '0');
    if (demo.balanceUsd != null) localStorage.setItem('hold:sim-balance', String(demo.balanceUsd));
    if (demo.notionalUsd != null) {
      localStorage.setItem('hold:notional', String(demo.notionalUsd));
      localStorage.setItem('hold:notional-maxed', 'false');
    }
  } catch {
    // Storage denied: the run still works, with the app's defaults.
  }
}

/** @param {string[]} args */
function run(command, args) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolvePromise(undefined) : reject(new Error(`${command} exited ${code}\n${stderr.slice(-2000)}`))));
  });
}

/**
 * ffconcat list from stamped frames: each frame lasts until the next one, the last until `endSec`.
 * Frames before `startSec` are dropped except the newest of them, which becomes frame zero.
 * @param {{ file: string, ts: number }[]} frames
 * @param {number} startSec
 * @param {number} endSec
 */
export function concatList(frames, startSec, endSec) {
  const sorted = [...frames].sort((a, b) => a.ts - b.ts);
  let first = sorted.findIndex((frame) => frame.ts >= startSec);
  if (first === -1) first = sorted.length;
  const kept = sorted.slice(Math.max(0, first - 1)).filter((frame) => frame.ts <= endSec);
  if (kept.length === 0) throw new Error('no frames were captured inside the tape window');
  const lines = ['ffconcat version 1.0'];
  kept.forEach((frame, index) => {
    const from = Math.max(frame.ts, startSec);
    const to = index + 1 < kept.length ? Math.max(kept[index + 1].ts, startSec) : endSec;
    const duration = to - from;
    if (duration <= 0) return;
    lines.push(`file '${frame.file}'`, `duration ${duration.toFixed(6)}`);
  });
  // The concat demuxer ignores the last entry's duration unless the file is listed again.
  lines.push(`file '${kept[kept.length - 1].file}'`);
  return lines.join('\n') + '\n';
}

/**
 * ffmpeg arguments for the final MP4: H.264 from the frame list and, unless audio is off, an AAC-LC
 * track (the one MP4 audio codec X accepts). The page audio is delayed by the time between the
 * tape's start and the first sound, padded to the video's length, and replaced by silence when
 * the page played none.
 * @param {{ listPath: string, audioPath: string | null, offsetMs: number, durationSec: number, fps: number, width: number, height: number, out: string, withAudio: boolean }} o
 */
export function muxArgs(o) {
  const video = `fps=${o.fps},scale=${o.width - (o.width % 2)}:${o.height - (o.height % 2)}:flags=lanczos,format=yuv420p`;
  const args = ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', o.listPath];
  if (o.withAudio) {
    if (o.audioPath) args.push('-i', o.audioPath);
    else args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
  }
  args.push('-vf', video, '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-profile:v', 'high');
  if (o.withAudio) {
    const delay = Math.round(o.offsetMs);
    const filters = [...(o.audioPath && delay > 0 ? [`adelay=${delay}:all=1`] : []), 'apad', 'aresample=48000'];
    args.push('-af', filters.join(','), '-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-profile:a', 'aac_low', '-b:a', '192k', '-ac', '2');
  } else {
    args.push('-an');
  }
  args.push('-t', o.durationSec.toFixed(3), '-movflags', '+faststart', o.out);
  return args;
}

/**
 * Frame-exact capture on the page's virtual clock (clock.mjs). Frame i shows tape time i/fps. Taps are
 * touches at the control's center, sent just before the frame they fall on.
 * @param {{ page: any, context: any, script: import('./script.mjs').TapeScript, tailMs: number, fps: number, workDir: string, audio: boolean, log: (line: string) => void }} o
 */
async function captureExact({ page, context, script, tailMs, fps, workDir, audio, log }) {
  const framesDir = join(workDir, 'frames');
  await mkdir(framesDir, { recursive: true });
  const cdp = await context.newCDPSession(page);
  const stepMs = 1000 / fps;
  const totalMs = script.durationMs + tailMs;
  const count = Math.round((totalMs / 1000) * fps);
  const startVirtual = await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__clock.manual();
    w.__tape.start();
    return w.__clock.now();
  });
  log(`recording ${totalMs} ms frame by frame: ${count} frames at ${fps} fps`);
  const pending = [...script.events].sort((a, b) => a.t - b.t);
  /** @type {{ file: string, ts: number }[]} */
  const frames = [];
  const writes = [];
  const began = Date.now();
  for (let i = 0; i < count; i += 1) {
    const t = i * stepMs;
    while (pending.length && pending[0].t <= t) {
      const event = /** @type {any} */ (pending.shift());
      const name = event.do === 'open' ? OPEN_LABEL[event.side] : 'CLOSE';
      const box = await page.getByRole('button', { name, exact: true }).boundingBox({ timeout: 3_000 }).catch(() => null);
      if (!box) throw new Error(`${name} at ${event.t} ms: the control is not on screen`);
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      log(`  ${String(event.t).padStart(6)} ms  tapped ${name} (frame ${i})`);
    }
    if (i > 0) await page.evaluate((ms) => /** @type {any} */ (window).__clock.step(ms), stepMs);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, optimizeForSpeed: true });
    const file = join(framesDir, `f${String(i).padStart(6, '0')}.jpg`);
    frames.push({ file, ts: i / fps });
    writes.push(writeFile(file, Buffer.from(data, 'base64')));
    if (i > 0 && i % (fps * 5) === 0) log(`  ${(t / 1000).toFixed(0)} s of ${(totalMs / 1000).toFixed(0)} captured (${((Date.now() - began) / 1000).toFixed(0)} s so far)`);
  }
  await Promise.all(writes);
  log(`captured ${count} frames in ${((Date.now() - began) / 1000).toFixed(0)} s`);
  let audioPath = null;
  if (audio) {
    const sound = await page.evaluate(([from, ms]) => /** @type {any} */ (window).__clock.renderAudio(from, ms), [startVirtual, totalMs]);
    if (sound) {
      audioPath = join(workDir, 'audio.wav');
      await writeFile(audioPath, Buffer.from(sound.base64, 'base64'));
      log(`rendered the app's sounds offline (${sound.contexts} context${sound.contexts === 1 ? '' : 's'})`);
    } else {
      log('the page played no audio: the MP4 gets a silent track');
    }
  }
  return { frames, audioPath };
}

/**
 * @param {{
 *   script: import('./script.mjs').TapeScript,
 *   tape: import('./compile.mjs').CompiledTape,
 *   url: string,
 *   out: string,
 *   device: keyof typeof DEVICES,
 *   fps: number,
 *   leadInMs: number,
 *   tailMs: number,
 *   headed: boolean,
 *   keepFrames: boolean,
 *   audio: boolean,
 *   live?: boolean,
 *   log: (line: string) => void,
 * }} options
 */
export async function recordTape(options) {
  const { script, tape, device, fps, leadInMs, tailMs, log } = options;
  const { chromium } = require('playwright-core');
  const frame = DEVICES[device];
  const width = Math.round(frame.viewport.width * frame.deviceScaleFactor);
  const height = Math.round(frame.viewport.height * frame.deviceScaleFactor);
  const workDir = await mkdtemp(join(tmpdir(), `tape-${script.name}-`));
  const out = resolve(options.out);
  // Sounds are captured inside the page (audio-tap.mjs), so Playwright's --mute-audio stays on and
  // nothing plays through the machine's speakers. The autoplay flag keeps the AudioContext running
  // before the first tap.
  const browser = await chromium.launch({ headless: !options.headed, args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const context = await browser.newContext({
      ...frame,
      isMobile: true,
      hasTouch: true,
      locale: 'en-US',
      colorScheme: 'dark',
      serviceWorkers: 'block',
    });
    // PostHog's own hosts only: a URL match would also block the app's chunk that bundles
    // posthog-js (dev chunk names spell it out), and the app would never boot.
    await context.route((url) => url.hostname.includes('posthog'), (route) => route.abort());
    const exact = !options.live;
    // Generous room for the page's load before the tape: the offline soundtrack starts at page load.
    if (exact) await context.addInitScript(installClock, { audio: options.audio, audioSeconds: 300 + (leadInMs + script.durationMs + tailMs) / 1000 });
    await context.addInitScript(seedStorage, script.demo);
    if (options.audio && !exact) await context.addInitScript(installAudioTap);
    await context.addInitScript(installTape, { ...tape, hosts: HL_HOSTS, idleBps: Math.max(1, script.noise.bps / 2) });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    const target = new URL(`/trade/${encodeURIComponent(script.coin)}`, options.url).href;
    log(`loading ${target}`);
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 60_000 });

    // Ready = the open control is enabled and the market pill reads the tape, not the market.
    const openButton = page.getByRole('button', { name: 'UP', exact: true });
    // Generous: a dev server's first client load in a fresh profile can take most of a minute.
    await openButton.waitFor({ state: 'visible', timeout: 120_000 }).catch(async (error) => {
      const shot = out.replace(/\.mp4$/i, '') + '.not-ready.png';
      await mkdir(dirname(shot), { recursive: true });
      await page.screenshot({ path: shot }).catch(() => {});
      throw new Error(`the UP control never appeared (screenshot: ${shot}): ${error.message.split('\n')[0]}`);
    });
    const tapeMid = await page.evaluate(() => /** @type {any} */ (window).__tape?.mid?.());
    if (typeof tapeMid !== 'number') throw new Error('the tape did not install in the page');
    const pill = page.getByRole('button', { name: new RegExp(`^${script.coin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} at \\$`) });
    await page
      .waitForFunction(
        ([label, expected]) => {
          const el = [...document.querySelectorAll('button[aria-label]')].find((b) => b.getAttribute('aria-label')?.startsWith(label));
          const shown = Number(el?.getAttribute('aria-label')?.match(/\$([\d.,]+?)\.?\s/)?.[1]?.replace(/,/g, ''));
          return Number.isFinite(shown) && Math.abs(shown / expected - 1) < 0.002;
        },
        [`${script.coin} at $`, tapeMid],
        { timeout: 20_000, polling: 250 },
      )
      .catch(async (error) => {
        const shown = await pill.getAttribute('aria-label', { timeout: 1_000 }).catch(() => null);
        throw new Error(`the market pill never showed the tape price ${tapeMid} (it reads ${JSON.stringify(shown)}): ${error.message}`);
      });
    log(`tape is live in the page (${await pill.getAttribute('aria-label')}); lead-in ${leadInMs} ms`);
    if (options.audio) {
      // The app builds its AudioContext on the first pointerdown, and the sound of that first
      // gesture is lost while the context starts. Wake it now with an untrusted event (it presses
      // nothing) so the scripted UP tap is heard.
      await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerdown')));
    }
    await page.waitForTimeout(leadInMs);

    if (exact) {
      const result = await captureExact({ page, context, script, tailMs, fps, workDir, audio: options.audio, log });
      if (pageErrors.length) log(`page errors during the run:\n  ${pageErrors.slice(0, 5).join('\n  ')}`);
      const durationSec = result.frames.length / fps;
      const listPath = join(workDir, 'frames.ffconcat');
      await writeFile(listPath, concatList(result.frames, 0, durationSec));
      await mkdir(dirname(out), { recursive: true });
      await run('ffmpeg', muxArgs({ listPath, audioPath: result.audioPath, offsetMs: 0, durationSec, fps, width, height, out, withAudio: options.audio }));
      const poster = out.replace(/\.mp4$/i, '') + '.jpg';
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-0.1', '-i', out, '-frames:v', '1', '-q:v', '2', poster]);
      return { out, poster, frames: result.frames.length, width, height, workDir };
    }

    const framesDir = join(workDir, 'frames');
    await mkdir(framesDir, { recursive: true });
    /** @type {{ file: string, ts: number }[]} */
    const frames = [];
    const writes = [];
    const cdp = await context.newCDPSession(page);
    let firstFrame;
    const gotFirstFrame = new Promise((r) => {
      firstFrame = r;
    });
    cdp.on('Page.screencastFrame', (event) => {
      const file = join(framesDir, `f${String(frames.length).padStart(6, '0')}.jpg`);
      frames.push({ file, ts: event.metadata.timestamp });
      writes.push(writeFile(file, Buffer.from(event.data, 'base64')));
      cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {});
      firstFrame();
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
    await gotFirstFrame;

    const startedWallMs = await page.evaluate(() => {
      const w = /** @type {any} */ (window);
      w.__tapeAudio?.start();
      return w.__tape.start();
    });
    const t0 = Date.now();
    log(`recording ${script.durationMs + tailMs} ms`);

    const tapErrors = [];
    const taps = script.events.map(
      (event) =>
        new Promise((resolveTap) => {
          setTimeout(async () => {
            const name = event.do === 'open' ? OPEN_LABEL[event.side] : 'CLOSE';
            const at = Date.now() - t0;
            try {
              await page.getByRole('button', { name, exact: true }).tap({ timeout: 3_000 });
              log(`  ${String(event.t).padStart(6)} ms  tapped ${name} (late ${at - event.t} ms)`);
            } catch (error) {
              tapErrors.push(`${name} at ${event.t} ms: ${error instanceof Error ? error.message.split('\n')[0] : error}`);
            }
            resolveTap(undefined);
          }, Math.max(0, event.t - (Date.now() - t0)));
        }),
    );
    await Promise.all(taps);
    await page.waitForTimeout(Math.max(0, script.durationMs + tailMs - (Date.now() - t0)));
    await cdp.send('Page.stopScreencast');
    await Promise.all(writes);
    const audio = options.audio ? await page.evaluate(() => /** @type {any} */ (window).__tapeAudio?.stop() ?? null) : null;
    if (tapErrors.length) throw new Error(`taps failed:\n  ${tapErrors.join('\n  ')}`);
    if (pageErrors.length) log(`page errors during the run:\n  ${pageErrors.slice(0, 5).join('\n  ')}`);

    const startSec = startedWallMs / 1000;
    const endSec = startSec + (script.durationMs + tailMs) / 1000;
    const inWindow = frames.filter((f) => f.ts >= startSec && f.ts <= endSec).length;
    log(`captured ${inWindow} frames in the window (${(inWindow / ((endSec - startSec) || 1)).toFixed(1)} fps)`);

    const listPath = join(workDir, 'frames.ffconcat');
    await writeFile(listPath, concatList(frames, startSec, endSec));
    await mkdir(dirname(out), { recursive: true });
    let audioPath = null;
    if (audio) {
      audioPath = join(workDir, 'audio.webm');
      await writeFile(audioPath, Buffer.from(audio.base64, 'base64'));
      log(`captured ${(audio.base64.length * 0.75 / 1024).toFixed(0)} KB of page audio (starts +${Math.round(audio.offsetMs)} ms, ${audio.contexts} context${audio.contexts === 1 ? '' : 's'})`);
    } else if (options.audio) {
      log('the page played no audio: the MP4 gets a silent track');
    }
    await run('ffmpeg', muxArgs({ listPath, audioPath, offsetMs: audio?.offsetMs ?? 0, durationSec: endSec - startSec, fps, width, height, out, withAudio: options.audio }));
    // A poster from the final frame of the run.
    const poster = out.replace(/\.mp4$/i, '') + '.jpg';
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-0.1', '-i', out, '-frames:v', '1', '-q:v', '2', poster]);
    return { out, poster, frames: inWindow, width, height, workDir };
  } finally {
    await browser.close();
    if (!options.keepFrames) await rm(workDir, { recursive: true, force: true });
    else log(`frames kept in ${workDir}`);
  }
}
