# Migration kit

User scope: produce guides, codemods and checklists **inside hig**. No owning repository is pushed, modified, migrated or certified by this repository alone. `@bloxwap/hig` is published on npm (current workspace version `0.17.1`), and the monorepo source audit is recorded in [source reconciliation](../docs/foundations/source-reconciliation.md). Review import maps against the actual consumer source before running a codemod.

Available codemods (preview by default; pass `--write` to apply after review):

- `node codemods/imports.mjs --platform web consumer.tsx` — previews approved named-import migrations (`--platform web|native`) without touching business logic, props, assets, storage or unknown imports. Reports legacy variants and API-review requirements; unsupported/default/namespace/mixed imports remain unchanged.
- `node codemods/superseded.mjs consumer.tsx ...` — rewrites removed paths and renamed exports (such as `recipes/*`, `native/gesture-sheet-next`, `SwapPanelBlock`, `SwapPanel`, `FromPicker`, and `ToPicker`).
- `node codemods/native-blocks.mjs consumer.tsx ...` — splits aggregate `@bloxwap/hig/native/blocks` imports and re-exports into individual `@bloxwap/hig/native/<block>` entries so Metro does not bundle every block; reports `jest.mock` and namespace uses for manual review.

Test fixtures live in hig; no other repo is targeted. Follow [product pilots](../docs/migration/products.md), [SDK docs pilots](../docs/migration/sdk-docs.md), [native pilots](../docs/migration/native.md) and [governance](../docs/governance/adoption.md). Record version, owner, dated exception, linked owning PR, build/visual/keyboard/touch/feedback proof, measured delta and rollback in `planning/adoption.json`. No surface is called migrated without owning-repo evidence.
