# SnapSize — Technical Specification & Software Documentation

> **Document Standard:** AST STD-100  
> **Document ID:** AST-STD-100-SNAPSIZE-001  
> **Project:** SnapSize — *Snap Away the Code Bloat*  
> **Version:** 1.0.0  
> **Status:** Baseline Release  
> **Target Platform:** Visual Studio Code (`^1.64.0`) · Node.js (`>=16`)  

---

## Document Control & Revision History

| Version | Date | Author | Description |
|---|---|---|---|
| 1.0.0 | 2026-12-01 | SnapSize Engineering Team | Initial AST STD-100 baseline specification, architecture diagrams, and operational documentation. |

---

## Table of Contents

1. [1. Purpose and Scope](#1-purpose-and-scope)
   - [1.1 System Overview](#11-system-overview)
   - [1.2 Supported Languages and Runtimes](#12-supported-languages-and-runtimes)
   - [1.3 Out of Scope](#13-out-of-scope)
2. [2. System Architecture](#2-system-architecture)
   - [2.1 System Context Diagram](#21-system-context-diagram)
   - [2.2 High-Level Component Diagram](#22-high-level-component-diagram)
   - [2.3 Class Diagram](#23-class-diagram)
   - [2.4 Directory and Module Structure](#24-directory-and-module-structure)
3. [3. Core Analysis Pipeline & Data Flow](#3-core-analysis-pipeline--data-flow)
   - [3.1 Data Flow Diagram (DFD Level 1)](#31-data-flow-diagram-dfd-level-1)
   - [3.2 Analysis Sequence Diagram](#32-analysis-sequence-diagram)
   - [3.3 AST & Static Analysis Engine](#33-ast--static-analysis-engine)
   - [3.4 Dependency & Lockfile Analyzer](#34-dependency--lockfile-analyzer)
   - [3.5 Memory Inefficiency Heuristic Engine](#35-memory-inefficiency-heuristic-engine)
4. [4. User Interfaces](#4-user-interfaces)
   - [4.1 Interface 1: Inline Code Analysis & Quick Fixes](#41-interface-1-inline-code-analysis--quick-fixes)
   - [4.2 Interface 2: Resource Explorer Sidebar](#42-interface-2-resource-explorer-sidebar)
   - [4.3 Interface 3: Resource Dashboard Webview](#43-interface-3-resource-dashboard-webview)
   - [4.4 Interface 4: Optimization Panel Webview](#44-interface-4-optimization-panel-webview)
   - [4.5 UI State Synchronization Diagram](#45-ui-state-synchronization-diagram)
5. [5. Requirements Traceability Matrix](#5-requirements-traceability-matrix)
   - [5.1 Functional Requirements](#51-functional-requirements)
   - [5.2 Non-Functional Requirements](#52-non-functional-requirements)
6. [6. Optimization Rules & Estimation Model](#6-optimization-rules--estimation-model)
   - [6.1 Curated Package Alternatives](#61-curated-package-alternatives)
   - [6.2 Measured vs. Estimated Data Policy](#62-measured-vs-estimated-data-policy)
7. [7. Installation, Build, and Verification](#7-installation-build-and-verification)
   - [7.1 Prerequisites](#71-prerequisites)
   - [7.2 Setup and Build](#72-setup-and-build)
   - [7.3 Running Tests](#73-running-tests)
8. [8. User Guide: How to Use SnapSize](#8-user-guide-how-to-use-snapsize)
   - [8.1 Installing and Launching](#81-installing-and-launching)
   - [8.2 Inline Analysis and Quick Fixes](#82-inline-analysis-and-quick-fixes)
   - [8.3 Resource Explorer Sidebar](#83-resource-explorer-sidebar)
   - [8.4 Resource Dashboard and Dependency Graph](#84-resource-dashboard-and-dependency-graph)
   - [8.5 Optimization Panel and Safe Fixes](#85-optimization-panel-and-safe-fixes)
9. [9. Commands and Configuration Reference](#9-commands-and-configuration-reference)

---

## 1. Purpose and Scope

### 1.1 System Overview

**SnapSize** is a static code analysis, bundle-cost measurement, and resource-optimization extension for Visual Studio Code. It provides developers with immediate, in-editor visibility into:

- **Package Bundle Cost:** Minified and gzipped sizes of imported third-party packages displayed inline beside `import` and `require` statements.
- **Dead Code & Dependency Hygiene:** Detection of unused ES module / CommonJS imports, unused `package.json` dependencies, and duplicate package versions in `package-lock.json`.
- **Memory Pattern Warnings:** Static AST heuristics that identify potentially wasteful allocations (e.g., array/object creation in loops, `O(n²)` accumulator spreads in `.reduce()`, repeated array copies).
- **Actionable Optimization Guidance:** Curated lighter package alternatives, before-and-after bundle size comparisons, and safe automatic Quick Fixes.

### 1.2 Supported Languages and Runtimes

| Language / Format | File Extensions | Parser Mode |
|---|---|---|
| JavaScript | `.js`, `.jsx`, `.mjs`, `.cjs` | Babel (`flow`, `jsx`, `dynamicImport`, `objectRestSpread`) |
| TypeScript | `.ts`, `.tsx` | Babel (`typescript`, `jsx`, `decorators`, `dynamicImport`) |
| Vue Single-File Components | `.vue` | `<script>` block extraction + TypeScript AST |
| Svelte Components | `.svelte` | `<script>` block extraction + TypeScript AST |

### 1.3 Out of Scope

- Building a custom compiler or bundler from scratch.
- Claiming exact runtime heap/memory consumption from static source analysis.
- Machine learning or AI-based model training for code rewriting.
- Multi-language support outside the JavaScript/TypeScript ecosystem.

---

## 2. System Architecture

SnapSize is structured as a decoupled two-layer architecture:

1. **Core Analysis Engine:** Platform-agnostic Node.js static analysis, AST parsing, dependency/lockfile inspection, recommendation generation, and Webpack-backed bundle size calculation.
2. **VS Code Extension Host:** Editor integration layer managing inline decorations, diagnostics, Quick Fix code actions, workspace scanning, reactive state, and Webview/TreeView UI surfaces.

### 2.1 System Context Diagram

```mermaid
flowchart LR
  Dev["Developer"] -->|"Edits code and triggers commands"| VSCode["Visual Studio Code IDE"]
  VSCode -->|"Document events and UI rendering"| SnapSize["SnapSize Extension"]
  SnapSize -->|"Inline sizes, diagnostics, views"| VSCode
  SnapSize -->|"Reads source files and manifests"| Workspace["Project Workspace Files"]
  SnapSize -->|"Resolves installed packages"| NodeModules["Local node_modules"]
```

### 2.2 High-Level Component Diagram

```mermaid
flowchart TD
  subgraph Host["VS Code Extension Host"]
    Ext["Extension Entry"]
    State["Reactive State Store"]
    Scanner["Workspace Scanner"]
    Decorator["Inline Decorator"]
    Diag["Diagnostics Provider"]
    CodeAction["Quick Fix Provider"]
    Explorer["Resource Explorer"]
    Dashboard["Resource Dashboard"]
    OptPanel["Optimization Panel"]
  end

  subgraph Core["SnapSize Core Analysis Engine"]
    Bundler["Bundle Size Calculator"]
    Parser["AST Parser"]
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
  Ext --> CodeAction

  Scanner --> Parser
  Scanner --> UnusedImp
  Scanner --> MemAnalyzer
  Scanner --> DepAnalyzer
  Scanner --> State

  State --> RecEngine
  State --> Explorer
  State --> Dashboard
  State --> OptPanel

  CodeAction --> OptPanel
  OptPanel -->|"Apply Safe Fix"| CodeAction
```

### 2.3 Class Diagram

```mermaid
classDiagram
  class ResourceExplorerProvider {
    +refresh() void
    +getTreeItem(element) TreeItem
    +getChildren(element) TreeItem[]
  }

  class SnapSizeTreeItem {
    +string label
    +string description
    +TreeItem[] children
  }

  class SnapSizeCodeActionProvider {
    +provideCodeActions(document, range, context) CodeAction[]
  }

  class StateStore {
    +Map packagesByFile
    +Map unusedImportsByFile
    +Map memoryWarningsByFile
    +ProjectAnalysis projectAnalysis
    +Recommendation[] recommendations
    +getSummary() Summary
  }

  class Recommendation {
    +string id
    +string category
    +string title
    +string problem
    +string whyItMatters
    +string solution
    +boolean quickFixAvailable
  }

  ResourceExplorerProvider --> SnapSizeTreeItem : builds
  ResourceExplorerProvider --> StateStore : reads
  SnapSizeCodeActionProvider --> Recommendation : applies fix
  StateStore "1" *-- "many" Recommendation : contains
```

### 2.4 Directory and Module Structure

```text
SnapSIze/
├── package.json                          # Monorepo workspace root & lint/test scripts
├── .gitignore                            # Git exclusion rules
├── README.md                             # AST STD-100 technical documentation
└── packages/
    ├── import-cost/                      # Core Analysis Engine
    │   ├── src/
    │   │   ├── index.js                  # Public API exports
    │   │   ├── parser.js                 # Language dispatcher & SFC <script> extractor
    │   │   ├── babel-parser.js           # Babel AST parser & import extractor
    │   │   ├── unused-imports.js         # Unused import & require detector
    │   │   ├── memory-analyzer.js        # Static memory inefficiency analyzer
    │   │   ├── dependency-analyzer.js    # package.json & package-lock.json analyzer
    │   │   ├── recommendations.js        # Optimization rules & before/after calculator
    │   │   ├── package-info.js           # Size calculation & caching coordinator
    │   │   ├── webpack.js                # In-memory Webpack bundler
    │   │   └── webpack-config.js         # Bundler & minifier configuration
    │   └── test/                         # Mocha + Chai unit test suites
    └── vscode-import-cost/               # VS Code Extension
        ├── package.json                  # Extension manifest, views, commands, settings
        ├── webpack.electron.js           # Node/Electron extension bundle config
        ├── webpack.browser.js            # WebWorker/Browser extension bundle config
        └── src/
            ├── extension.js              # Activation, event hooks, command registration
            ├── state.js                  # Centralized reactive state & summary aggregator
            ├── project-scanner.js        # Workspace-wide file & lockfile scanner
            ├── decorator.js              # Inline bundle-size editor decorations
            ├── diagnostics.js            # VS Code DiagnosticCollection manager
            ├── code-actions.js           # Quick Fix CodeActionProvider & edit builder
            ├── resource-explorer.js      # Sidebar TreeView provider
            ├── dashboard-panel.js        # Resource Dashboard Webview & SVG graph
            └── optimization-panel.js     # Optimization Panel Webview & fix executor
```

---

## 3. Core Analysis Pipeline & Data Flow

### 3.1 Data Flow Diagram (DFD Level 1)

```mermaid
flowchart LR
  Dev["Developer"] -->|"Source edits"| P1["1.0 Parse Source and AST"]
  FS["Workspace Files"] -->|"JS, TS, Vue, Svelte"| P1
  FS -->|"package.json and lockfile"| P3["3.0 Analyze Dependencies and Lockfile"]

  P1 -->|"Import descriptors"| P2["2.0 Measure Bundle Size"]
  P1 -->|"Unused imports and memory warnings"| D1[("D1: Reactive State")]
  P2 -->|"Cached sizes"| D2[("D2: Size Cache")]
  P2 -->|"Measured KB and gzip"| D1
  P3 -->|"Unused deps, duplicates, tree"| D1

  D1 -->|"Analyzed data"| P4["4.0 Generate Optimizations"]
  D3[("D3: Rules Catalog")] -->|"Alternative packages"| P4
  P4 -->|"Recommendations and comparisons"| D1

  D1 -->|"Summary and diagnostics"| P5["5.0 Render VS Code UI"]
  P5 -->|"Decorations, Explorer, Webviews"| Dev
  Dev -->|"Apply Safe Fix"| P4
```

### 3.2 Analysis Sequence Diagram

```mermaid
sequenceDiagram
  participant Developer
  participant Editor as VS Code Editor
  participant Ext as Extension Host
  participant AST as AST Analyzers
  participant Bundler as Webpack Bundler
  participant UI as State and UI

  Developer->>Editor: Opens or edits JS or TS file
  Editor->>Ext: Document change event
  Ext->>AST: Run unused import analysis
  AST-->>Ext: Unused import list
  Ext->>AST: Run memory heuristic analysis
  AST-->>Ext: Memory warning list
  Ext->>UI: Update diagnostics and state
  Ext->>Bundler: Calculate package bundle sizes
  Bundler-->>Ext: Start event
  Ext->>Editor: Render calculating decorations
  Bundler-->>Ext: Calculated package sizes
  Ext->>Editor: Render inline minified and gzip sizes
  Bundler-->>Ext: Done event
  Ext->>UI: Update file packages and recommendations
  UI-->>Editor: Refresh Explorer, Dashboard, and Diagnostics
```

### 3.3 AST & Static Analysis Engine

- **Import Extraction:** Parses ES `ImportDeclaration`, CommonJS `require(...)`, and dynamic `import(...)` expressions into normalized package descriptors.
- **Unused Import Detection:** Traverses `@babel/traverse` scope bindings and augments them with TypeScript type-reference (`TSTypeReference`, `TSTypeQuery`, `TSExpressionWithTypeArguments`) and JSX (`JSXOpeningElement`) tracking so type-only imports and classic `React` JSX references are not falsely flagged.

### 3.4 Dependency & Lockfile Analyzer

- **`package.json` Analysis:** Normalizes all project-wide import specifiers (e.g., `lodash/debounce` → `lodash`, `@scope/pkg/sub` → `@scope/pkg`) and compares them against `dependencies` to flag unused declared packages.
- **`package-lock.json` Analysis:** Supports `lockfileVersion` 1 (`dependencies` tree) and `lockfileVersion` 2/3 (`packages` map). Identifies packages installed with multiple distinct versions and builds a directed graph (`nodes`, `edges`) for the interactive dependency visualization.

### 3.5 Memory Inefficiency Heuristic Engine

Detects four static anti-patterns with line/column precision:

| Rule ID | Pattern Detected | Why It Matters |
|---|---|---|
| `array-in-loop` | `[...]` or `new Array()` inside `for`/`while`/`forEach` | Repeated heap allocations increase GC pressure in hot loops. |
| `object-in-loop` | `{...}`, `new Object()`, `new Map()`, `new Set()` inside loops | Allocates temporary objects on every iteration. |
| `spread-in-reduce` | `[...acc, item]` or `{...acc, ...}` inside `.reduce()` | Causes `O(n²)` copying of the accumulator on every step. |
| `repeated-array-copy` / `unnecessary-spread` | `[...arr]`, `.slice()`, `.concat()` inside loops or redundant literal spreads | Allocates unnecessary intermediate arrays/objects. |

---

## 4. User Interfaces

### 4.1 Interface 1: Inline Code Analysis & Quick Fixes

- **Inline Decorations:** Displays minified and gzipped package sizes at the end of import lines, color-coded by configurable size thresholds (small / medium / large).
- **Diagnostics:** Highlights unused imports (with `DiagnosticTag.Unnecessary`), memory warnings, and optimizable heavy packages directly in the editor and Problems panel.
- **Safe Quick Fixes:** Provides lightbulb code actions to remove unused import specifiers/lines or convert named `lodash` imports into cherry-picked `lodash/<fn>` imports.

### 4.2 Interface 2: Resource Explorer Sidebar

A dedicated Activity Bar container (**SnapSize → Resource Explorer**) organized into expandable sections:
- **Project Summary** (total analyzed size, package count, estimated savings, quick-launch links)
- **Analyzed Packages** (sorted by size, clickable to jump to import line)
- **Unused Imports** (clickable to jump to exact line/column)
- **Unused Dependencies** (`package.json`)
- **Duplicate Dependencies** (`package-lock.json`, expandable by version and install path)
- **Memory Warnings** (clickable to jump to source location)
- **Optimization Opportunities** (clickable to open the Optimization Panel)

### 4.3 Interface 3: Resource Dashboard Webview

Opened via `SnapSize: Open Resource Dashboard`:
- **KPI Cards:** Total Analyzed Size, Largest Package, Unused Imports, Duplicate Dependencies, Memory Warnings, Estimated Savings.
- **Package Size Distribution:** Horizontal bar chart comparing measured minified and gzipped sizes.
- **Interactive Dependency Tree:** Layered SVG dependency graph showing root, direct, and transitive dependencies with click-to-inspect node details.
- **Optimization Opportunities Table:** Direct links to inspect or apply fixes.

### 4.4 Interface 4: Optimization Panel Webview

Opened via `SnapSize: Open Optimization Panel` or from any diagnostic/explorer item:
- **Problem Description & Why It Matters**
- **Suggested Solution & Before/After Code Examples**
- **Before-and-After Bundle Size Comparison** (visual bar comparison and percentage reduction)
- **Apply Safe Fix** button for automated `WorkspaceEdit` refactoring

### 4.5 UI State Synchronization Diagram

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Scanning : Extension Activated or Rescan Triggered
  Idle --> Analyzing : Active Editor Changed
  Scanning --> Synced : Manifest and Lockfile Parsed
  Analyzing --> Synced : AST and Bundler Complete
  Synced --> Analyzing : Source Document Edited
  Synced --> Scanning : Manifest or Lockfile Edited
  Synced --> Synced : Quick Fix Applied
```

---

## 5. Requirements Traceability Matrix

### 5.1 Functional Requirements

| ID | Requirement | Implementing Module(s) |
|---|---|---|
| FR-01 | Analyze JavaScript and TypeScript imports | `parser.js`, `babel-parser.js` |
| FR-02 | Display package sizes inline | `decorator.js`, `package-info.js` |
| FR-03 | Detect unused imports | `unused-imports.js`, `diagnostics.js` |
| FR-04 | Detect unused project dependencies | `dependency-analyzer.js`, `project-scanner.js` |
| FR-05 | Identify duplicate package versions | `dependency-analyzer.js`, `resource-explorer.js` |
| FR-06 | Generate a project resource dashboard | `dashboard-panel.js`, `state.js` |
| FR-07 | Visualize dependency relationships | `dependency-analyzer.js`, `dashboard-panel.js` |
| FR-08 | Detect potentially inefficient memory patterns | `memory-analyzer.js`, `diagnostics.js` |
| FR-09 | Recommend alternative packages and optimizations | `recommendations.js`, `optimization-panel.js` |
| FR-10 | Compare estimated results before and after optimization | `recommendations.js`, `optimization-panel.js` |

### 5.2 Non-Functional Requirements

- **Responsiveness:** Fast AST checks (unused imports & memory heuristics) execute synchronously in milliseconds; bundle-size computation runs asynchronously with debouncing and configurable timeouts.
- **Clarity for Beginners:** Every recommendation explains *why* an optimization matters alongside concrete before/after code snippets.
- **Measurement Transparency:** Measured Webpack bundle sizes are explicitly distinguished from estimated alternative sizes and static memory heuristics.

---

## 6. Optimization Rules & Estimation Model

### 6.1 Curated Package Alternatives

| Heavy Package | Recommended Alternative | Safe Auto-Fix |
|---|---|---|
| `moment` | `dayjs` or `date-fns` | Manual migration |
| `lodash` | `lodash/<fn>` or `lodash-es` | Yes (named imports) |
| `axios` | Native `fetch()` or `ky` | Manual migration |
| `jquery` | Native DOM APIs | Manual migration |
| `underscore` | Native ES6+ / `lodash-es` | Manual migration |
| `uuid` | `crypto.randomUUID()` | Manual migration |
| `classnames` | `clsx` | Manual migration |
| `chalk` | `picocolors` | Manual migration |
| `node-fetch` | Built-in `fetch()` (Node 18+) | Manual migration |

### 6.2 Measured vs. Estimated Data Policy

- **Measured:** Package sizes reported inline, in the Resource Explorer, and in the "Before" column of the Optimization Panel when bundled by Webpack.
- **Estimated / Heuristic:** Alternative package sizes, potential byte savings, and all memory inefficiency warnings.

---

## 7. Installation, Build, and Verification

### 7.1 Prerequisites

- **Node.js:** `v16+` (verified on `v24.13.0`)
- **npm:** `v8+`
- **Visual Studio Code:** `^1.64.0`

### 7.2 Setup and Build

```bash
# 1. Install all workspace dependencies
npm install

# 2. Build the VS Code extension bundles (Electron & Browser)
npm run pretest --workspace=snapsize

# 3. Package installable .vsix extension (optional)
npm run build --workspace=snapsize
```

### 7.3 Running Tests

```bash
# Run the full Core Analysis & SnapSize unit test suite (Mocha + Chai)
npm test --workspace=import-cost
```

To launch and debug the extension interactively in Visual Studio Code, open the repository in VS Code and press `F5` (Extension Development Host).

---

## 8. User Guide: How to Use SnapSize

### 8.1 Installing and Launching

1. **Install from `.vsix`:**
   ```bash
   code --install-extension packages/vscode-import-cost/snapsize-1.0.0.vsix --force
   ```
   Or in VS Code: open **Extensions (`Ctrl+Shift+X`)** → click **`...`** → **Install from VSIX...** → select `snapsize-1.0.0.vsix`.
2. **Or Run in Development Mode:** Open `packages/vscode-import-cost` in VS Code and press **`F5`** (select **Run Extension in Electron**).
3. Open any JavaScript or TypeScript project that has a `package.json` and `node_modules` installed.

### 8.2 Inline Analysis and Quick Fixes

1. Open any `.js`, `.jsx`, `.ts`, `.tsx`, `.vue`, or `.svelte` file.
2. **Inline Sizes:** SnapSize automatically displays `⚡ <minified> (gzip: <gzip>)` at the end of each `import` / `require` line, color-coded by size threshold:
   - **Green** (`< 50 KB`), **Amber** (`50–100 KB`), **Coral Red** (`> 100 KB`).
3. **Diagnostics & Quick Fixes:**
   - **Unused Imports** are underlined/dimmed. Place your cursor on the import and press **`Ctrl+.`** (or click the lightbulb) → **SnapSize: Remove unused '...'**.
   - **Full `lodash` Named Imports** (e.g. `import { debounce } from 'lodash'`) offer **`Ctrl+.`** → **SnapSize: Convert to cherry-picked lodash/<fn> imports**.
   - **Memory Warnings** highlight loops or `.reduce()` spreads with static optimization advice.

### 8.3 Resource Explorer Sidebar

1. Click the **SnapSize** lightning-cube icon in the left **Activity Bar**.
2. Expand the sections to inspect your project:
   - **Project Summary:** Total analyzed size, package count, estimated savings, and quick-launch buttons.
   - **Analyzed Packages:** All measured imports sorted by size (click any item to jump to its `import` line).
   - **Unused Imports / Memory Warnings:** Click any item to jump directly to the file and line.
   - **Unused Dependencies:** Packages listed in `package.json` that are never imported in source files.
   - **Duplicate Dependencies:** Packages with multiple resolved versions in `package-lock.json` (expand to see each version and install path).
   - **Optimization Opportunities:** Click any item to open it in the Optimization Panel.
3. Use the toolbar icons at the top of the Resource Explorer to **Open Dashboard**, **Open Optimization Panel**, or **Rescan Project**.

### 8.4 Resource Dashboard and Dependency Graph

1. Press **`Ctrl+Shift+P`** and run **`SnapSize: Open Resource Dashboard`** (or click the graph icon in the Resource Explorer).
2. Review the **KPI Cards**, **Largest Imported Packages** bar chart, and **Duplicate Dependencies** list.
3. In the **Interactive Dependency Tree**, click any node (root, direct, or transitive) to inspect its exact version and outgoing dependencies.
4. Click **Inspect** on any row in the **Optimization Opportunities** table to jump to its details.

### 8.5 Optimization Panel and Safe Fixes

1. Press **`Ctrl+Shift+P`** and run **`SnapSize: Open Optimization Panel`** (or click **Inspect** from the Dashboard / Explorer / Quick Fix menu).
2. Each card displays:
   - **Problem Description** and **Why It Matters**
   - **Suggested Solution** with **Before / After** code examples
   - **Before vs. After Bundle Size Comparison** (measured before vs. estimated after)
3. Where a safe automated refactor is supported, click **Apply Safe Fix** to update your code immediately and rescan the project.

---

## 9. Commands and Configuration Reference

### Commands

| Command ID | Title | Description |
|---|---|---|
| `snapsize.openDashboard` | `SnapSize: Open Resource Dashboard` | Opens the project-wide Resource Dashboard Webview. |
| `snapsize.openOptimizationPanel` | `SnapSize: Open Optimization Panel` | Opens the Optimization Panel with before/after comparisons and Quick Fixes. |
| `snapsize.rescanProject` | `SnapSize: Rescan Project` | Re-scans `package.json`, `package-lock.json`, and workspace source files. |
| `snapsize.toggle` | `SnapSize: Toggle Inline Analysis` | Enables or disables inline package size decorations. |

### Configuration Settings

| Setting | Default | Description |
|---|---|---|
| `snapsize.bundleSizeDecoration` | `"both"` | Display `"both"`, `"minified"`, or `"compressed"` inline sizes. |
| `snapsize.bundleSizeColoring` | `"minified"` | Metric used to select small/medium/large threshold colors. |
| `snapsize.smallPackageSize` | `50` | Upper limit (KB) for small package highlighting. |
| `snapsize.mediumPackageSize` | `100` | Upper limit (KB) for medium package highlighting. |
| `snapsize.timeout` | `20000` | Maximum bundle calculation timeout (ms). |
| `snapsize.debug` | `false` | Enables verbose diagnostic logging in the Output channel. |
