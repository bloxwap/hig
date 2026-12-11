# Quality, budgets and evidence

Run these checks from the repository root after [setting up the workspace](https://bloxwap.github.io/hig/docs/guides/governance/release/). The [CI runner guide](https://bloxwap.github.io/hig/docs/guides/ci-runners/) describes the checks that run automatically.

| Command | What it checks |
| --- | --- |
| `bun run check` | Builds the package, runs lint and type checks, exercises web and native components and checks the tarball and server rendering. |
| `bun run examples:check` | Type-checks copyable React and React Native examples against the package exports. |
| `bun run docs:build` then `bun run test:docs` | Generates the static site and checks routes, links, citations, metadata and example coverage. |
| `bun run quality` | Checks exports, platform boundaries, cue hashes, native dependencies, size budgets and scoped design drift. Build the docs first to include the site. |
| `bun run bench:check` | Measures model, bundle, sheet and numeric animation performance against the [performance budgets](https://github.com/bloxwap/hig/blob/main/scripts/perf/budgets.json). |

The [package and docs budgets](https://github.com/bloxwap/hig/blob/main/planning/budgets.json) define the enforced limits. Component bundles and site JavaScript use gzip bytes. Site CSS and font and audio assets use raw bytes. The `shipped` limits count the unminified HIG files reachable from each entry, including modules a bundler might keep in full. Site totals include lazy chunks across every route.

`bun run quality` writes measurements to `evidence/quality-report.json`. Check the version, source commit and working tree status before comparing results. The committed [CI snapshot](https://github.com/bloxwap/hig/blob/main/evidence/ci-refresh.json) records historical results.

Exceptions require path/rule, owner, reason and expiry. Approved brand geometry is exempt from literal-palette detection until review; unrelated primitive/palette copies fail. New repositories should run scoped gates on migrated surfaces and keep dated residuals rather than blanket exemptions.

Physical release review remains pending: iPhone Safari, Android Chrome, native iOS and Android, VoiceOver/TalkBack, large text/RTL, color/font fidelity, actual SFX/haptic output/latency/settings/interruption/background behavior. Coordinate upstream haptic#9. Release artifacts cannot change those “pending” rows into passes.

## Versioned visual regressions

Build the docs and start `bun run docs:preview`. In another terminal, run `node scripts/docs-browser-smoke.mjs review` with Playwright Chromium installed. Review the `evidence/review-*` captures and browser report for navigation, search, state changes, keyboard access and narrow layouts. The browser script runs axe on representative pages.

Compare captures with the previous version at the same viewport, text size and motion setting. Record the browser, platform and commit alongside any accepted visual change. Use the [local simulator tools](https://bloxwap.github.io/hig/docs/guides/ci-runners/#visual-baselines) for native comparisons and record physical observations separately.
