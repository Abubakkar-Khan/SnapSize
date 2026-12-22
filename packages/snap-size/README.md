# SnapSize Core Analysis Engine

Core static analysis, AST parsing, dependency/lockfile inspection, and Webpack-backed bundle size calculation module for **SnapSize**.

## Capabilities

- `importCost(fileName, text, language, config)` — Calculates minified and gzipped bundle sizes for imported packages.
- `detectUnusedImports(fileName, source, language)` — Detects unused ES module and CommonJS imports.
- `detectMemoryInefficiencies(fileName, source, language)` — Flags static memory-allocation anti-patterns.
- `analyzePackageJson(packageJson, usedImports)` — Identifies unused dependencies declared in `package.json`.
- `analyzePackageLock(lockfile, packageJson)` — Detects duplicate package versions and builds dependency graphs.
- `getOptimizationRecommendations(...)` — Generates package alternative recommendations and before/after size comparisons.
