# tape: scripted trade videos from the real web app

`npm run tape` records the web app's trade screen in a phone-sized headless Chromium while a
**scripted price** plays for one coin. It taps the real UP / DOWN / CLOSE controls at the times
the script gives. The output is an H.264 MP4 with the app's own sounds as AAC-LC (the payout
chimes while P&L climbs, the tap and win cues), plus a poster JPEG.

```sh
npm run tape -- --script scripts/tape/examples/btc-long.json
# → artifacts/tape/btc-long.mp4 (1206×2622, the iPhone 17 Pro's screen, 120 fps) and artifacts/tape/btc-long.jpg
npm run tape -- --script my.json --url http://localhost:3000 --device story --headed  # 1080×1920 (9:16)
```

Needs `ffmpeg` on PATH and the Playwright Chromium that `playwright-core` (a HIG dev dependency through Playwright)
resolves. Each frame is rendered on its own (see Capture below), so a 24 s take at 120 fps takes about
5½ minutes on an M-series Mac; `--live` records in real time instead, for drafts.

Copied on 2026-12-08 from the monorepo's `tooling/scripts/tape/`, unchanged apart from paths, so it can grow a
UI here. `npm run tape:studio` is that UI (see Studio below).

## Studio

`npm run tape:studio` opens a local page at http://127.0.0.1:3917/ for writing and recording tapes
without editing JSON:

- Start from an example, a JSON file or a shape preset (Rally, Dump, Fakeout, scaled by Move %),
  and move the start to the coin's current Hyperliquid price with **Use live price**.
- Edit keyframes in the table or drag them on the chart; drag the UP/DOWN and CLOSE lines to move
  the taps. The chart is the compiled tape, made by the same `compileTape` the recorder uses, and
  the summary shows the price move while the position is held.
- **Record** runs `recordTape` and plays the MP4 on the page when it is done. Recordings go to
  `artifacts/tape/studio/`. **Download script** saves the JSON for `npm run tape`, and
  **Copy CLI command** copies the matching command.

The studio records at 120 fps with a 4 s tail by default (the CLI uses 1.5 s), so the payout toast
and confetti stay on screen. Its **Fast draft** box is `--live`. It records one tape at a time. The server listens on 127.0.0.1 only and
refuses requests whose `Host` or `Origin` is not the studio itself, because a request launches a
browser and writes files. `--port` and `--out` change the port and the output folder.

## Capture

By default tape owns the page's clock (`clock.mjs`, installed before any app code). While the app
loads, the clock follows real time. When recording starts it stops, and each frame moves it forward
by exactly 1/fps: due timers run, animation-frame callbacks run once, and every CSS and Web Animation
is seeked to the new time. Then the frame is screenshotted. Each frame is a distinct moment, evenly
spaced, however long the screenshot takes, so 120 fps is real 120 fps. Taps are touches at the
control's center, sent on the frame they fall on.

The app's `AudioContext` becomes an `OfflineAudioContext` on the same clock. Sounds are scheduled into
it as they play and rendered after the last frame, so each cue lines up with the frame that caused
it. Chrome's own frame control (`HeadlessExperimental.beginFrame`) would do this natively, but it is
not supported on macOS.

`--live` uses the DevTools screencast and records page audio with a MediaRecorder in real time
instead. It is about four times faster and judders.

## How it works

Nothing in the app knows about tapes. `inject.mjs` is installed with Playwright's
`addInitScript`, so it runs before any app code. It wraps `WebSocket` and `fetch` and rewrites
only what concerns the taped coin on Hyperliquid's hosts:

| Source | What happens to the taped coin |
| --- | --- |
| WS `bbo` | Real frames dropped; a synthetic top of book sent every `stepMs` to each subscribed socket |
| WS `l2Book` | Snapshots replaced with a 20-level ladder around the tape |
| WS `allMids` | The coin's mid replaced; every other market stays real |
| WS `trades` / `activeAssetCtx` / `candle` | Prices moved onto the tape |
| WS `post` and HTTP `POST /info` | `allMids`, `l2Book`, `candleSnapshot` (real candles rescaled so the last close meets the tape), `metaAndAssetCtxs` |

**Sound.** The app synthesizes its cues with Web Audio, so `audio-tap.mjs` (also an init script)
duplicates every connection to the speakers into a `MediaRecorder` stream. The app's graph is
untouched, and Playwright's `--mute-audio` keeps the machine silent while it records. The take
starts with the tape, is muxed as AAC-LC 48 kHz stereo (the one MP4 audio codec X accepts), and is
a silent AAC track if the page played nothing. `--no-audio` drops the track.

Every other market, the signal stream and the app's own logic run as they do for any visitor.
That includes Demo P&L, the win toast and the confetti. A fresh browser profile is logged out,
so the app trades in **Demo**: the tool never places a real order.

The run:

1. Load `/trade/<coin>`. Seeded storage skips the welcome sheet, declines analytics (no consent
   sheet over the controls, and no bot traffic in product analytics), turns sound on, marks the
   post-Demo "Sign up / Sign in" prompt as already shown (so the payout toast is the only banner at
   the close), and applies `demo` sizing. PostHog hosts are blocked.
2. Wait until UP is visible and the market pill reads the tape's price. If the pill still shows
   the real market, the run fails rather than recording it.
3. Idle on the first keyframe for `--lead-in` ms, so the chart's history is the tape's own. An
   untrusted `pointerdown` wakes the app's AudioContext first, or the first tap would be silent.
4. Stop the page clock (or, with `--live`, start the screencast), call `window.__tape.start()`, and
   step frame by frame, tapping on each event's frame.
5. Trim to the start stamp and encode a constant-frame-rate MP4 from Chromium's frame timestamps.

## Script format

```jsonc
{
  "name": "btc-long",              // output file name (default: the coin)
  "provenance": "synthetic",       // required: these prices never traded
  "coin": "BTC",                   // Hyperliquid coin; HIP-3 names like "xyz:TSLA" work too
  "durationMs": 20000,             // ≤ 120000
  "stepMs": 50,                    // time resolution of the path (default 50, min 50)
  "path": [                        // keyframes the price passes through exactly
    { "t": 0, "p": 64000 },        // first keyframe at t = 0
    { "t": 5000, "p": 64090, "ease": "ease" },     // ease (default) | linear | spring
    { "t": 15000, "p": 64420, "ease": "spring" }   // the price holds after the last keyframe
  ],
  "noise": { "bps": 1.5, "seed": 7 },  // Brownian-bridge wiggle between keyframes, seeded
  "ticks": { "meanMs": 750, "minMs": 400, "burst": 0.3, "reversal": 0.15 },  // how prices arrive (defaults shown)
  "tick": 1,                           // optional; default is Hyperliquid's 5-significant-figure tick
  "events": [
    { "t": 1500, "do": "open", "side": "long" },   // taps UP (long) or DOWN (short)
    { "t": 17500, "do": "close" }                  // taps CLOSE
  ],
  "demo": { "balanceUsd": 1000, "notionalUsd": 1000 }  // optional Demo balance and size
}
```

Leverage is the app's default for the market (40× on BTC). The script cannot set it yet.

### Ticks: why the price holds, then jumps

A live price doesn't glide. It holds, then jumps, in uneven bursts. The tape prints prices the same
way, and that's what makes the sound organic: the app plays a payout chime whenever an open
winner's P&L rises, so **every upward jump is one chime**.

- `meanMs`: average hold between price changes. Lower it for a frantic move (the NVDA crash uses
  520). `0` moves on every step, the old smooth glide.
- `minMs`: shortest hold. The web chart samples the price every 200 ms and allows one payout chime
  per 220 ms, so chimes can never be closer than 400 ms. Jumps faster than that merge into a
  steady 0.4 s beat, the "too consistent" sound. Keep it at 400 or more.
- `burst`: share of holds that sit just above `minMs` (quick doubles).
- `reversal`: chance that a change prints one to three ticks against the move instead: a pullback,
  heard as a pause.

Keyframes still land exactly. Ticks use their own random stream, so tuning them never changes the
noise path.

### Writing a path that looks right

The chart is scaled for the live market's motion: on BTC one ladder row is about $6. A move of a
few hundred dollars over 10–15 s reads as a strong trend. A $2,000 jump in a few seconds draws a
vertical wall. At 40×, +0.65% on the price is about +26% on the position.

`--dry-run` validates and compiles the script and prints the range without opening a browser.

## Files

- `script.mjs`: parse and validate a script.
- `compile.mjs`: keyframes → bids on the tick grid (easing + seeded Brownian bridge).
- `inject.mjs`: the page-side rewriter (self-contained; serialized into the page).
- `audio-tap.mjs`: the page-side sound recorder (self-contained).
- `record.mjs`: browser, taps, frame capture, ffmpeg.
- `clock.mjs`: the page's virtual clock (timers, animation frames, CSS and Web Animations, Web Audio) for frame-exact capture.
- `cli.mjs`: arguments.
- `studio/`: the local studio page (`server.mjs`, `index.html`, `studio.js`, `studio.css`) and its tests.
- `tape.test.mjs`: unit tests. `npm run test:tape` runs them with the studio's.

## Known limits

- `--live` capture runs in real time at about 30–35 uneven fps; asking it for more frames only duplicates them.
- Web only. The mobile app's screenshot build freezes prices and can't play a tape as it stands.
