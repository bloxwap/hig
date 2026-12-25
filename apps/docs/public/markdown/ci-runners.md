# CI runners

Self-hosted Apple silicon Mac minis run the required `quality` check in `quality.yml` and the organization security scan jobs (`docs.yml`, `publish.yml`, `security-pr.yml`, `security-nightly.yml`, and `security-weekly.yml`):

```yaml
runs-on: [self-hosted, macOS, ARM64]
```

All other workflow jobs run on ephemeral GitHub-hosted runners:

- `rust-viewport` in `quality.yml` runs on `ubuntu-24.04` (installing `mesa-vulkan-drivers` via `sudo apt-get` for headless Vulkan tests).
- `build` and `deploy` in `docs.yml` run on `ubuntu-24.04` (providing native GNU `tar` and fast GitHub Pages uploads).
- Every build, pack, and release job in `publish.yml` (`build-native-target` on `macos-15`/`ubuntu-24.04`, plus `pack-native-viewport`, `prepare`, `pack`, `publish-native-assets`, and `publish` on `ubuntu-24.04`) runs on ephemeral GitHub-hosted runners so releases never share `$HOME` caches or `node_modules` with PR CI.

Self-hosted jobs do not call `apt`, `sudo`, or Playwright `--with-deps`. Scratch directories use `$RUNNER_TEMP`. `quality.yml:quality` and `publish.yml:prepare` export `TMPDIR=$RUNNER_TEMP` through `GITHUB_ENV` (the `runner` context is not available in workflow or job `env`).

## Required on every Mac mini

- macOS on Apple silicon, with the Actions runner registered using the labels `self-hosted`, `macOS`, and `ARM64`
- Git
- Lazy Python 3.10+ bootstrap for native-font cache misses (`fonttools` 4.61.1 requires `>=3.10`). GitHub's `actions/setup-python` macOS builds mkdir `/Users/runner/hostedtoolcache` and fail on these minis (`Permission denied`). CI therefore runs `scripts/ci-native-fonts.sh` first to restore cached TTF faces on disk and only invokes `scripts/ci-setup-python.sh` (relocatable CPython 3.12 installed into `$RUNNER_TEMP` via pinned `uv` 0.13.1) on a cache miss. Cache misses create `$RUNNER_TEMP/hig-fonttools` and install hash-pinned wheels (`fonttools==4.61.1`, `brotli==1.2.1`, and dependencies from `scripts/requirements-fonts.txt`) there; they never write to system site-packages
- Network access to npm and GitHub
- Disk for persistent local caches: `~/.npm`, `~/Library/Caches/bloxwap-hig/bun-1.4.2`, and `~/Library/Caches/bloxwap-hig/native-fonts`

Node 24.22.1 is installed by `actions/setup-node` in every job that invokes Node, npm, or Bun (`quality.yml:quality`, `docs.yml:build`, and the Node/npm jobs in `publish.yml`), shipping bundled `npm` 11.19.1 (which exceeds npm OIDC's 11.5.1 minimum). It does not need to be the login-shell default. On the minis, `setup-node` must not set `cache: npm` (and must not rely on v5+ automatic npm caching): the minis already keep `~/.npm` on disk, and GitHub's cache store has saved 1.1–1.3 GB archives at about 1 MB/s, producing 27-minute `Post setup-node` tails.

Pinned Bun 1.4.2 is provisioned by `.github/actions/setup-bun/setup.sh`, which atomically caches `@oven/bun-<platform>@1.4.2` under `~/Library/Caches/bloxwap-hig/bun-1.4.2` (installing into `$RUNNER_TEMP`, asserting `--version == 1.4.2`, atomically renaming via `mv -n` into the cache directory, and symlinking `bun` and `bunx` into job-local `$RUNNER_TEMP/hig-bun/bin` on `$GITHUB_PATH`) without ever writing to `~/.bun/bin`.

On self-hosted minis, `quality.yml` reuses generated native/OG font outputs from the local on-disk cache (`scripts/ci-native-fonts.sh`, under `~/Library/Caches/bloxwap-hig/native-fonts`, keyed on `scripts/generate-native-fonts.py`, `scripts/ci-generate-fonts.sh`, `scripts/requirements-fonts.txt`, `packages/hig/native-fonts/fonts/OFL.txt`, the committed native/OG font manifests, and the `@bloxwap/font` entries in `bun.lock`), not from `actions/cache`. In contrast, `publish.yml`'s `prepare` job runs on an ephemeral `ubuntu-24.04` runner with `HIG_FONT_CACHE_DISABLE=1` and `HIG_BUN_CACHE_DISABLE=1`, regenerating the 15 static TTF faces from hash-pinned wheels and verifying all committed native and OG manifest SHA-256 digests via `scripts/font-preflight.mjs` before staging the release package.

## Playwright

CI workflows (`quality.yml`, `publish.yml`, and `docs.yml`) do not install or launch Playwright browsers. Local browser and performance scripts (`scripts/perf/`, `scripts/browser-smoke.mjs`, `scripts/docs-browser-smoke.mjs`) reuse `~/Library/Caches/ms-playwright` on disk if invoked; never save that folder with `actions/cache` on shared minis.

## Visual baselines

CI no longer runs `linux-visual` or Playwright visual baseline lanes in `quality.yml`. Local simulator screenshot comparison tooling remains available in `scripts/visual-diff.mjs` and `scripts/native-sim/`.

## Not required for these workflows

These workflows do not launch browsers, boot simulators, or export React Native Metro bundles in CI. Xcode, an iOS Simulator runtime, JDK 17, Android SDK, and Playwright browsers are only for local `scripts/native-sim/` and local `scripts/perf/` runs.

## Jobs

### HIG candidate quality and dry-run artifacts (`quality.yml`)

| Job | Runner | Role |
| --- | --- | --- |
| `quality` | `[self-hosted, macOS, ARM64]` | Required check (`name: quality`) running on `pull_request`, `push` to `main` (ignoring `**/*.md` and GitHub templates), and `workflow_dispatch` |
| `rust-viewport` | `ubuntu-24.04` | Rust viewport workspace tests and `wasm32-unknown-unknown` check when `packages/hig/{rust,viewport}/**`, `scripts/{build-viewport,pack-viewport-native}.mjs`, or `quality.yml` change |

In `quality`, Step 1 runs `dorny/paths-filter` inline on pull requests so docs-only PRs exit green in ~2 seconds while still reporting the exact required branch-protection status context `quality`. For code PRs and pushes, the job performs a shallow checkout (`fetch-depth: 1`, `persist-credentials: false`, `clean: false`) followed by a selective `git clean -ffdx` that preserves `node_modules`, sets `TMPDIR=$RUNNER_TEMP`, sets up Node 24.22.1 and cached Bun 1.4.2, checks `bun.lock` and runs `bun install --frozen-lockfile`, restores native/OG fonts from disk (bootstrapping Python lazily only on cache misses), runs a single package-only build (`bun run generate && node scripts/build.mjs` — no Next.js `build:docs`), and executes three verification tracks in parallel:

1. `bun run lint && node scripts/tsc.mjs --noEmit && node scripts/packed-smoke.mjs`
2. `bun run test:web`
3. `bun run test:native`

In `rust-viewport`, changes are filtered on PRs (`dorny/paths-filter`) and pushes (`gh api` commit compare). When Rust/viewport inputs changed, the job restores `~/.cargo` and `packages/hig/rust/target` via `actions/cache`, installs `mesa-vulkan-drivers` and the `wasm32-unknown-unknown` Rust target in parallel, and runs `cargo test --locked --workspace` followed by `cargo check --locked -p hig-gpu --target wasm32-unknown-unknown`.

Self-hosted PR jobs enforce the fork-PR guard (`github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository`). Workflow concurrency cancels superseded PR runs while keeping `main` pushes independent.

### Documentation (`docs.yml`)

| Job | Runner | Role |
| --- | --- | --- |
| `security` | `[self-hosted, macOS, ARM64]` | Org release security scan on non-PR events, running in parallel with `build` |
| `build` | `ubuntu-24.04` | Inline PR path filter (and `push` `paths` filter on `main`, excluding `packages/hig/{rust,viewport}/**`), full-history checkout (`fetch-depth: 0` kept solely here so `check-docs-citations.mjs` can read `v*` tag history), pre-build committed docs drift and guide-invariant checks on PRs, `bun run docs:build` (which runs `tsc.mjs --noEmit`, link checks, and citation checks), `bun run test:docs`, and Pages artifact upload on `main` |
| `deploy` | `ubuntu-24.04` | GitHub Pages deploy (`needs: [build, security]`, `environment: github-pages`, `pages: write`, `id-token: write`) from `main` |

`docs.yml` is strictly decoupled from `publish.yml` so npm releases never build or wait on Next.js documentation.

### Registry publication (`publish.yml`)

| Job | Runner | Role |
| --- | --- | --- |
| `security` | `[self-hosted, macOS, ARM64]` | Org release security scan (`profile: release`, `secrets-days: "7"`), running in parallel with `build-native-target` and `prepare` |
| `build-native-target` | `macos-15`, `ubuntu-24.04` | 4-way matrix: runs `cargo test --locked --workspace` (`macos-15`) and compiles the three mobile `libhig_gpu.a` staticlibs (`aarch64-apple-ios`, `aarch64-apple-ios-sim` on `macos-15`; `aarch64-linux-android` on `ubuntu-24.04`) |
| `pack-native-viewport` | `ubuntu-24.04` | Downloads the three staticlibs (`needs: [build-native-target]`), runs `scripts/pack-viewport-native.mjs` to produce `hig-viewport-native-v<version>.tar.gz` and `packages/hig/viewport/prebuilt-manifest.json`, and uploads both with SHA-256 digests |
| `prepare` | `ubuntu-24.04` | Validates release tag, immutable commit SHA, `main` ancestry, coordinated version parity across `package.json`, `packages/hig/package.json`, and `packages/hig/rust/Cargo.toml`, lockfile, hash-pinned font generation (`HIG_FONT_CACHE_DISABLE=1`, `HIG_BUN_CACHE_DISABLE=1`), package build, parallel verification (`lint`, `tsc.mjs --noEmit`, `test:web`, `test:native`, `packed-smoke.mjs`), and stages built `packages/hig` outputs |
| `pack` | `ubuntu-24.04` | Combines `prepare` outputs and verified `viewport/prebuilt-manifest.json` (`needs: [prepare, pack-native-viewport]`), packs `@bloxwap/hig`, verifies no native/Rust binaries (`.a`, `.so`, `.dylib`, `.wasm`, `rust/target/`) leaked into the npm tarball, and uploads the tarball (`compression-level: 0`) with its SHA-256 digest |
| `publish-native-assets` | `ubuntu-24.04` | `needs: [security, pack-native-viewport, prepare]`, `environment: npm-release`, `permissions: { contents: write }`; verifies SHA-256 and uploads `hig-viewport-native-v<version>.tar.gz` to the GitHub Release without clobbering |
| `publish` | `ubuntu-24.04` | `needs: [security, pack-native-viewport, prepare, pack, publish-native-assets]`, `environment: npm-release`, `permissions: { contents: read, id-token: write }`; verifies commit SHA, tarball SHA-256, packed `package/package.json`, and embedded `prebuilt-manifest.json`, then publishes via npm OIDC trusted publishing with `--provenance` |

A published GitHub release or a manual dispatch must use the existing release tag as its ref (`--ref vX.Y.Z`). `prepare` verifies that the tag starts with `v`, matches `GITHUB_REF`, is an ancestor of `main`, and matches the versions in root `package.json`, `packages/hig/package.json`, and `packages/hig/rust/Cargo.toml` before building and running all core checks in parallel.

`publish-native-assets` and `publish` are separated under the `npm-release` environment so `contents: write` and `id-token: write` never share a job. `publish` runs on GitHub-hosted `ubuntu-24.04` as required by [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/), checks out the exact release tag (`fetch-depth: 1`, `persist-credentials: false`), asserts `git rev-parse HEAD == release-sha`, sets up Node 24.22.1 with `registry-url: https://registry.npmjs.org` and uses its bundled `npm` (verified `>= 11.5.1`), downloads and verifies the packed tarball, and idempotently publishes with `npm publish "$archive" --access public --provenance --ignore-scripts`.

`@bloxwap/hig` is configured as an npm Trusted Publisher for repository `bloxwap/hig`, workflow `publish.yml`, environment `npm-release`. No workflow step references `NPM_TOKEN` or `NODE_AUTH_TOKEN`, and org security workflows (`security-pr.yml`, `security-nightly.yml` with enforced `actionlint` + `zizmor`, and `security-weekly.yml`) remain active. See the [release policy](https://bloxwap.github.io/hig/docs/guides/governance/release/) and `evidence/release/registry-0.1.2/` for verification.
