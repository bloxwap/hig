<h1 align="center">Bloxwap Human Interface Guidelines</h1>

<p align="center"><strong>Mobile-first tokens, contracts, and components for React and React Native. <a href="https://bloxwap.github.io/hig/">Explore the docs and live components</a>.</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/@bloxwap/hig"><img alt="npm version" src="https://img.shields.io/npm/v/@bloxwap/hig?style=flat-square&amp;color=blue"></a>
  <a href="https://www.npmjs.com/package/@bloxwap/hig"><img alt="npm downloads" src="https://img.shields.io/npm/dm/@bloxwap/hig?style=flat-square&amp;color=blue"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/npm/l/@bloxwap/hig?style=flat-square&amp;color=blue"></a>
</p>

## Features

- **One design-system package.** Semantic tokens, platform-neutral contracts, React and React Native components, and reusable product blocks.
- **Mobile-first interaction.** Comfortable touch targets, compact Pro layouts, keyboard and focus behavior, safe-area support, reduced motion, localization, and RTL.
- **Provider-driven configuration.** Set brand accent, density, locale, and direction through `HIGProvider`; nested providers inherit omitted settings.
- **Specialized entries.** Web and native charts, optional sound and haptic feedback, native fonts, and Open Graph fonts.
- **Granular exports.** Import only the surface or component you use; there is no root runtime barrel.

## Installation

```sh
npm install @bloxwap/hig @bloxwap/chart
```

`@bloxwap/chart` (`^0.3.0 || ^0.4.0 || ^0.5.0`) is the only required peer. React, React DOM, React Native, icons, overlay, device, sound, and haptic peers are optional: install only those needed by the entries you import. The React example below also needs `react` and `react-dom` (`^19.1.0`) plus `@bloxwap/icons` (`^0.1.0`).

See the [installation guide](docs/installation.md) for platform setup, optional peers, CSS, fonts, and migration from the HIG 0.1 packages.

## Release status

The current source and package version is `0.17.1`; see [`@bloxwap/hig` on npm](https://www.npmjs.com/package/@bloxwap/hig) for the latest published release. HIG is pre-1.0, and breaking changes may ship in any release. See the [changelog](CHANGELOG.md) before upgrading.

Release evidence distinguishes automated and simulator checks from owner-attested physical-device acceptance. Current exceptions and remaining adoption work are recorded in the [release gates](planning/release-blockers.json) and [release guide](docs/governance/release.md).

## Usage

Import the token and component CSS once, then import individual entries.

```tsx
import '@bloxwap/hig/tokens/css';
import '@bloxwap/hig/react/css';
import {HIGProvider} from '@bloxwap/hig/react/provider';
import {Button} from '@bloxwap/hig/react/button';

export function Save() {
  return (
    <HIGProvider>
      <Button onClick={() => console.log('Saved')}>Save</Button>
    </HIGProvider>
  );
}
```

| Entry | Use |
| --- | --- |
| `@bloxwap/hig/tokens`, `@bloxwap/hig/tokens/css` | Semantic tokens and role CSS |
| `@bloxwap/hig/contracts` | Platform-neutral types, formatting, and messages |
| `@bloxwap/hig/react/<component>`, `@bloxwap/hig/react/css` | Web components and scoped component CSS |
| `@bloxwap/hig/native/<component>` | React Native components |
| `@bloxwap/hig/chart` | `AltimeterChart`, `OutcomeChart`, `PriceChart`, and `chartTheme` |
| `@bloxwap/hig/native/chart` | React Native SVG altimeter with live prices, open positions, and target crossings |
| `@bloxwap/hig/native/viewport` | 120 Hz Rust + `wgpu` Metal/Vulkan altimeter viewport and native `HigFeed` Hyperliquid engine |
| `@bloxwap/hig/feedback`, `@bloxwap/hig/feedback/<adapter>` | Optional sound and haptic feedback |
| `@bloxwap/hig/native-fonts` | Static TTFs for React Native and Expo |
| `@bloxwap/hig/og-fonts`, `@bloxwap/hig/og-fonts/node` | Satori and `next/og` faces and the Node loader |

`HIGProvider` accepts an opaque sRGB `primaryColor` (`#RGB` or `#RRGGBB`). Omit it to keep Bloxwap green. Custom accents still require contrast review against the surfaces where they appear. Component CSS is scoped to HIG classes; page-wide element defaults are available separately from `@bloxwap/hig/react/css/base`.

## Documentation

Browse the [published documentation](https://bloxwap.github.io/hig/docs/) and [component catalog](https://bloxwap.github.io/hig/docs/catalog/). Start with [principles](docs/foundations/principles.md), [installation](docs/installation.md), [architecture](docs/architecture/001-packages.md), and [platform rules](docs/foundations/platform.md). Entry-specific details live in the [package README](packages/hig/README.md).

For stable citations, use the installed HIG version, chapter anchor, and an immutable GitHub commit permalink. Branch links and the live documentation are mutable and can contain unreleased changes.

## Development

This is a Bun workspace requiring Node.js 24 or newer. The published package lives in [`packages/hig`](packages/hig), documentation in [`apps/docs`](apps/docs), and test consumers in [`fixtures`](fixtures). [`scripts/tape`](scripts/tape) records scripted trade videos of the real web app (an entry, an exit, and the payout, with the app's sounds): `bun run tape` from a script, or `bun run tape:studio` for a local page that edits and records them.

```sh
bun install --frozen-lockfile
bun run check
bun run docs:dev
```

`bun run docs:dev` prepares packages and generated guides, then serves the docs at `http://localhost:3905`. Use `bun run docs:build`, `bun run docs:preview`, and `bun run docs:check` for the production build, preview, and type check. The static build and preview retain `/hig`; set `NEXT_PUBLIC_BASE_PATH` to override it.

Start the test consumers together with `bun run dev:fixtures`: Vite at port `5173`, Next.js at `4175`, and the Expo native gallery on web at `8081`. They consume built packages, so rerun `bun run build` after changing a component. The native device gallery starts with `bun run --filter hig-native-fixture start`.

### Compiler

Type checking and package/docs builds use [`tsrs`](https://github.com/oxc-project/tsrs) `0.18.0-ts7.1.0-dev.20260929`, with native binaries for macOS on Apple silicon and Linux x64/arm64. On Windows or an Intel Mac, `scripts/compiler.mjs` automatically falls back to TypeScript 7.1.2 (`typescript-7`), so `bun run build`, `bun run typecheck`, and `bun run docs:check` work without separate scripts. To force TypeScript 7.1.2 on a supported platform, pass `--tsc` directly:

```sh
node scripts/build.mjs --tsc
node scripts/tsc.mjs --tsc --noEmit
```

Token aliases come from `packages/hig/tokens/source.json`; authored palette provenance is pinned in `packages/hig/tokens/upstream-palette.json`. Never edit generated outputs directly: run `bun run generate` and keep source and generated changes together.

Publishing a GitHub release tagged `v*` triggers the maintainer-approved npm workflow. Local `release:dry-run` only builds and verifies artifacts; it never publishes. See the [release guide](docs/governance/release.md) for the full validation and release process.

## License

[MIT](LICENSE). Font binaries derived from `@bloxwap/font` are distributed under OFL-1.1.
