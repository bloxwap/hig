# Release candidates, semver and rollback

Local release commands create review artifacts. Publishing requires the separate [maintainer workflow](#maintainer-controlled-registry-publication-56).

```sh
bun install --frozen-lockfile
# Generate missing or stale fonts with fonttools[woff]==4.61.1 and brotli==1.2.1.
bun run generate:fonts
bun run check
bun run examples:check
bun run docs:build
bun run test:docs
bun run quality
bun run bench:check
bun run release:dry-run --channel candidate
bun run release:dry-run --channel stable-simulation
```

Each dry run rebuilds the package and stages one `@bloxwap/hig` tarball, a changelog and a report under `artifacts/release-<channel>/`. The candidate appends `-candidate.sha<commit>` to the version. Stable simulation uses the source version. Both preserve the working package version and Git refs. Build the docs separately to review site changes.

The report records the source commit, package version, files and SHA-256 digest. Check `packedSizes` for the token and font entries. Font binaries belong only under `native-fonts/fonts/` (`og-fonts` reuses those five faces via package exports and relative URLs). The Open Graph entry must compress to less than 1,000,000 bytes. The `chartAdapter` check verifies that `@bloxwap/chart` is a required peer. See the [quality guide](https://bloxwap.github.io/hig/docs/guides/governance/quality/) for package and performance checks.

Publication gates are tracked in `planning/release-blockers.json`. The owner
explicitly authorized the first coordinated npm publication, including the
customizable primary-colour provider, on 2026-10-23; see
[the release authorization](https://github.com/bloxwap/hig/blob/main/evidence/release/owner-authorization-2026-10-23.md)
and [PR #141](https://github.com/bloxwap/hig/pull/141).

Releases 0.1.0 and 0.1.1 used an organization token. Release 0.1.2 uses npm trusted publishing; subsequent workflow executions have no token fallback. Released SFX/Haptic 0.2.0 backends satisfy their setup gates. Physical-device and native-font acceptance use the
existing dated owner attestation from PR #131. Source-parity and named adoption decisions are accepted in #57. Owning-product
rollout and six non-English glossary entries retain scoped exceptions through
2027-01-15; real wallet acceptance and rollback retirement remain open in #110.
These exceptions do not turn unobserved product or physical checks into passes.
The immutable-tag, package-set, tarball-hash and CI checks still apply.

Semver:

- **Major:** breaking changes to token meaning or appearance, typography scale, layout, accessibility or action behaviour, or semantic feedback mapping.
- **Minor:** compatible additions.
- **Patch:** verified fixes.

Until HIG reaches its final version, a breaking change may ship in any release, and a superseded export is removed in the change that replaces it: no deprecated alias is published. The change names the alternative, adds the rename to `codemods/superseded.mjs` (or gives a checklist where a rename cannot be automated), lists the consuming files from `planning/adoption.json` or a code search, and records the removal in the changelog. From the final version on, a deprecated export keeps working for at least one minor release and 30 days, and is removed only in the next major release after consumer PRs are merged or have dated exceptions (see the contribution chapter). Keep code/examples/API/citations at the same source commit; separate package prerelease identifiers are explicit in artifact metadata.

Rollback for an owning pilot: keep the previous package artifacts and lockfile, disable the host feature flag, restore prior renderer/backend imports and rebuild. Keep saved feedback/business data backward-compatible; never erase prior choices. Remove old assets only after production and physical-device proof. Publishing a correction requires a new version and release approval.

## Maintainer-controlled registry publication (#56)

The [publish workflow](https://github.com/bloxwap/hig/blob/main/.github/workflows/publish.yml) runs when a GitHub release is published or a maintainer selects an existing release tag as both the workflow ref and dispatch input. The tag must be an ancestor of `main` and match the root `package.json`, `packages/hig/package.json`, and `packages/hig/rust/Cargo.toml` versions. Release uploads and npm publishing use the `npm-release` environment and require reviewer approval.

1. `security` runs on self-hosted macOS ARM64 while `build-native-target` (ephemeral `macos-15` and `ubuntu-24.04` runners) runs the Rust viewport tests and compiles the three mobile `libhig_gpu.a` staticlibs, and `prepare` (ephemeral `ubuntu-24.04` with `HIG_FONT_CACHE_DISABLE=1` and `HIG_BUN_CACHE_DISABLE=1`) checks the tagged commit, `main` ancestry, coordinated versions, lockfile and hash-pinned font generation, builds the package, and runs lint, type checks, web and native tests, and `packed-smoke.mjs`.
2. `pack-native-viewport` archives `hig-viewport-native-v<version>.tar.gz` and generates `packages/hig/viewport/prebuilt-manifest.json`; `pack` embeds that verified manifest into the staged package, runs `npm pack`, checks that no native/Rust binaries leaked into the npm tarball, and computes its SHA-256 digest.
3. After verification passes and the `npm-release` environment is approved, `publish-native-assets` (`contents: write`) verifies and attaches `hig-viewport-native-v<version>.tar.gz` to the GitHub Release, and `publish` (`id-token: write`) checks out the approved commit, verifies the tarball digest, packed `package/package.json` and embedded `prebuilt-manifest.json`, and idempotently publishes to npm with `--provenance` using npm trusted publishing (`bloxwap/hig`, `publish.yml`, `npm-release`). See [CI runners](https://bloxwap.github.io/hig/docs/guides/ci-runners/) for the full 7-job configuration.

Review downstream apps separately before rollout. Keep the previous package and lockfile available until the owning product has verified the update.
