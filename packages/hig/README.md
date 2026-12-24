<h1 align="center">Bloxwap Human Interface Guidelines</h1>

<p align="center"><strong>Mobile-first tokens, contracts, and components for React and React Native. <a href="https://bloxwap.github.io/hig/">Explore the docs and live components</a>.</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/@bloxwap/hig"><img alt="npm version" src="https://img.shields.io/npm/v/@bloxwap/hig?style=flat-square&amp;color=blue"></a>
  <a href="https://www.npmjs.com/package/@bloxwap/hig"><img alt="npm downloads" src="https://img.shields.io/npm/dm/@bloxwap/hig?style=flat-square&amp;color=blue"></a>
  <a href="https://github.com/bloxwap/hig/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/npm/l/@bloxwap/hig?style=flat-square&amp;color=blue"></a>
</p>

## Features

- **One design-system package.** Semantic tokens, platform-neutral contracts, React and React Native components, and reusable product blocks.
- **Mobile-first interaction.** Comfortable touch targets, compact Pro layouts, keyboard and focus behavior, safe-area support, reduced motion, localization, and RTL.
- **Provider-driven configuration.** Set brand accent, density, locale, and direction through `HIGProvider`; nested providers inherit omitted settings.
- **Specialized entries.** Web and native charts (`@bloxwap/chart` adapter), optional sound and haptic feedback, native fonts, and Open Graph fonts.
- **Granular exports.** Import only the surface or component you use; there is no root runtime barrel.

## Installation

```sh
npm install @bloxwap/hig @bloxwap/chart
```

`@bloxwap/chart` (`^0.3.0 || ^0.4.0 || ^0.5.0`, tested baseline `0.5.0`) is the one required peer; declaring it optional makes npm 11 drop a host's workspace `@bloxwap/chart` ([`bloxwap/hig#96`](https://github.com/bloxwap/hig/issues/96)).

Every renderer, device, and overlay peer is optional: install only those needed by the entries you import. Install React and React DOM (`^19.1.0`), `@bloxwap/icons` (`^0.1.0`), Radix overlays, and `sonner` for web components, overlays, and the web gesture sheet; React Native and its Expo/community modules (including `@react-native-community/blur@4.4.1`) for native; and Expo audio/haptic or `@bloxwap/sfx` and `@bloxwap/haptic` for feedback.

See the [installation guide](https://github.com/bloxwap/hig/blob/main/docs/installation.md) for platform setup, optional peers, CSS, and font configuration.

## Release status

The current package version is `0.17.1`. HIG is pre-1.0, and breaking changes may ship in any release. See the [changelog](https://github.com/bloxwap/hig/blob/main/CHANGELOG.md) before upgrading.

Release evidence distinguishes automated and simulator checks from owner-attested physical-device acceptance. Current exceptions and remaining adoption work are recorded in the [release gates](https://github.com/bloxwap/hig/blob/main/planning/release-blockers.json) and [release guide](https://github.com/bloxwap/hig/blob/main/docs/governance/release.md).

## Usage

Import the token and component CSS once, then import only the entries you use. Nothing loads from a root barrel.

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
| `@bloxwap/hig/tokens`, `@bloxwap/hig/tokens/css` | Semantic tokens, `resolvePrimaryColor`, role CSS, and `@bloxwap/hig/tokens/manifest` ([README](https://github.com/bloxwap/hig/blob/main/packages/hig/tokens/README.md)) |
| `@bloxwap/hig/contracts` | Platform-neutral types, formatting, feedback, announcements, messages, generated avatar face, and QR encoder ([README](https://github.com/bloxwap/hig/blob/main/packages/hig/contracts/README.md)) |
| `@bloxwap/hig/react/<component>`, `@bloxwap/hig/react/css` | Web components, reusable product blocks, scoped component CSS, and opt-in `@bloxwap/hig/react/css/base` ([README](https://github.com/bloxwap/hig/blob/main/packages/hig/react/README.md)) |
| `@bloxwap/hig/native/<component>` | React Native components ([README](https://github.com/bloxwap/hig/blob/main/packages/hig/native/README.md)) |
| `@bloxwap/hig/chart` | `AltimeterChart` live price chart, `OutcomeChart`, `PriceChart`, and `chartTheme` for `@bloxwap/chart` ([README](https://github.com/bloxwap/hig/blob/main/packages/hig/chart/README.md)) |
| `@bloxwap/hig/native/chart` | React Native SVG altimeter with live prices, open positions, and target crossings |
| `@bloxwap/hig/native/viewport` | 120 Hz Rust + `wgpu` Metal/Vulkan altimeter viewport and native `HigFeed` Hyperliquid engine ([README](https://github.com/bloxwap/hig/blob/main/packages/hig/viewport/README.md)) |
| `@bloxwap/hig/feedback`, `@bloxwap/hig/feedback/<adapter>` | Opt-in web and native sound and haptic feedback adapters ([README](https://github.com/bloxwap/hig/blob/main/packages/hig/feedback/README.md)) |
| `@bloxwap/hig/native-fonts` | Static TTFs for React Native and Expo ([README](https://github.com/bloxwap/hig/blob/main/packages/hig/native-fonts/README.md)) |
| `@bloxwap/hig/og-fonts`, `@bloxwap/hig/og-fonts/node` | Satori and `next/og` faces and the Node loader ([README](https://github.com/bloxwap/hig/blob/main/packages/hig/og-fonts/README.md)) |

`HIGProvider` accepts an opaque sRGB `primaryColor` (`#RGB` or `#RRGGBB`). Omit it to keep Bloxwap green. Custom accents still require contrast review against the surfaces where they appear. Component CSS is scoped to HIG classes; page-wide element defaults are available separately from `@bloxwap/hig/react/css/base`.

## Moving from 0.1

HIG 0.1 published eight packages (`@bloxwap/hig-tokens`, `-contracts`, `-react`, `-native`, `-chart`, `-feedback`, `-native-fonts`, and `-og-fonts`). Replace them with `@bloxwap/hig` and change the hyphen after `hig` to a slash in each import: `@bloxwap/hig-react/button` becomes `@bloxwap/hig/react/button`. Entry names and exports are unchanged. In Next.js, list `'@bloxwap/hig'` in `transpilePackages` or `serverExternalPackages`.

## Documentation

Browse the [published documentation](https://bloxwap.github.io/hig/docs/) and [component catalog](https://bloxwap.github.io/hig/docs/catalog/), or view the source in the [Bloxwap HIG GitHub repository](https://github.com/bloxwap/hig). Start with [principles](https://github.com/bloxwap/hig/blob/main/docs/foundations/principles.md), [installation](https://github.com/bloxwap/hig/blob/main/docs/installation.md), [architecture](https://github.com/bloxwap/hig/blob/main/docs/architecture/001-packages.md), and [platform rules](https://github.com/bloxwap/hig/blob/main/docs/foundations/platform.md).

For stable citations, use the installed HIG version, chapter anchor, and an immutable GitHub commit permalink. Branch links and the live documentation are mutable and can contain unreleased changes.

## License

[MIT](https://github.com/bloxwap/hig/blob/main/LICENSE). Font binaries derived from `@bloxwap/font` are distributed under OFL-1.1.
