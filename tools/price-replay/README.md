# price-replay

Turns a price path over a time window into a 9:16 (1080×1920) MP4: an odometer hero,
a full-bleed spline chart, entry/exit markers and a cuelume soundtrack.

Copied as-is on 2026-12-08 from the monorepo's `apps/video` (the `share.bloxwap.com`
trade replay worker), so a CLI and a UI can be built on it here. This folder is not a
workspace yet: it adds nothing to `bun.lock`, and the root `vitest`/`tsc` don't run it.

## Layout

| Path | What it is | Source in the monorepo |
| --- | --- | --- |
| `client/painter.ts` | Draws each frame onto a canvas: `buildScene` + `paintFrame` | `apps/video/client/painter.ts` |
| `client/encoder.ts` | Encodes H.264 + AAC with WebCodecs and muxes MP4 with Mediabunny | `apps/video/client/encoder.ts` |
| `client/soundtrack.ts` | Renders cuelume cues offline into the audio track | `apps/video/client/soundtrack.ts` |
| `client/replay-data.ts`, `replay-return.ts` | Payload types, fetch, and the price → return path | `apps/video/client/` |
| `client/encode-bridge.ts` | postMessage bridge the native share sheets use to fetch the MP4 | `apps/video/client/encode-bridge.ts` |
| `client/main.ts` | The share page's DOM wiring. Only here for reference, and excluded from oxlint | `apps/video/client/main.ts` |
| `server/trade-api.ts` | Fetches Hyperliquid candles for a window → `{t, p}` ticks + `planReplay` | `apps/video/src/trade-api.ts` |
| `server/lib/trade-token.ts` | Signed trade-token codec | `apps/video/src/lib/trade-token.ts` |
| `server/mint-token.mjs` | Dev script that mints a token | `apps/video/scripts/mint-token.mjs` |
| `vendor/trading-core/` | `chart-math.ts`, `hyperliquid/replay-plan.ts` (no imports of their own) | `packages/trading-core/src/` |
| `vendor/cuelume/` | Vendored cuelume (MIT) | `packages/vendor/cuelume/` |

The `@workspace/*` and `cuelume` imports were changed to relative paths into `vendor/`.
`@bloxwap/hig/contracts/motion-blur` points at `packages/hig/contracts/src/motion-blur.ts`.

## Still to do

- `mediabunny` and `@mediabunny/aac-encoder` (1.62.1) are not installed in this repo
  yet, so `client/encoder.ts` doesn't resolve.
- `server/trade-api.ts` still imports the worker's `security.ts` and `env.ts`, which
  weren't copied. Its Hyperliquid fetch and planning part has to be split out from the route handler.
- Encoding needs canvas + WebCodecs, so a CLI has to drive a headless browser
  (Playwright), or use node-canvas plus an ffmpeg/Mediabunny path.

## Tests

```
cd tools/price-replay && ../../node_modules/.bin/vitest run
```
