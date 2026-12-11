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

The report records the source commit, package version, files and SHA-256 digest. Check `packedSizes` for the token and font entries. Font binaries belong under `native-fonts/fonts/` and `og-fonts/fonts/`. The Open Graph entry must compress to less than 1,000,000 bytes. The `chartAdapter` check verifies that `@bloxwap/chart` is a required peer. See the [quality guide](https://bloxwap.github.io/hig/docs/guides/governance/quality/) for package and performance checks.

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

The [publish workflow](https://github.com/bloxwap/hig/blob/main/.github/workflows/publish.yml) runs when a GitHub release is published or a maintainer selects an existing release tag as both the workflow ref and dispatch input. The tag must match the root and package versions. The workflow uses the `npm-release` environment and requires reviewer approval.

1. The security scan and preparation run on self-hosted macOS runners. Preparation checks the tagged commit, reviewer configuration, lockfile and fonts. It builds the package, runs lint, type checks, web and native tests and server rendering, then packs the tarball and computes its SHA-256 digest.
2. After both jobs pass and the environment is approved, the hosted publication job checks out the approved commit. It verifies the downloaded digest, package name and version. An existing registry version is skipped.
3. A new version is published with provenance using npm trusted publishing. The publisher configuration names `bloxwap/hig`, `publish.yml` and `npm-release`. See [CI runners](https://bloxwap.github.io/hig/docs/guides/ci-runners/) for the job configuration.

Review downstream apps separately before rollout. Keep the previous package and lockfile available until the owning product has verified the update.
