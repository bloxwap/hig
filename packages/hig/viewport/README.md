# `@bloxwap/hig` Rust + `wgpu` Viewport (`viewport/` + `rust/`)

Unified 120 Hz GPU chart viewport and native mobile Hyperliquid market-data engine.

## Crates (`../rust/`)
- **`hig-scene`**: Pure-Rust AltimeterChart physics (300ms Hermite tween, ring buffer, target layout/clamping, crossings, DEGEN 24-spark bursts, shutter motion blur, GPU-native `NumberFlow` rolling reels, 7-locale `NumberFormatSpec`, and 120 Hz linear perp PnL/ROE evaluation). Zero GPU deps.
- **`hig-feed`** *(non-`wasm32`)*: Single authoritative mobile WebSocket market-data engine backed by `bloxwap-hyperliquid` (`WebSocketTransport` + `SubscriptionClient`), feeding `hig-scene` directly via `AtomicPriceSlot` and serving coalesced watched-coin quotes, 5-level `l2Book` depth, and HIP-3 `allMids` over JSI.
- **`hig-gpu`**: Single-pass `wgpu` renderer (`Metal` on iOS, `Vulkan`/`GLES3` via `SurfaceView` on Android, `WebGPU`/`WebGL2` `OffscreenCanvas` Web Worker on Web) with Display P3 color space support and deterministic headless RGBA8 snapshot readback.

## Build Commands

```sh
# Run Rust unit, parity, and headless Metal GPU render tests
cargo test --locked --manifest-path packages/hig/rust/Cargo.toml --workspace

# Build WebGPU/WebGL2 OffscreenCanvas WASM bundle
node scripts/build-viewport.mjs --wasm

# Build iOS & Android staticlibs (install missing targets first)
rustup target add aarch64-apple-ios aarch64-apple-ios-sim aarch64-linux-android
node scripts/build-viewport.mjs --mobile --require-all

# Pack prebuilt staticlibs for GitHub Releases + generate viewport/prebuilt-manifest.json
node scripts/pack-viewport-native.mjs --version <version> --out <dir>
```

## Prebuilt Staticlib Distribution

Published `@bloxwap/hig` npm tarballs stay lean for web consumers and never ship raw `.a` files. Instead, `.github/workflows/publish.yml` compiles all three mobile staticlibs (`aarch64-apple-ios`, `aarch64-apple-ios-sim`, `arm64-v8a`), uploads `hig-viewport-native-v<version>.tar.gz` to the immutable GitHub Release, and embeds its SHA-256 manifest in `viewport/prebuilt-manifest.json`.

During `pod install` (iOS) or Gradle sync/build (Android), `viewport/ensure-prebuilt.mjs` resolves staticlibs in order:
1. Local `viewport/{ios,android}/prebuilt/` (instant hit for local dev / `use-local.mjs`).
2. `HIG_VIEWPORT_PREBUILT_DIR` override directory.
3. Companion `@bloxwap/hig-native-bin` sibling package (if installed).
4. Cached download of the SHA-256-verified GitHub Release asset (`~/Library/Caches/bloxwap-hig/viewport` on macOS, `~/.cache/bloxwap-hig/viewport` on Linux; override via `HIG_VIEWPORT_CACHE_DIR`).

Set `HIG_VIEWPORT_SKIP_DOWNLOAD=1` to skip network fetches and compile with `HIG_VIEWPORT_RUST_LINKED=0` (`isHigViewportRustLinked() === false`, wrapping the native module's `isRustLinked()`), allowing hosts to fall back transparently.
