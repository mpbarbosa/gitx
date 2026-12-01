# gitx

TypeScript Ink TUI app for Git commands with MCP.

## Getting started

```bash
npm install
npm test
npm run dev
```

## Available commands

```bash
npm run sync:pajussara
npm run sync:olinda
npm run dev
npm run lockfile:sync
npm run lockfile:sync-check
npm run lockfile:lint
npm run format
npm run format:check
npm run lint
npm run lint:js
npm run lint:md
npm test
npm run test:coverage
npm run test:docker
npm run build
npm run start
npm run typecheck
```

Run the full Jest test surface inside Docker with `npm run test:docker` or `./scripts/test-in-docker.sh`. The wrapper uses a Node 22 container, installs dependencies in-container, and runs every `test*` npm script except the Docker wrapper itself.

`pajussara_tui_comp` and the runtime-safe `olinda_copilot_sdk.ts` modules used by gitx are pulled from the jsDelivr GitHub CDN into a generated `vendor/` directory when these commands run. The current app uses `DirectoryTextBrowserWithStatusBar` as the base two-pane TUI, roots the browser at `/home/mpb/Documents/GitHub`, shows `git status --short --branch` in the right pane by default, stages the selected repository with `git add .` via `[a]`, lets you switch that pane to `git diff` with `[d]` or `git branch` with `[b]`, opens a second-level `git log` options bar with `[l]` before running `git log` or `git log --oneline`, opens an inline args box with `[h]` before running `git help <args>`, generates a Copilot-backed commit draft from staged changes with `[c]` before letting you edit and run `git commit -m ...` by using an explicit Copilot access token from `COPILOT_GITHUB_TOKEN`, `GITHUB_COPILOT_TOKEN`, or `COPILOT_TOKEN`, or by falling back to the installed `copilot` CLI when no explicit token is configured; that fallback uses the CLI's own `copilot login` state and can also honor `GH_TOKEN` or `GITHUB_TOKEN`, refreshes remote refs with `git fetch --prune` on demand via `[r]`, recursively runs `git submodule sync --recursive` plus `git submodule update --init --recursive` for the selected repository and nested repositories via `[u]`, and runs `git pull` with `[p]` or `git push` with `[x]` against the selected folder. The primary status bar now shows which Git action is running, completed, or failed so networked commands are visible instead of silent.

## Dependency update policy

- Update dependencies through `package.json` and commit the matching `package-lock.json` in the same change.
- Run `npm run lockfile:sync` after any dependency or version-range edit so the lockfile stays deterministic.
- Use `npm run lockfile:sync-check` to confirm the committed lockfile is current, and `npm run lockfile:lint` to enforce HTTPS-only npm registry URLs plus integrity and package-name validation.
- CI runs both lockfile checks before the rest of the validation pipeline so stale or suspicious lockfiles fail fast.

## Workflow automation

This repository now includes `.workflow-config.yaml` plus `README.md`, `docs/ARCHITECTURE.md`, `docs/FUNCTIONAL_REQUIREMENTS.md`, and `CHANGELOG.md` so `ai_workflow.js` has the project metadata and documentation context it expects.

Repository automation metadata and project-specific Copilot guidance live under `.github/`.

The workflow configuration can now run the committed lockfile, format, lint, and test surface through `npm run lockfile:sync-check`, `npm run lockfile:lint`, `npm run format:check`, `npm run lint`, `npm test`, and `npm run test:coverage`.
