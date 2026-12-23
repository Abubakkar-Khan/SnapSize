# ⚡ SnapSize

> **Snap Away the Code Bloat** — An intelligent VS Code extension for real-time bundle-size analysis, dead-code & dependency hygiene, memory-pattern warnings, and actionable optimization.

![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.64.0-007ACC?style=flat-square&logo=visualstudiocode)
![Languages](https://img.shields.io/badge/JS%20%7C%20TS%20%7C%20Python%20%7C%20Vue%20%7C%20Svelte-F7DF1E?style=flat-square)
![License](https://img.shields.io/badge/License-Proprietary%20%7C%20All%20Rights%20Reserved-red?style=flat-square)

SnapSize turns your editor into a lightweight resource-analysis assistant. Instead of guessing why your bundle is bloated or hunting through `package-lock.json`, SnapSize measures imported package sizes inline, flags unused imports and duplicate dependencies, warns about wasteful memory patterns, visualizes your dependency tree, and offers one-click safe fixes.

---

## Table of Contents

- [Example in Action](#example-in-action)
- [What SnapSize Does](#what-snapsize-does)
- [The 4 Interfaces](#the-4-interfaces)
- [Architecture](#architecture)
- [Data Flow](#data-flow)
- [How to Use](#how-to-use)
- [Commands & Settings](#commands--settings)
- [License](#license)
- [Credits](#credits)
- [Development & Testing](#development--testing)

---

## Example in Action

```javascript
import moment from 'moment';                 // ⚡ 290K (gzip: 72K)   [Red: heavy package → suggest dayjs]
import { debounce, filter } from 'lodash';   // ⚡ 71.8K (gzip: 25K)  [Yellow: 'filter' unused + suggest lodash/debounce]
import { v4 as uuidv4 } from 'uuid';           // ⚡ 1.1K (gzip: 500B)  [Green: small package]

// Memory inefficiency warnings detected automatically:
for (let i = 0; i < items.length; i++) {
  const tags = ['work', 'urgent'];             // ⚠ Repeated array allocation inside loop
  const meta = { index: i };                   // ⚠ Repeated object allocation inside loop
}

const names = items.reduce((acc, x) => [...acc, x.name], []); // ⚠ O(n²) accumulator spread in .reduce()
```

```python
import requests                       # 💡 Suggests httpx or stdlib urllib.request
import json                           # ⚠ Unused import 'json'

for i in range(100):
    buf = [1, 2, 3]                   # ⚠ Repeated list allocation inside loop

total = sum([x * x for x in nums])    # ⚠ Unnecessary list comprehension; use generator sum(...)
```

---

## What SnapSize Does

### 1. Real-Time Bundle Size Measurement
Every `import`, `require()`, and dynamic `import()` is bundled in memory with Webpack, minified, and gzipped so you see the true cost of each dependency right next to your code:
- **Green (`< 50 KB`)** — Lightweight package
- **Yellow (`50–100 KB`)** — Medium package
- **Red (`>= 100 KB`)** — Heavy package worth reviewing

### 2. Dead Code & Dependency Hygiene
- **Unused Imports:** Detects unused ES module / CommonJS imports (JS/TS) and scope-aware unused `import` / `from ... import` bindings (Python via built-in `ast`).
- **Unused Dependencies:** Scans your project's source files and compares them against `package.json` (JS/TS) or `requirements.txt` / `pyproject.toml` (Python) to find declared packages that are never imported.
- **Duplicate Dependencies:** Inspects `package-lock.json` (`v1`, `v2`, `v3`) and Python manifests (`requirements.txt`, `pyproject.toml`, `poetry.lock`) to uncover conflicting or repeated package versions.

### 3. Static Memory Pattern Warnings
Traverses the Babel AST (JS/TS) and Python's built-in `ast` to warn about common allocation anti-patterns *(static heuristics, not runtime heap measurements)*:
- **`array-in-loop` / `object-in-loop`:** Creating lists/arrays, dicts/objects, or sets on every loop iteration.
- **`spread-in-reduce`:** Using `[...acc, item]` or `{...acc, ...}` inside `.reduce()`, which causes `O(n²)` copying.
- **`repeated-array-copy` / `unnecessary-spread`:** Repeated `[...arr]`, `.slice()`, `.concat()`, `[ *list ]`, or `.copy()` calls inside loops.
- **`unnecessary-list-comprehension` (Python):** Passing `[...]` instead of a generator expression to `sum()`, `any()`, `all()`, `max()`, or `min()`.

### 4. Optimization Engine & Safe Quick Fixes
Matches heavy libraries against lighter alternatives (JS/TS: `moment` → `dayjs`, `lodash` → `lodash/<fn>`, `axios` → `fetch`, `uuid` → `crypto.randomUUID()`, `chalk` → `picocolors`; Python: `requests` → `httpx`/`urllib.request`, `pandas` → `polars`/`csv`, `bs4` → `selectolax`, `nose` → `pytest`) with **Before vs. After** comparisons and safe **`Ctrl+.`** Quick Fixes.

---

## The 4 Interfaces

| Interface | What It Shows |
|---|---|
| **1. Inline Code Analysis** | `⚡` package sizes beside imports, editor squiggles for unused imports & memory warnings, and **`Ctrl+.`** Quick Fixes. |
| **2. Resource Explorer** | Activity Bar sidebar organized into *Project Summary*, *Analyzed Packages*, *Unused Imports*, *Unused Dependencies*, *Duplicate Dependencies*, *Memory Warnings*, and *Optimization Opportunities*. |
| **3. Resource Dashboard** | Project-wide Webview with KPI cards, package-size bar chart, duplicate versions list, optimization table, and a zoomable/pannable **Radial Dependency Graph**. |
| **4. Optimization Panel** | Detailed cards explaining *why* each issue matters, Before/After code snippets, visual size comparison bars, and **Apply Safe Fix** buttons. |

---

## Architecture

```mermaid
flowchart TD
  subgraph Host["VS Code Extension"]
    Ext["Extension Entry"]
    State["State Store"]
    Scanner["Workspace Scanner"]
    Decorator["Inline Decorator"]
    Diag["Diagnostics and Quick Fixes"]
    Explorer["Resource Explorer"]
    Dashboard["Resource Dashboard"]
    OptPanel["Optimization Panel"]
  end

  subgraph Core["Core Analysis Engine"]
    Parser["AST Parser - Babel"]
    PyBridge["Python AST Adapter - ast"]
    Bundler["Webpack Size Bundler"]
    UnusedImp["Unused Import Detector"]
    MemAnalyzer["Memory Heuristic Analyzer"]
    DepAnalyzer["Dependency and Lockfile Analyzer"]
    PyDepAnalyzer["Python Dependency Analyzer"]
    RecEngine["Optimization Engine"]
  end

  Ext --> Parser
  Ext --> PyBridge
  Ext --> Bundler
  Ext --> UnusedImp
  Ext --> MemAnalyzer
  Ext --> State
  Ext --> Decorator
  Ext --> Diag

  Scanner --> Parser
  Scanner --> PyBridge
  Scanner --> UnusedImp
  Scanner --> MemAnalyzer
  Scanner --> DepAnalyzer
  Scanner --> PyDepAnalyzer
  Scanner --> State

  State --> RecEngine
  State --> Explorer
  State --> Dashboard
  State --> OptPanel
```

### Project Structure

```text
SnapSIze/
├── package.json
├── README.md
├── CONTRIBUTIONS.md
├── THIRD-PARTY-NOTICES.md
└── packages/
    ├── snap-size/             # Core measurement & analysis engine
    │   ├── src/               #   scanner, bundler, locator, cache, analyzers
    │   └── test/              #   Mocha test suite + fixtures
    └── vscode-Snap-Size/      # VS Code extension (UI, diagnostics, quick fixes, webviews)
        └── src/               #   extension entry, decorator, explorer, dashboard, panels
```

---

## Data Flow

```mermaid
sequenceDiagram
  participant Dev as Developer
  participant Editor as VS Code Editor
  participant Core as AST and Bundler Engine
  participant UI as Explorer and Dashboards

  Dev->>Editor: Open or edit JS or TS file
  Editor->>Core: Run AST checks for unused imports and memory warnings
  Core-->>UI: Update diagnostics and Resource Explorer
  Editor->>Core: Bundle imports with Webpack
  Core-->>Editor: Render inline minified and gzip sizes
  Core-->>UI: Update recommendations and Dashboard
```

---

## How to Use

### 1. Install
```powershell
code --install-extension packages/vscode-Snap-Size/snapsize-1.0.8.vsix --force
```
*(Or open `packages/vscode-Snap-Size` in VS Code and press **`F5`** to run in Extension Development Host.)*

### 2. Analyze Any Project (JavaScript, TypeScript, or Python)
1. Open your **JavaScript/TypeScript** project folder (`package.json` + `node_modules`) **or** your **Python** project folder (`requirements.txt` / `pyproject.toml` + `.py` files, with Python 3 installed on PATH) in VS Code.
2. **Inline Sizes & Quick Fixes:** Open any `.js`, `.jsx`, `.ts`, `.tsx`, or `.py` file to view diagnostics and press **`Ctrl+.`** on flagged imports for safe Quick Fixes.
3. **Resource Explorer:** Click the **SnapSize** icon in the left **Activity Bar** to browse packages, unused imports/dependencies, duplicates, memory warnings, and optimizations.
4. **Resource Dashboard:** Press **`Ctrl+Shift+P`** → **`SnapSize: Open Resource Dashboard`** to inspect KPIs, charts, and the interactive radial dependency graph (drag to pan, scroll to zoom, click any node to inspect).
5. **Optimization Panel:** Press **`Ctrl+Shift+P`** → **`SnapSize: Open Optimization Panel`** (or click **Inspect** in the Dashboard) to view Before/After comparisons and click **Apply Safe Fix**.

---

## Commands & Settings

| Command | Description |
|---|---|
| `SnapSize: Open Resource Dashboard` | Opens the Resource Dashboard Webview |
| `SnapSize: Open Optimization Panel` | Opens the Optimization Panel Webview |
| `SnapSize: Rescan Project` | Re-scans `package.json`, `package-lock.json`, `requirements.txt`, `pyproject.toml`, and source files |
| `SnapSize: Toggle Inline Analysis` | Enables or disables inline package size decorations |

| Setting | Default | Description |
|---|---|---|
| `snapsize.smallPackageSize` | `50` | Upper limit (KB) for green highlighting |
| `snapsize.mediumPackageSize` | `100` | Upper limit (KB) for yellow highlighting |
| `snapsize.bundleSizeDecoration` | `"both"` | Show `"both"`, `"minified"`, or `"compressed"` sizes |
| `snapsize.pythonExtensions` | `["\\.py$"]` | File extensions parsed by the Python `ast` analyzer |
| `snapsize.timeout` | `20000` | Bundle calculation timeout (ms) |
| `snapsize.debug` | `false` | Enable debug logging in the **SnapSize** Output channel |

---

## License

**SNAPSIZE: A DEPENDENCY AND RESOURCE ANALYSIS TOOL**

Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab. All rights reserved.

SnapSize is proprietary software. No license or permission is granted to use, copy, modify, distribute, sublicense, sell, or otherwise exploit this software without prior written permission from the copyright owners. See [LICENSE](LICENSE) for the full terms.

Third-party dependencies and the import-cost project remain under their own licenses; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

---

## Credits

SnapSize's measurement engine was re-implemented for this project. The original
idea of measuring editor-inline import costs with an in-memory bundler comes
from the excellent open-source project
[import-cost](https://github.com/wix/import-cost) by Wix.com (MIT license).
See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) and
[CONTRIBUTIONS.md](CONTRIBUTIONS.md) for the full provenance of every module.

---

## Development & Testing

```bash
# Install dependencies
npm install

# Run core engine unit tests (Mocha + Chai)
npm test --workspace=snap-size

# Build & package the VS Code extension (.vsix)
npm run build --workspace=snapsize
```
