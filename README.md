# ⚡ SnapSize

> **Snap Away the Code Bloat** — An intelligent VS Code extension for real-time bundle-size analysis, dead-code & dependency hygiene, memory-pattern warnings, and actionable optimization.

![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.64.0-007ACC?style=flat-square&logo=visualstudiocode)
![Languages](https://img.shields.io/badge/JS%20%7C%20TS%20%7C%20Vue%20%7C%20Svelte-F7DF1E?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-34D399?style=flat-square)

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

---

## What SnapSize Does

### 1. Real-Time Bundle Size Measurement
Every `import`, `require()`, and dynamic `import()` is bundled in memory with Webpack, minified, and gzipped so you see the true cost of each dependency right next to your code:
- **Green (`< 50 KB`)** — Lightweight package
- **Yellow (`50–100 KB`)** — Medium package
- **Red (`>= 100 KB`)** — Heavy package worth reviewing

### 2. Dead Code & Dependency Hygiene
- **Unused Imports:** Detects unused ES module specifiers and CommonJS `require` bindings (while respecting JSX `React` usage and TypeScript type-only references).
- **Unused Dependencies:** Scans your project's source files and compares them against `package.json` to find installed packages that are never imported.
- **Duplicate Dependencies:** Inspects `package-lock.json` (`v1`, `v2`, and `v3`) to uncover packages installed with multiple conflicting versions.

### 3. Static Memory Pattern Warnings
Traverses the Babel AST to warn about common allocation anti-patterns *(static heuristics, not runtime heap measurements)*:
- **`array-in-loop` / `object-in-loop`:** Creating `[...]`, `{...}`, `new Array()`, `new Map()`, or `new Set()` on every loop iteration.
- **`spread-in-reduce`:** Using `[...acc, item]` or `{...acc, ...}` inside `.reduce()`, which causes `O(n²)` copying.
- **`repeated-array-copy` / `unnecessary-spread`:** Repeated `[...arr]`, `.slice()`, or `.concat()` calls inside loops or redundant literal spreads.

### 4. Optimization Engine & Safe Quick Fixes
Matches heavy libraries against lighter alternatives (e.g., `moment` → `dayjs` / `date-fns`, `lodash` → `lodash/<fn>`, `axios` → native `fetch`, `uuid` → `crypto.randomUUID()`, `chalk` → `picocolors`) with **Before vs. After** size comparisons and safe **`Ctrl+.`** Quick Fixes.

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
    Bundler["Webpack Size Bundler"]
    UnusedImp["Unused Import Detector"]
    MemAnalyzer["Memory Heuristic Analyzer"]
    DepAnalyzer["Dependency and Lockfile Analyzer"]
    RecEngine["Optimization Engine"]
  end

  Ext --> Parser
  Ext --> Bundler
  Ext --> UnusedImp
  Ext --> MemAnalyzer
  Ext --> State
  Ext --> Decorator
  Ext --> Diag

  Scanner --> Parser
  Scanner --> UnusedImp
  Scanner --> MemAnalyzer
  Scanner --> DepAnalyzer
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
└── packages/
    ├── import-cost/            # Core AST, dependency, memory, and bundle-size engine
    └── vscode-import-cost/     # VS Code extension (UI, diagnostics, quick fixes, webviews)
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
code --install-extension packages/vscode-import-cost/snapsize-1.0.3.vsix --force
```
*(Or open `packages/vscode-import-cost` in VS Code and press **`F5`** to run in Extension Development Host.)*

### 2. Analyze Any Project
1. Open your JavaScript, TypeScript, or React project folder (containing `package.json` and `node_modules`) in VS Code.
2. **Inline Sizes & Quick Fixes:** Open any `.js`, `.jsx`, `.ts`, or `.tsx` file to view `⚡` package sizes and press **`Ctrl+.`** on flagged imports for safe Quick Fixes.
3. **Resource Explorer:** Click the **SnapSize** icon in the left **Activity Bar** to browse packages, unused imports/dependencies, duplicates, memory warnings, and optimizations.
4. **Resource Dashboard:** Press **`Ctrl+Shift+P`** → **`SnapSize: Open Resource Dashboard`** to inspect KPIs, charts, and the interactive radial dependency graph (drag to pan, scroll to zoom, click any node to inspect).
5. **Optimization Panel:** Press **`Ctrl+Shift+P`** → **`SnapSize: Open Optimization Panel`** (or click **Inspect** in the Dashboard) to view Before/After comparisons and click **Apply Safe Fix**.

---

## Commands & Settings

| Command | Description |
|---|---|
| `SnapSize: Open Resource Dashboard` | Opens the Resource Dashboard Webview |
| `SnapSize: Open Optimization Panel` | Opens the Optimization Panel Webview |
| `SnapSize: Rescan Project` | Re-scans `package.json`, `package-lock.json`, and source files |
| `SnapSize: Toggle Inline Analysis` | Enables or disables inline package size decorations |

| Setting | Default | Description |
|---|---|---|
| `snapsize.smallPackageSize` | `50` | Upper limit (KB) for green highlighting |
| `snapsize.mediumPackageSize` | `100` | Upper limit (KB) for yellow highlighting |
| `snapsize.bundleSizeDecoration` | `"both"` | Show `"both"`, `"minified"`, or `"compressed"` sizes |
| `snapsize.timeout` | `20000` | Bundle calculation timeout (ms) |
| `snapsize.debug` | `false` | Enable debug logging in the **SnapSize** Output channel |

---

## Development & Testing

```bash
# Install dependencies
npm install

# Run core analyzer unit tests (Mocha + Chai)
npm test --workspace=import-cost

# Build & package the VS Code extension (.vsix)
npm run build --workspace=snapsize
```
