# Installation and citation

Install `@bloxwap/hig` and its required peer `@bloxwap/chart`. The same HIG package includes tokens, contracts, React and React Native components, feedback and fonts. Import each feature from its own entry.

Choose a setup for [React and Vite](#react--vite), [Next.js](#ssr-and-next-client-boundaries), [React Native and Expo](#expo--react-native) or [plain CSS](#tokens-only--plain-css--tailwind).

```sh
npm install @bloxwap/hig@0.17.1 @bloxwap/chart
```

| Entry | Use |
| --- | --- |
| `@bloxwap/hig/tokens`, `@bloxwap/hig/tokens/css` | Semantic tokens and the role CSS |
| `@bloxwap/hig/contracts` | Platform-neutral types, formatting, feedback, announcements, messages and the generated avatar face. Each module is also its own entry, such as `@bloxwap/hig/contracts/format` and `@bloxwap/hig/contracts/decimal`; prefer those where the bundler keeps whole files (Metro) |
| `@bloxwap/hig/react/<component>`, `@bloxwap/hig/react/css` | Web components and their scoped CSS |
| `@bloxwap/hig/native/<component>` | React Native components |
| `@bloxwap/hig/chart` | `AltimeterChart` live price chart and `OutcomeChart`; `PriceChart` and `chartTheme` for `@bloxwap/chart` |
| `@bloxwap/hig/native/chart` | React Native SVG altimeter with live prices, open positions and target crossings |
| `@bloxwap/hig/native/viewport` | 120 Hz Rust + `wgpu` Metal/Vulkan altimeter viewport and native `HigFeed` Hyperliquid engine |
| `@bloxwap/hig/feedback`, `@bloxwap/hig/feedback/<adapter>` | Optional sound and haptic feedback |
| `@bloxwap/hig/native-fonts` | Static native TTFs and their manifest |
| `@bloxwap/hig/og-fonts`, `@bloxwap/hig/og-fonts/node` | Satori / `next/og` card faces |

The supported chart range is `^0.3.0 || ^0.4.0 || ^0.5.0`. Install additional peers only for the features you use. The web example below requires React, React DOM and `@bloxwap/icons`.

### Moving from the 0.1 packages

HIG 0.1 published eight packages: `@bloxwap/hig-tokens`, `-contracts`, `-react`, `-native`, `-chart`, `-feedback`, `-native-fonts` and `-og-fonts`. From 0.2.0 they are deprecated on npm in favour of `@bloxwap/hig`. Replace them with the one dependency and change the hyphen after `hig` to a slash in every import. Entry names and exports are unchanged:

| 0.1 import | 0.2 import |
| --- | --- |
| `@bloxwap/hig-tokens/css` | `@bloxwap/hig/tokens/css` |
| `@bloxwap/hig-react/button` | `@bloxwap/hig/react/button` |
| `@bloxwap/hig-native/provider` | `@bloxwap/hig/native/provider` |
| `@bloxwap/hig-chart` | `@bloxwap/hig/chart` |
| `@bloxwap/hig-og-fonts/node` | `@bloxwap/hig/og-fonts/node` |

In Next, list `'@bloxwap/hig'` in `transpilePackages` or `serverExternalPackages` instead of the old package names.

## Shared UI icons

Web and native components use `@bloxwap/icons` from [bloxwap/icons](https://github.com/bloxwap/icons). Install `@bloxwap/icons@^0.1.0` alongside HIG when using these components. It remains an optional peer so contracts, tokens, fonts and other independent entries do not require it.

Native icons use `expo-image`. Run `npx expo install expo-image` in the host app, then rebuild the development client so its native module is linked. Web icons render inline SVG; native icons render a tinted local SVG image. HIG keeps its icons decorative, with the surrounding control or text providing the accessible name.

## React / Vite

In a React 19 app, install `@bloxwap/icons@^0.1.0` for the UI components. Load both stylesheets once, then import only the components you use.

```tsx
import '@bloxwap/hig/tokens/css';
import '@bloxwap/hig/react/css';
import {HIGProvider} from '@bloxwap/hig/react/provider';
import {Button} from '@bloxwap/hig/react/button';

export function Review({onReview}: {onReview: () => void}) {
  return (
    <HIGProvider>
      <Button onClick={onReview}>Review order</Button>
    </HIGProvider>
  );
}
```

Use `@bloxwap/font` 0.1.4 for the Bloxwap faces. Register the scripts you need as `Bloxwap Sans` and `Bloxwap Mono`, or use the [Next.js loaders](#ssr-and-next-client-boundaries).

### Component CSS and the opt-in base

All three stylesheet exports (`tokens/css`, `react/css` and `react/css/base`) include TypeScript declarations. You can import them with `noUncheckedSideEffectImports` enabled without adding a local `declare module` shim.

`@bloxwap/hig/react/css` styles HIG components only. Every rule is scoped to a HIG class, for example `.hig-button`, `.hig-table` cells, `.hig-range` or `.hig-surface[data-severity]`. The box-sizing and focus ring rules use `:where()` on HIG classes, so they keep the specificity of a bare element rule and host CSS can still override them. Loading the file has no effect on plain `table`, `th`, `td`, `input[type=range]`, `[data-severity]` or the focus outline of a non-HIG element. Hosts that load HIG on some routes only can rely on this: Next.js keeps a route's stylesheet after a client navigation, and the scoped file then has no side effects on the other routes (#95).

The page-wide element defaults are a separate, opt-in entry, `@bloxwap/hig/react/css/base`:

| Rule | Effect |
| --- | --- |
| `* { box-sizing: border-box }` | Border-box sizing on every element |
| `:focus-visible` | The 2px `--hig-focus` ring with a 3px offset on every focusable element |
| `table`, `th`, `td` | Collapsed borders, full width, 12px cells with a `--hig-border` rule |
| `input[type='range']` | `--hig-action` accent, 48px minimum height, full width |

Import the base only when HIG owns the whole page, and import it before the component CSS:

```ts
import '@bloxwap/hig/tokens/css';
import '@bloxwap/hig/react/css/base'; // optional: page-wide element defaults
import '@bloxwap/hig/react/css';
```

The HIG docs and the web and Next fixtures opt into these defaults. If your app already has a reset, start with tokens and component CSS. Check an ordinary table, range input and keyboard focus ring alongside their HIG equivalents before adding the base.

### Radix overlay peers and Fumadocs

The four Radix packages are optional peers with caret ranges: `@radix-ui/react-dialog ^1.1.15`, `@radix-ui/react-popover ^1.1.15`, `@radix-ui/react-dropdown-menu ^2.1.16` and `@radix-ui/react-tooltip ^1.2.8`. Install them only for the entries you import: `@bloxwap/hig/react/overlay` uses all four, `@bloxwap/hig/react/blocks/trade-entry` needs `@radix-ui/react-dialog`, `@bloxwap/hig/react/blocks/login-block` needs `@radix-ui/react-popover`, and the aggregate `@bloxwap/hig/react/blocks` entry needs both `@radix-ui/react-dialog` and `@radix-ui/react-popover`. `@bloxwap/hig/react/blocks/swap-sheet` presents the swap panel in a gesture sheet and needs the dialog peer, like `gesture-sheet`; `blocks/swap-block` itself needs no overlay peer. Hosts that already use Radix, including Fumadocs, can share compatible versions. Keep strict peer resolution enabled.

The separate optional `@bloxwap/hig/react/gesture-sheet` entry requires `@radix-ui/react-dialog ^1.1.15` and nothing else: the drag engine is HIG's own, and `vaul` is no longer a peer. Ordinary overlay and action entries do not load the sheet's engine. Retain the host's existing input repositioning, handle-only, background scaling and viewport layout flags; see [gesture sheet composition](https://bloxwap.github.io/hig/docs/guides/components/overlays/#optional-web-gesture-backend).

### Sonner toasts

`@bloxwap/hig/react/toast` exports `Toaster`, `toast()` and `dismissToast()`, which raise the HIG toast capsule through [Sonner](https://sonner.emilkowal.ski/). `@bloxwap/hig/native/toast` exports the same names for React Native, on HIG's own host; see [Status & feedback](https://bloxwap.github.io/hig/docs/guides/components/status/#transient-toasts-toaster-and-toast). `sonner ^2.0.0` is an optional peer needed only by `@bloxwap/hig/react/toast`; no other entry loads it. Mount `<Toaster/>` once inside `HIGProvider`: while it is mounted, `InstallCommand` raises its copy result as a toast. Without a mounted toaster `InstallCommand` shows the result inline, as before. The controlled `Toast` in `@bloxwap/hig/react/status` needs no backend.

### Confetti

`@bloxwap/hig/react/confetti` and `@bloxwap/hig/native/confetti` export `confetti()` and `Confetti`, HIG's own confetti with canvas-confetti's options and no third-party package. The web entry needs no peer and no stylesheet. The native entry uses the optional Reanimated and Worklets peers, like `animated-number`. Both read the flight from `@bloxwap/hig/contracts/confetti`. See [Confetti](https://bloxwap.github.io/hig/docs/guides/components/status/#confetti).

### Wallet address QR codes

`@bloxwap/hig/react/wallet-address` and `@bloxwap/hig/native/wallet-address` export `WalletAddress`, which draws HIG's own QR code and needs no QR package; the native entry needs `react-native-svg`. `VerticalAddress` is in the `data` entries and needs neither. A native host without `react-native-svg` imports the same `WalletAddress` from `@bloxwap/hig/native/wallet-address-core` and passes its own drawing of the code as `qr`.

`@bloxwap/hig/react/qr-code` and `@bloxwap/hig/native/qr-code` export `QRCode`, the code `WalletAddress` draws, which HIG encodes itself: no QR package, and on native only `react-native-svg`. See the [financial data chapter](https://bloxwap.github.io/hig/docs/guides/components/financial-data/#qrcode).

### Generated avatars

`@bloxwap/hig/react/avatar` and `@bloxwap/hig/native/avatar` export `Avatar`, which can draw a face generated from a seed such as a wallet address. The native entry draws it with `react-native-svg`, an optional peer needed there. `Avatar` has no other entry: the status entries no longer export it. See [Status & feedback](https://bloxwap.github.io/hig/docs/guides/components/status/#avatar).

## Brand accent

Pass `primaryColor` to the web or native `HIGProvider` to theme primary actions
for another brand, for example `<HIGProvider primaryColor='#ff0000'>` for a red
Tap Trade TV theme. Use the brand's opaque sRGB hex (`#RGB` or `#RRGGBB`).
HIG selects readable primary button text and inherits the accent through nested
providers. Omit it to keep Bloxwap green. See [primary brand colour](https://bloxwap.github.io/hig/docs/guides/foundations/platform/#primary-brand-colour)
for portal styling, native colour spaces, and contrast guidance.

## SSR and Next client boundaries

Token/formatting imports and button/provider SSR are deterministic. Components with hooks carry `use client` in their emitted modules. In Next, import HIG CSS in the app layout (or in the route layouts that use HIG; the component CSS is scoped, see above) and put interactive example state in a client component; keep wallet/network logic with the host. Next's published Bloxwap font loaders remain owned upstream.

Put the `@bloxwap/font` loader variables on the root element so the tokens can resolve them.

```tsx
<html className={`${BloxwapSans.variable} ${BloxwapMono.variable}`}>
  <body>{children}</body>
</html>
```

The HIG font roles use `--font-bloxwap-sans` and `--font-bloxwap-mono` first, then the literal family names. If your loaders use different names, set `--hig-font-sans` and `--hig-font-mono` on `:root` after importing the tokens. Verify that buttons and numeric readouts use loaded faces after hydration.

## Open Graph card fonts

Satori, `next/og` `ImageResponse` and `@vercel/og` read TTF/OTF but not WOFF2, and `@bloxwap/font` ships only WOFF2. Docs and marketing sites that render OG cards install `@bloxwap/hig` (as a build-time dev dependency when used only for card generation) and import the `@bloxwap/hig/og-fonts` subpath entry. Do not import `@bloxwap/hig/native-fonts` for this (#99). The entry indexes five static Latin faces: Bloxwap Sans 400, 500, 700 and 900, and Bloxwap Mono 500. These are the faces the chart, sfx, agent-cli and tapsiren cards use. `bun run generate:fonts` generates the 15 static faces once into `native-fonts/fonts/` and indexes these five in `og-fonts/fonts/manifest.json` (shared via package exports and relative URLs so the published tarball does not duplicate TTFs), so each SHA-256 in the OG manifest equals the native manifest entry. The five OG faces compress to about 0.84 MB (versus ~4.4 MB for all 15 native faces); the release dry run records the entry's packed size in `packedSizes.ogFonts` and fails at 1,000,000 B.

Node runtime (route handlers with `export const runtime = 'nodejs'`, or static OG export scripts):

```tsx
import {ImageResponse} from 'next/og';
import {loadOgFonts} from '@bloxwap/hig/og-fonts/node';

const fonts = await loadOgFonts(); // {name, data, weight, style}[]; throws if any TTF's SHA-256 differs from the manifest
export function GET() {
  return new ImageResponse(<div style={{display: 'flex', fontFamily: 'Bloxwap Sans', fontWeight: 700}}>Bloxwap</div>, {width: 1200, height: 630, fonts});
}
```

This works in a Next 16 route handler with the default Turbopack build and with `next build --webpack`. Turbopack copies the five faces into `.next/server`, so `output: 'standalone'` works even after you move it. webpack reads the shared faces from `node_modules/@bloxwap/hig/native-fonts/fonts` at the absolute path it had at build time. If a webpack standalone build runs from another directory, add `serverExternalPackages: ['@bloxwap/hig']` to `next.config`. Earlier 0.1.0 candidate builds made each face's path from a template URL, and under Turbopack every face read the same file. The route then failed with `BloxwapSans.ttf: SHA-256 f969fd1e… does not match the manifest`.

For fewer faces, import `ogFonts` from `@bloxwap/hig/og-fonts` and call `loadOgFonts(ogFonts.filter(f => f.weight >= 700))`. Plain Node ESM scripts outside Next import `next/og.js`.

For an edge runtime, copy the required files from `@bloxwap/hig/og-fonts/fonts/<asset>` at build time. Verify each file against `fontManifest.outputs[asset]` from `@bloxwap/hig/og-fonts` or the JSON export at `@bloxwap/hig/og-fonts/manifest`. Check the rendered card in the deployed runtime to catch missing files and fallback fonts.

## Expo / React Native

Use `@bloxwap/hig/native/button` and the other native entries. The package supports React Native `^0.81.5 || ^0.83.10 || ^0.88.0`. See the [platform matrix](https://bloxwap.github.io/hig/docs/guides/architecture/platform-matrix/) for Expo versions and the checks available for each combination. Run the workspace gallery with `bun run --filter hig-native-fixture start`.

Keep Dynamic Type enabled and reserve 48dp touch targets. The app handles keyboard avoidance, safe areas and system back navigation.

The optional `gesture-sheet` entry uses HIG’s sheet engine. It uses Gesture Handler, Safe Area Context, Reanimated and Worklets and no sheet library, with `GestureHandlerRootView` and `SafeAreaProvider` supplied by the host and `GestureSheetHost` mounted once around the screen. The optional `animated-number` entry uses Reanimated and Worklets for per-place motion; ordinary `data` readouts remain engine-free. The optional `toast` entry uses Reanimated, Worklets, Gesture Handler and Safe Area Context, with `GestureHandlerRootView` and `SafeAreaProvider` supplied by the host. The optional `confetti` entry uses Reanimated and Worklets too. Install only the peers for the entries used, at versions compatible with the host's Expo/RN SDK.

Install Expo native peers with `npx expo install` (for example, on SDK 54, `expo-asset ~12.0.13` and `expo-constants ~18.0.14` alongside `expo-font`/`expo-audio`; on SDK 55, `expo-asset ~55.0.20` and `expo-constants ~55.0.17`). Expo 54 autolinking links the copy resolved from the app root; a hoisted SDK 57 `expo-asset` pulled by `expo-audio`'s `*` peer compiles away and the app fails at launch with `Cannot find native module 'ExpoAsset'` (observed on the iOS Simulator). `verifyExpoNativeModules` in `scripts/native-compatibility.mjs` guards the fixture and packed consumer. `HIGProvider` follows the OS layout direction (`I18nManager.isRTL`) unless `direction` is passed. On RN 0.83 Android, a per-app RTL locale (for example Arabic set in the system's app language settings) does not set `I18nManager.isRTL`, so pass `direction` explicitly there (#86).

`@bloxwap/hig` ships two native modules that React Native and Expo autolinking pick up in development and release builds (`npx expo prebuild`, `npx expo run:ios`, `npx expo run:android`):

- **Android views (`android/`, `com.bloxwap.hig.HIGPackage`):** registers `HIGAdjustableViewManager` (Android set-progress on `Slider`) and `HIGConfettiCanvasManager` (Android canvas rendering for `Confetti`). In Expo Go, `Slider` falls back to increment/decrement and `Confetti` falls back to transformed views.
- **Native GPU viewport (`expo-module.config.json`, `HigViewportModule`):** autolinks on both iOS (`viewport/ios/HigViewport.podspec`) and Android (`viewport/android`) for `@bloxwap/hig/native/viewport`, resolving prebuilt Rust + `wgpu` staticlibs via `viewport/ensure-prebuilt.mjs`. Hosts that do not use `@bloxwap/hig/native/viewport` need no iOS native code beyond optional peers.

Simulator/emulator verification: `scripts/native-sim/` builds the packed candidate gallery as real Release apps and drives them with XCUITest (iOS Simulator) and UiAutomation instrumentation, uiautomator and TalkBack (Android emulator). `prepare-app.sh <app-dir> <udid> rn-0.83` builds the RN 0.83 / Expo 55 gallery, and `compare-runs.mjs` compares it with an RN 0.81.5 run of the same candidate. Results and residual physical-hardware limits are in `evidence/native-sim/` (RN 0.83: `evidence/native-sim/rn-0.83/`).

Register the static TTF faces from `@bloxwap/hig/native-fonts` with the host font loader before enabling them on the provider. The faces derive from `@bloxwap/font` 0.1.4. Use `fontManifest` or `@bloxwap/hig/native-fonts/manifest` to choose files and weights. See [native font registration](https://bloxwap.github.io/hig/docs/guides/foundations/source-reconciliation/#native-font-generation-and-registration) and [migration](https://bloxwap.github.io/hig/docs/guides/migration/native/#native-fonts-moved-out-of-hig-tokens). Physical display review remains pending.

## Tokens only / plain CSS / Tailwind

Import `@bloxwap/hig/tokens/css` or `@bloxwap/hig/tokens` directly from `@bloxwap/hig`. No React, React Native, or audio peer is required. Plain HTML uses semantic `--hig-*` roles.

`@bloxwap/hig/tokens/css` defines every role a plain CSS host needs, so nobody has to read the manifest or generate role files:

| Roles | Example | Values |
| --- | --- | --- |
| Color | `--hig-surface`, `--hig-action` | sRGB, then OKLCH/P3 in `@supports` |
| Space | `--hig-space-md` | `xs`–`xxxl`, `section`, in rem |
| Safe area | `--hig-safe-area-toastOffset` | `chromeGutter` `sheetContentGutter` `toastOffset` `fullscreenMin` `axisChromeTop` `axisChromeBottom`, in rem; offsets added on top of device insets, see [safe area](https://bloxwap.github.io/hig/docs/guides/foundations/safe-area/) |
| Font | `--hig-font-sans`, `--hig-font-mono` | `@bloxwap/font` Next variable, then literal family |
| Radius | `--hig-radius-md`, `--hig-radius-pill` | `sm` `md` `lg` `xl` in rem; `pill` 9999px |
| Type | `--hig-type-body-size`, `--hig-type-body-line-height`, `--hig-type-body-weight`, `--hig-type-body` | `caption` `label` `body` `title` `display`; the bare role is a `font` shorthand in Sans |
| Motion | `--hig-motion-duration-base`, `--hig-motion-easing-standard` | `fast` `base` `slow` ms; 0ms under `prefers-reduced-motion: reduce` or `[data-hig-motion='reduced']` |
| Density | `--hig-density-control`, `--hig-density-compact-gap` | `control` `target` `gap` per mode; the unprefixed roles follow `[data-hig-density='compact']` |

```css
@import '@bloxwap/hig/tokens/css';
.card { border-radius: var(--hig-radius-lg); padding: var(--hig-space-lg); font: var(--hig-type-body); }
.card h2 { font: var(--hig-type-title); }
.card button { min-height: var(--hig-density-control); transition: background var(--hig-motion-duration-fast) var(--hig-motion-easing-standard); }
```

Set `data-hig-density="compact"` on a container for a denser layout. Motion durations resolve to zero with reduced motion enabled. See the [platform rules](https://bloxwap.github.io/hig/docs/guides/foundations/platform/) for the distinction between density tokens and minimum control sizes.

Tailwind may reference these values through host configuration; HIG does not require content scans or a shadcn registry. Native uses dp and explicit hex/channel maps; do not feed CSS functions or rename rem to dp. The audited monorepo web/native rem roots are both 16; HIG supports StyleSheet rather than claiming a verified NativeWind consumer. See the source-reconciliation chapter for native font generation and registration.

## Charts, sound and haptics

Use `@bloxwap/hig/chart` for web charts. The web adapter loads lazily and needs a text summary. On React Native, import the SVG altimeter from `@bloxwap/hig/native/chart` (requiring `react-native-svg`) or the 120 Hz Rust + `wgpu` viewport and `HigFeed` engine from `@bloxwap/hig/native/viewport`. See [charts](https://bloxwap.github.io/hig/docs/guides/components/chart/) for available renderers.

Sound and haptics are independent, optional channels. Follow the [adapter guide](https://bloxwap.github.io/hig/docs/guides/feedback/adapters/) for web and Expo setup. Keep every essential outcome visible when both channels are off.

## Stable citations and upgrades

Cite the installed Bloxwap HIG version, chapter and heading with an immutable commit permalink. The live site can contain unreleased changes. Upgrade tokens, contracts, renderers, examples and cue mappings together. Keep a host rollback flag until you have checked the new behavior. Changes to appearance or accessibility require semver review.

In native apps, match React to the React Native renderer in the [platform matrix](https://bloxwap.github.io/hig/docs/guides/architecture/platform-matrix/). The native fixture resolves React and its subpaths to the fixture’s version, including imports from shared workspaces. The quality check compares the installed React version with the native renderer.

Chapter titles share the workspace version shown on the site and in the LLM export.

`planning/anchors.json` records every rendered guide heading ID using Fumadocs’ GitHub slugger. CI compares it with the latest released `v*` tag containing that manifest (stable tags only). Until a release contains it, CI bootstraps from the committed manifest at `HEAD`, comparing it with freshly parsed chapters; regeneration alone cannot hide a heading rename. The initial manifest establishes the baseline for pre-manifest releases.

A removed anchor requires an entry in `planning/renamed-anchors.json` under `renamedAnchors`, keyed by the old `/docs/guides/chapter/#anchor`, with `to` naming an existing replacement and `note` explaining the migration. This committed map is the deprecation record; prefer retaining the old heading or an explicit heading ID when possible. CI validates replacement targets and notes, checks generated-manifest drift, and checks links and TOC IDs against the built HTML.
