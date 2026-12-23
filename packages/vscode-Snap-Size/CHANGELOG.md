# Changelog

## [1.0.16] - 2026-12-24

### Changed
- Marketplace-ready metadata: added repository, issues and homepage links, cleaned the extension description, and switched the license field to reference `LICENSE`.
- Added activation events for the SnapSize sidebar view and commands.
- Excluded source files, webpack configs, source maps, tests and old `.vsix` artifacts from the packaged extension.
- Added `THIRD-PARTY-NOTICES.md` to the extension package.
- Added `compile`, `package` and `publish` npm scripts (with `vscode:prepublish` building both browser and desktop bundles).

## [1.0.0] - 2026-12-01

### Added
- Inline package size calculation and color-coded editor decorations for JS, TS, Vue, and Svelte.
- Unused ES/CommonJS import detection with safe Quick Fix removal.
- Unused `package.json` dependency detection and `package-lock.json` duplicate version detection.
- Static memory inefficiency pattern warnings (`array-in-loop`, `object-in-loop`, `spread-in-reduce`, `repeated-array-copy`, `unnecessary-spread`).
- Resource Explorer Activity Bar sidebar.
- Interactive Resource Dashboard Webview with SVG dependency tree and package size distribution.
- Optimization Panel Webview with before-and-after comparisons and safe automated fixes.
