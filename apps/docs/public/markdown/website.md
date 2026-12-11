# Documentation website and migration shell

The HIG site uses Next.js static export and Fumadocs. The [component catalog](https://bloxwap.github.io/hig/docs/catalog/) links to each live preview, its code and the corresponding API. Share a particular state by copying its link. The examples use sample actions and never submit an order or connect a wallet.

The homepage gallery links each example to its reference. On a component page, choose a state once, then switch between **Preview**, **React code** and **Native code**. Native alternatives are labeled when there is no direct renderer. Run native examples in the Expo gallery for platform testing.

The Markdown chapters in `docs/` own the guidelines. The glossary is generated from `docs/foundations/glossary.json`. Edit `planning/examples.json` for component descriptions, state names and example bodies. The generator reads the package declarations and produces the reference pages, navigation, static search inputs, Markdown downloads, catalog data and `llms.txt`. Edit the sources and regenerate these outputs together.

Use Node.js 24 or later and the pinned Bun version at the repository root.

```sh
bun install --frozen-lockfile
bun run docs:prepare
bun run docs:dev
```

Development runs at `http://localhost:3905/`. Build the static site with `bun run docs:build` and serve it with `bun run docs:preview` at `http://localhost:4174/hig/`. Production uses `/hig` by default. To change the host, set `HIG_DOCS_ORIGIN` and `NEXT_PUBLIC_BASE_PATH` without trailing slashes. The export includes redirects for previous guide, component and catalog URLs, preserving the query string and fragment.

## Reusing the shell for issue #34

Each SDK keeps its own content and distinctive demo: Hyperliquid market playground, Chart preview, Font type tester, SFX sound board, Haptic interaction demos. Start with HIG's `next.config.mjs`, PostCSS/source config, `lib/source.ts`, root/docs layouts, provider/search and MDX component mapping. Set the product title, repository, base path and port. Copy the shell code as a starting template, then import the versioned HIG token CSS, React CSS and font assets rather than copying palette values or primitive implementations. Keep the SDK's existing `content/docs` as its normative collection, or generate it from one existing Markdown source as HIG does; never maintain two authored guides.

Place SDK demos behind a client boundary like `components/demo.tsx`; keep documentation server-rendered and searchable. Compose HIG install/copy/code/callout controls in those demos. Preserve each SDK's static search, llms.txt, sitemap, metadata and legacy URLs. Match the production base path during browser tests. Run build, lint, typecheck, example checks and the docs gates, capture desktop/mobile pages and the distinctive demo, and record exceptions and package versions in the #34 migration matrix. This HIG change provides the shell; it does not claim the five separate SDK migrations are complete.

## Validation

Run `bun run check` for the package and `bun run examples:check` for the copyable web and native examples. The docs build checks types, links, headings and published citations. Run `bun run test:docs` against the built site and `node scripts/docs-browser-smoke.mjs` with the preview server running to exercise navigation, example states, keyboard access and narrow layouts.

The Documentation workflow publishes the static export from `main` to [GitHub Pages](https://bloxwap.github.io/hig/). Local builds do not deploy. Package publishing is a separate workflow.

The current JavaScript, CSS and font limits live in `planning/budgets.json`. The JavaScript and CSS budgets cover all split routes. Use the [quality guide](https://bloxwap.github.io/hig/docs/guides/governance/quality/) for the measurement scope and evidence requirements.
