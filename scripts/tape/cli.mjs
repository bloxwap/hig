#!/usr/bin/env node
// npm run tape -- --script scripts/tape/examples/btc-long.json
// Records the web app's trade screen while a scripted price plays for one coin.

import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { compileTape } from './compile.mjs';
import { DEVICES, recordTape } from './record.mjs';
import { parseTapeScript } from './script.mjs';

const USAGE = `Usage: npm run tape -- --script <file.json> [options]

  --script <path>     tape script (see scripts/tape/README.md)
  --url <origin>      web app origin (default https://bloxwap.app; http://localhost:3000 for dev)
  --out <path>        output MP4 (default artifacts/tape/<name>.mp4)
  --device <name>     ${Object.keys(DEVICES).join(' | ')} (default iphone-17-pro = 1206×2622)
  --fps <n>           output frame rate (default 120); every frame is a distinct moment
  --live              capture in real time with the screencast: fast, but ~30 uneven fps (drafts)
  --lead-in <ms>      idle time on the start price before recording (default 6000)
  --tail <ms>         extra time recorded after durationMs (default 1500)
  --headed            show the browser
  --keep-frames       keep the captured JPEG frames
  --no-audio          leave out the app's sounds (default: captured, muxed as AAC-LC)
  --dry-run           validate and compile only; print the path summary`;

async function main() {
  const { values } = parseArgs({
    options: {
      script: { type: 'string' },
      url: { type: 'string', default: 'https://bloxwap.app' },
      out: { type: 'string' },
      device: { type: 'string', default: 'iphone-17-pro' },
      fps: { type: 'string', default: '120' },
      live: { type: 'boolean', default: false },
      'lead-in': { type: 'string', default: '6000' },
      tail: { type: 'string', default: '1500' },
      headed: { type: 'boolean', default: false },
      'keep-frames': { type: 'boolean', default: false },
      'no-audio': { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help || !values.script) {
    console.log(USAGE);
    process.exit(values.help ? 0 : 2);
  }
  if (!(values.device in DEVICES)) throw new Error(`unknown device ${values.device}`);
  const number = (key) => {
    const n = Number(values[key]);
    if (!Number.isFinite(n) || n < 0) throw new Error(`--${key} must be a non-negative number`);
    return n;
  };

  const script = parseTapeScript(JSON.parse(await readFile(values.script, 'utf8')));
  const tape = compileTape(script);
  const low = Math.min(...tape.bids);
  const high = Math.max(...tape.bids);
  console.log(
    `${script.name}: ${script.coin} ${tape.bids[0]} → ${tape.bids.at(-1)} over ${script.durationMs} ms ` +
      `(${tape.bids.length} steps, range ${low}–${high}, tick ${tape.tick}, ${script.events.length} taps)`,
  );
  if (values['dry-run']) return;

  const result = await recordTape({
    script,
    tape,
    url: values.url,
    out: values.out ?? `artifacts/tape/${script.name}.mp4`,
    device: /** @type {keyof typeof DEVICES} */ (values.device),
    fps: Math.min(240, number('fps') || 120),
    live: values.live,
    leadInMs: number('lead-in'),
    tailMs: number('tail'),
    headed: values.headed,
    keepFrames: values['keep-frames'],
    audio: !values['no-audio'],
    log: (line) => console.log(line),
  });
  console.log(`wrote ${result.out} (${result.width}×${result.height}) and ${basename(result.poster)}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
