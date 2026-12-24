# ADR 001: platform renderers, shared contracts

Status: accepted for candidate 0.1.0. Issues #4, #5. Evidence: `evidence/upstream-inventory.json`.

```mermaid
graph TD
  Tokens[HIG tokens] --> Web[HIG React]
  Tokens --> Native[HIG Native]
  Contracts[HIG contracts] --> Web
  Contracts --> Native
  Contracts --> Feedback[optional feedback adapters]
  Web --> Docs[docs and consumer fixtures]
  Native --> Expo[Expo gallery]
```

HIG publishes one package, `@bloxwap/hig`; each area below is a subpath entry of it, built from its own `packages/hig/<entry>` source folder. `@bloxwap/hig/tokens` owns palette, density, units and generation; `@bloxwap/hig/contracts` owns platform-neutral types and formatting. `@bloxwap/hig/react` and `@bloxwap/hig/native` own renderers (including `@bloxwap/hig/native/chart` for the SVG altimeter and `@bloxwap/hig/native/viewport` for the 120 Hz Rust + `wgpu` Metal/Vulkan viewport and `HigFeed` engine). `@bloxwap/hig/chart` owns `AltimeterChart`, `OutcomeChart`, and the web adapter for `@bloxwap/chart` (`PriceChart`, `chartTheme`), and `@bloxwap/chart` is the package's only required peer (#96). No other entry imports `@bloxwap/chart`, and the peer is never optional: an optional peer on it made npm 11 drop chart's workspace copy when that repository regenerated its lockfile. `@bloxwap/hig/feedback` owns optional adapter entry points. `@bloxwap/hig/native-fonts` ships the 15 static native TTFs under `native-fonts/fonts/` (#64), and `@bloxwap/hig/og-fonts` exposes the five Latin faces that Satori/`next/og` cards need (#99) by reusing those same files via package exports and relative URLs. Both manifests are generated from pinned `@bloxwap/font` sources by `bun run generate:fonts`, and `native-fonts/fonts/` is the only folder in the package allowed to contain font binaries. Web entries never resolve them. Base controls never load audio, haptics, charts, Expo or another platform. Each component has an individual export; CSS is explicit and side-effectful. Plain HTML consumers use tokens/CSS alone.

Validation matrix: Node 24+, TypeScript 6.0 / TypeScript 7.1 (`tsrs`), React/DOM 19.3 (peer `^19.1.0`), RN 0.81.5 with Expo 54 (React 19.1.0), RN 0.83.10 with Expo 55 (React 19.2.0, #68) and RN 0.88.1 with Expo 58 (React 19.3.0), Vite 6.4, and Next 16.5 webpack. NativeWind styling remains outside the supported StyleSheet consumer path. Use StyleSheet on RN and plain CSS on web; Tailwind may refer to `var(--hig-*)` without scanning HIG sources. The pinned monorepo source now documents web/native rem roots of 16; see source reconciliation. Never infer native sizes by replacing `rem` with `dp`.

Prefer built-in semantic controls; modal/disclosure behavior must retain keyboard, focus restoration and descriptions. The `@bloxwap/hig/chart` entry imports the chart SDK only on the client. Libraries retain upstream licenses; extracted tokens and mark have commit provenance, no vendor engine source is copied. Font binaries remain owned by @bloxwap/font (OFL-1.1).

Deprecation plan: inventory all live references, map variants to intent/density, run migration diff and consumer validation, switch a pilot behind a host flag, then delete unused copies. App comfortable targets and Pro compact rows are intentional. HIG cannot retire owning-repository copies within this hig-only change. API/token/behavior changes follow semver; breaking accessibility behavior counts as breaking. Support upgrades require web, SSR and Metro evidence with a documented rollback before changing the matrix.
