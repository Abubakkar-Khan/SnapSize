# SnapSize — Snap Away the Code Bloat

**SnapSize** is an intelligent static code analysis, bundle-cost measurement, and resource-optimization extension for Visual Studio Code.

## Key Features

- **Inline Package Size Analysis:** Displays `⚡ <size> (gzip: <gzip>)` beside `import` and `require` statements in JavaScript, TypeScript, Vue, and Svelte files.
- **Cross-Language AST Support (JS/TS + Python):** Analyzes `.js`, `.jsx`, `.ts`, `.tsx`, `.vue`, `.svelte` via Babel and `.py` files via Python's built-in `ast` module.
- **Unused Import & Dependency Detection:** Flags unused imports in source files and unused dependencies in `package.json`, `requirements.txt`, and `pyproject.toml`.
- **Duplicate Dependency Detection:** Scans `package-lock.json` and Python manifests (`requirements.txt`, `pyproject.toml`, `poetry.lock`) to uncover conflicting or repeated package versions.
- **Static Memory Pattern Warnings:** Detects potentially wasteful patterns such as array/object allocations inside loops, `O(n²)` spreads in `.reduce()`, and repeated array copies.
- **Resource Explorer Sidebar:** Dedicated Activity Bar view listing analyzed packages, unused imports, unused/duplicate dependencies, memory warnings, and optimization opportunities.
- **Resource Dashboard:** Interactive project-wide report with KPI cards, package size distribution chart, and an interactive SVG dependency tree.
- **Optimization Panel & Safe Quick Fixes:** Explains why each issue matters, compares before-and-after bundle sizes, and applies safe automatic fixes.

## How to Use

1. **Open a JS/TS or Python Project:** Open any workspace containing `package.json` + `node_modules`, or a Python project with `requirements.txt` / `pyproject.toml` + `.py` files.
2. **View Inline Sizes & Diagnostics:** Open any `.js`, `.jsx`, `.ts`, `.tsx`, `.vue`, `.svelte`, or `.py` file to see inline package sizes (JS/TS), unused-import warnings, and memory pattern hints. Press **`Ctrl+.`** on any highlighted line to apply a Quick Fix.
3. **Explore the Sidebar:** Click the **SnapSize** icon in the left **Activity Bar** to browse Analyzed Packages, Unused Imports, Unused Dependencies, Duplicate Dependencies, Memory Warnings, and Optimization Opportunities.
4. **Open the Dashboard or Optimization Panel:** Press **`Ctrl+Shift+P`** and run:
   - `SnapSize: Open Resource Dashboard`
   - `SnapSize: Open Optimization Panel`
   - `SnapSize: Rescan Project`
   - `SnapSize: Toggle Inline Analysis`

## Configuration

All settings are under `snapsize.*` in VS Code Settings (`smallPackageSize`, `mediumPackageSize`, `bundleSizeDecoration`, `bundleSizeColoring`, `timeout`, `debug`).

## License

Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab. All rights reserved.

SnapSize is proprietary software. No use, copying, modification, distribution,
sublicensing, or sale is permitted without prior written permission from the
copyright owners. See [LICENSE](LICENSE) for full terms.
