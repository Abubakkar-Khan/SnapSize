# SnapSize

> **Snap Away the Code Bloat** — A Visual Studio Code extension for inline bundle-size analysis, unused & duplicate dependency detection, memory-pattern warnings, and actionable optimization.

---

## Table of Contents

- [Features](#features)
- [Architecture](#architecture)
- [Data Flow](#data-flow)
- [How to Use](#how-to-use)
- [Commands & Settings](#commands--settings)
- [Development & Testing](#development--testing)

---

## Features

- **Inline Bundle Sizes:** Displays minified and gzipped package sizes (`⚡ <size> (gzip: <gzip>)`) beside `import` and `require` statements in `.js`, `.jsx`, `.ts`, `.tsx`, `.vue`, and `.svelte` files, color-coded by size (`< 50 KB` green, `50–100 KB` yellow, `>= 100 KB` red).
- **Unused Import & Dependency Detection:** Flags unused ES/CommonJS imports in source files and unused dependencies in `package.json`.
- **Duplicate Dependency Detection:** Scans `package-lock.json` to highlight packages installed with multiple versions.
- **Memory Pattern Warnings:** Static AST checks for `array-in-loop`, `object-in-loop`, `spread-in-reduce`, `repeated-array-copy`, and `unnecessary-spread`.
- **Resource Explorer Sidebar:** Activity Bar view showing Project Summary, Analyzed Packages, Unused Imports, Unused Dependencies, Duplicate Dependencies, Memory Warnings, and Optimization Opportunities.
- **Resource Dashboard:** Interactive Webview with KPI cards, package size chart, duplicate dependencies, and a zoomable/pannable **Radial Dependency Graph**.
- **Optimization Panel & Safe Quick Fixes:** Explains *why* each issue matters, shows Before/After bundle comparisons, and applies safe automatic fixes (`Ctrl+.` or **Apply Safe Fix**).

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

### 2. Analyze a Project
1. Open any JavaScript, TypeScript, or React project folder (with `package.json` and `node_modules`) in VS Code.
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
