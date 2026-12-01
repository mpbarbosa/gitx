# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.10/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Added a `[c]` shortcut that uses the jsDelivr-mirrored `olinda_copilot_sdk.ts` client to generate a commit draft from staged changes, lets you edit it inline, and then runs `git commit -m ...`.
- Added a `[h]` hint-bar action that opens an inline args box and runs `git help <args>` in the selected repository.
- Added a `[u]` shortcut that runs a recursive submodule-sync script for the selected repository and nested repositories, executing `git submodule sync --recursive` plus `git submodule update --init --recursive`.
- Added Prettier-based repository formatting with `npm run format` and `npm run format:check`.
- Added JSDoc comments across the main source modules and the pajussara CDN sync script.
- Added a dedicated `npm run test:coverage` command and expanded Jest coverage for the Git/TUI helpers.
- Added lockfile drift and lockfile-lint commands plus CI enforcement for the committed npm lockfile.

### Changed

- Updated Copilot commit draft fallback so `[c]` uses the installed `copilot` CLI and its `copilot login` / `GH_TOKEN` / `GITHUB_TOKEN` auth state when no explicit Copilot token is configured.
- Updated workflow metadata and contributor guidance to include the formatter commands and current documentation layout.
- Documented the repository dependency update policy in `README.md`.

## [1.3.4] - 2026-04-13

### Added

- Added contextual status-bar feedback for `git fetch --prune`, `git pull`, and `git push` so the active or last Git action remains visible.

### Changed

- Clear stale command feedback when switching repositories or text views so the primary status bar reflects the current context.

## [1.2.0] - 2026-04-13

### Added

- Added an explicit `[r]` shortcut that runs `git fetch --prune` for the selected repository.
- Added ESLint and markdownlint-cli2 configuration with `npm run lint`, `npm run lint:js`, and `npm run lint:md`.
- Added a GitHub Actions CI workflow that runs linting, tests, build, and type-check validation.

### Changed

- Removed the implicit fetch side effect from the default `git status` view so switching views no longer performs network work automatically.
- Tightened the workflow-facing documentation analysis guidance so `step_02` stays anchored to the markdown files actually in scope.
- Aligned the workflow-facing docs with the live `DirectoryTextBrowserWithStatusBar` UI and documented the `git fetch --prune`, `git pull`, and `git push` shortcuts in `README.md`.

## [1.1.10] - 2026-04-12

### Added

- Added workflow-facing project documentation in `ARCHITECTURE.md` and `FUNCTIONAL_REQUIREMENTS.md`.
- Added `.workflow-config.yaml` so `ai_workflow.js` can execute with project-specific settings.
- Added `.ai_workflow/` to `.gitignore` to keep generated workflow artifacts untracked.
- Added a Jest-based `npm test` workflow for the committed suite under `test/`.
- Added Jest configuration and test-only TypeScript configuration for the Ink app.

### Changed

- Updated the committed tests to run under the repository's ESM setup.
- Updated README and project architecture/requirements guidance for the v1.1.10 validation workflow.
