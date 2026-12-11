# CI runners

GitHub Actions jobs run on self-hosted Apple silicon Mac minis, except for the `publish` job in `publish.yml`:

```yaml
runs-on: [self-hosted, macOS, ARM64]
```

The trusted-publishing job uses GitHub-hosted `ubuntu-24.04`. All other jobs remain self-hosted and do not call `apt`, `sudo`, or Playwright `--with-deps`. Scratch directories use `$RUNNER_TEMP`. Jobs that run npm/Bun/Python export `TMPDIR=$RUNNER_TEMP` through `GITHUB_ENV` (the `runner` context is not available in workflow or job `env`).

## Required on every Mac mini

- macOS on Apple silicon, with the Actions runner registered using the labels `self-hosted`, `macOS`, and `ARM64`
- Git
- Lazy Python 3.10+ bootstrap for native-font cache misses (`fonttools` 4.61.1 requires `>=3.10`). GitHub's `actions/setup-python` macOS builds mkdir `/Users/runner/hostedtoolcache` and fail on these minis (`Permission denied`). CI therefore runs `scripts/ci-native-fonts.sh` first to restore cached TTF faces on disk and only invokes `scripts/ci-setup-python.sh` (relocatable CPython 3.12 installed into `$RUNNER_TEMP` via pinned `uv` 0.13.1) on a cache miss. Cache misses create `$RUNNER_TEMP/hig-fonttools` and install `fonttools[woff]==4.61.1` and `brotli==1.2.1` there; they never write to system site-packages
- Network access to npm and GitHub
- Homebrew `gnu-tar` on **every** mini so `gtar` is on the runner service `PATH` or at `$(brew --prefix)/opt/gnu-tar/bin`. `actions/upload-pages-artifact` invokes `gtar` on macOS (`--hard-dereference` is a GNU option). Install with `brew install gnu-tar`. One machine having it is not enough.
- Disk for persistent local caches: `~/.npm`, `~/Library/Caches/bloxwap-hig/bun-1.4.2`, and `~/Library/Caches/bloxwap-hig/native-fonts`

Node 24.22.1 is installed per self-hosted job by `actions/setup-node` (shipping bundled `npm` 11.19.1, which exceeds npm OIDC's 11.5.1 minimum). It does not need to be the login-shell default. On the minis, `setup-node` must not set `cache: npm` (and must not rely on v5+ automatic npm caching): the minis already keep `~/.npm` on disk, and GitHub's cache store has saved 1.1–1.3 GB archives at about 1 MB/s, producing 27-minute `Post setup-node` tails.

Pinned Bun 1.4.2 is provisioned by `.github/actions/setup-bun/setup.sh`, which atomically caches `@oven/bun-<platform>@1.4.2` under `~/Library/Caches/bloxwap-hig/bun-1.4.2` (installing into `$RUNNER_TEMP`, asserting `--version == 1.4.2`, atomically renaming via `mv -n` into the cache directory, and symlinking `bun` and `bunx` into job-local `$RUNNER_TEMP/hig-bun/bin` on `$GITHUB_PATH`) without ever writing to `~/.bun/bin`.

Both `quality.yml` and `publish.yml` reuse generated native/OG font faces (~4 MB) from the local on-disk cache (`scripts/ci-native-fonts.sh`, under `~/Library/Caches/bloxwap-hig/native-fonts`, keyed on `scripts/generate-native-fonts.py` and `bun.lock`), not from `actions/cache`. Before packing a release tarball, `publish.yml` verifies all 20 generated TTF hashes against their committed manifests via `scripts/font-preflight.mjs`.

## Playwright

CI workflows (`quality.yml`, `publish.yml`, and `docs.yml`) do not install or launch Playwright browsers. Local browser and performance scripts (`scripts/perf/`, `scripts/browser-smoke.mjs`, `scripts/docs-browser-smoke.mjs`) reuse `~/Library/Caches/ms-playwright` on disk if invoked; never save that folder with `actions/cache` on shared minis.

## Visual baselines

CI no longer runs `linux-visual` or Playwright visual baseline lanes in `quality.yml`. Local simulator screenshot comparison tooling remains available in `scripts/visual-diff.mjs` and `scripts/native-sim/`.

## Not required for these workflows

These workflows do not launch browsers, boot simulators, or export React Native Metro bundles in CI. Xcode, an iOS Simulator runtime, JDK 17, Android SDK, and Playwright browsers are only for local `scripts/native-sim/` and local `scripts/perf/` runs.

## Jobs

### HIG candidate quality and dry-run artifacts (`quality.yml`)

| Job | Role |
| --- | --- |
| `quality` | Single required check (`name: quality`) running on `pull_request`, `push` to `main` and `hig/**`, and `workflow_dispatch` |

Step 1 runs `dorny/paths-filter` inline on pull requests so docs-only PRs exit green in ~2 seconds while still reporting the exact required branch-protection status context `quality`. For code PRs and pushes, the single job performs one shallow checkout (`fetch-depth: 1`, `persist-credentials: false`), sets `TMPDIR=$RUNNER_TEMP`, sets up Node 24.22.1 and cached Bun 1.4.2, checks `bun.lock` and runs `bun install --frozen-lockfile`, restores native/OG fonts from disk (bootstrapping Python lazily only on cache misses), runs a single package-only build (`bun run generate && node scripts/build.mjs` — no Next.js `build:docs`), and executes three verification tracks in parallel:

1. `bun run lint && node scripts/tsc.mjs --noEmit && node fixtures/ssr/smoke.mjs && npm pack ./packages/hig --dry-run --ignore-scripts`
2. `bun run test:web`
3. `bun run test:native`

All PR jobs enforce the fork-PR guard (`github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository`). Workflow concurrency cancels superseded PR runs while keeping `main` pushes independent.

### Documentation (`docs.yml`)

| Job | Role |
| --- | --- |
| `security` | Org release security scan on non-PR events, running in parallel with `build` |
| `build` | Inline PR path filter, full-history checkout (`fetch-depth: 0` kept solely here so `check-docs-citations.mjs` can read `v*` tag history), `bun run docs:build`, parallel docs tests (`tests/docs.test.ts` and `tests/docs-site-config.test.ts`) + `hig-docs check`, `gtar` check, and Pages artifact upload on `main` |
| `deploy` | GitHub Pages deploy (`needs: [build, security]`, `environment: github-pages`, `pages: write`, `id-token: write`) from `main` |

`docs.yml` is strictly decoupled from `publish.yml` so npm releases never build or wait on Next.js documentation.

### Registry publication (`publish.yml`)

| Job | Role |
| --- | --- |
| `security` | Org release security scan (`profile: release`, `secrets-days: "7"`), running in parallel with `prepare` |
| `prepare` | Self-hosted macOS ARM64 tag/reviewer preflight, shallow tag checkout, package-only build, parallel verification (`lint`, `tsc.mjs --noEmit`, `test:web`, `test:native`, `fixtures/ssr/smoke.mjs`), `@bloxwap/hig` pack, SHA-256 digest, and uncompressed tarball upload |
| `publish` | GitHub-hosted `ubuntu-24.04` (`needs: [security, prepare]`, `environment: npm-release`, `permissions: { contents: read, id-token: write }`) OIDC publish with `--provenance` |

The release pipeline runs in two waves (`[security, prepare] -> publish`) without the legacy `setup-release` composite action, without downgrading npm to `11.6.1`, without Next.js docs builds, and without a post-publish `registry` consumer matrix.

A published GitHub release or a manual dispatch must use the existing release tag as its ref (`--ref vX.Y.Z`). `prepare` verifies the tag format, exact tag commit SHA, configured `npm-release` required reviewers, `packages/hig/package.json` version parity with the tag, lockfile sync, cached native/OG font SHA-256 manifests, package build, and all core checks in parallel before packing `@bloxwap/hig` into `$RUNNER_TEMP/release` and uploading the tarball (`compression-level: 0`) alongside its `tarball-sha256` output.

`publish` runs on GitHub-hosted `ubuntu-24.04`, as required by [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/). It checks out the exact release tag (`fetch-depth: 1`, `persist-credentials: false`), asserts `git rev-parse HEAD == release-sha`, sets up Node 24.22.1 with `registry-url: https://registry.npmjs.org` and uses its bundled `npm` (11.19.1, verified `>= 11.5.1`), downloads the prepared tarball, verifies both its SHA-256 digest and packed `package/package.json` (`@bloxwap/hig` at the release tag version), and idempotently publishes with `npm publish "$archive" --access public --provenance --ignore-scripts`.

Only the hosted `publish` job has `id-token: write`; `security` and `prepare` have read-only permissions. `@bloxwap/hig` is configured as an npm Trusted Publisher for repository `bloxwap/hig`, workflow `publish.yml`, environment `npm-release`. No workflow step references `NPM_TOKEN` or `NODE_AUTH_TOKEN`, and org security workflows (`security-pr.yml`, `security-nightly.yml` with enforced `actionlint` + `zizmor`, and `security-weekly.yml`) remain active. See the [release policy](https://bloxwap.github.io/hig/docs/guides/governance/release/) and `evidence/release/registry-0.1.2/` for verification.
