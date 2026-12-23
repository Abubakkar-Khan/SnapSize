# Contributions & Code Provenance

SnapSize is a semester project by **Areeb Khan, Abu Bakar, Abdul Wase, and
Umar Aftaab**. Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar
Aftaab. All rights reserved. This document maps every module to its origin so
the project's authorship and ownership are fully transparent for supervisors,
examiners, and the copyright registration file.

## Original work — written for this project

Core analysis modules (`packages/snap-size/src`):

| Module | What it does |
|---|---|
| `python-ast-bridge.js` | Runs Python's built-in `ast` module to extract imports, unused imports, and memory-pattern warnings from `.py` sources |
| `python-dependency-analyzer.js` | Parses `requirements.txt` / `pyproject.toml` / `poetry.lock`, maps imports to PyPI names, finds unused & duplicate dependencies |
| `memory-analyzer.js` | Babel-AST heuristics for allocation anti-patterns (arrays/objects in loops, spread-in-reduce, repeated copies) |
| `unused-imports.js` | Scope-aware unused import detection for JS/TS/Vue/Svelte |
| `dependency-analyzer.js` | `package.json` + `package-lock.json` (v1/v2/v3) analysis: unused and duplicate dependencies |
| `recommendations.js` | Optimization engine: heavy-package alternatives and safe quick-fix rules |

Extension UI modules (`packages/vscode-Snap-Size/src`):

| Module | What it does |
|---|---|
| `dashboard-panel.js` | Project-wide webview dashboard (KPIs, charts, radial dependency graph) |
| `resource-explorer.js` | Activity-bar tree view of all analysis results |
| `optimization-panel.js` | Before/after optimization cards with apply-fix actions |
| `code-actions.js` | `Ctrl+.` quick-fix provider |
| `state.js` | Central analysis state store |
| `diagnostics.js` | Squiggles/diagnostics for unused imports, memory warnings, heavy packages |
| `project-scanner.js` | Workspace-wide scan for JS/TS and Python projects |

Plus: extension manifest (`package.json`), settings/commands, README, images,
and the Python analyzer's embedded AST script.

## Measurement engine — re-implemented for this project

The bundle-size engine (`scanner.js`, `langs.js`, `parser.js`, `io.js`,
`package-locator.js`, `measure-cache.js`, `bundler.js`, `index.js`, and the
extension shell files `extension.js`, `decorator.js`, `logger.js`, `fs.js`)
was **re-written from scratch for this project**, with a different module
structure, API, and internals. Its design was informed by studying the
open-source [import-cost](https://github.com/wix/import-cost) project
(MIT license, © Wix.com), whose *idea* — showing the minified and gzip cost
of each import inline in the editor — SnapSize builds upon.

Design differences from the project that inspired it:

- One-file bundler with a watchdog race, instead of a webpack timeout plugin
- Class-based virtual workspace, instead of a factory-built input filesystem
- In-memory memoization/dedupe cache, instead of a disk-backed cache
- In-process concurrency pool, instead of a worker farm
- Regex-based `<script>` extraction, instead of a DOM parser (cheerio)
- New public API (`measureImports` with `trace/scanned/measured/complete/failed`
  events), instead of the `importCost` emitter API
- Modern webpack asset modules, instead of `url-loader`/`file-loader`

## Third-party runtime dependencies

All runtime libraries (webpack, Babel, memfs, terser-webpack-plugin, css-loader,
chai, mocha, …) are used unmodified under their own licenses; see
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
