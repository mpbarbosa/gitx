---
name: update-pajussara-tui-comp
description: >
  Update the pinned pajussara_tui_comp CDN mirror in gitx to the latest
  (or a specified) upstream ref. Use this skill when asked to bump, upgrade,
  or refresh pajussara_tui_comp for this repository.
---

# update-pajussara-tui-comp

## Overview

`gitx` does not install `pajussara_tui_comp` from npm. Instead, it pins an
upstream Git ref in `scripts/sync-pajussara-cdn.mjs` and mirrors a curated set
of built files into `vendor/pajussara_tui_comp/` via `npm run sync:pajussara`.

## Repository-specific update flow

1. **Inspect the current pin** — read `scripts/sync-pajussara-cdn.mjs` and find
   the current `pajussaraRef` value.
2. **Resolve the target ref** — use the latest stable upstream release/tag when
   one exists, or apply the exact ref requested by the user. The ref may be a
   tag or commit SHA because the mirror script supports both.
3. **Update the mirror pin** — change only `pajussaraRef` in
   `scripts/sync-pajussara-cdn.mjs`.
4. **Refresh generated files** — run `npm run sync:pajussara` so
   `vendor/pajussara_tui_comp/` matches the new upstream ref.
5. **Adjust app code if needed** — if the mirrored upstream API changed, update
   the local wrapper in `src/pajussara-cdn.ts` and any dependent usage in
   `src/app.tsx` or tests.
6. **Update docs when they reference the old pin or update process** — keep
   `README.md`, `docs/ARCHITECTURE.md`, and `.github/copilot-instructions.md`
   aligned with the real workflow.
7. **Run the repository validation surface** — prefer the committed scripts:
   `npm run lint`, `npm test`, `npm run build`, and `npm run typecheck`.

## Boundaries

- Treat `vendor/pajussara_tui_comp/` as generated output from the sync script.
  Do not hand-edit mirrored vendor files.
- Keep application-specific adaptation inside `src/`.
- Preserve the repository's ESM import conventions when updating wrappers.

## Related files

- `scripts/sync-pajussara-cdn.mjs` — source of truth for the pinned upstream ref
- `src/pajussara-cdn.ts` — local wrapper around mirrored upstream exports
- `src/app.tsx` — primary consumer of the mirrored UI component
- `vendor/pajussara_tui_comp/` — generated mirror output
- `README.md` and `docs/ARCHITECTURE.md` — documentation for the sync workflow
