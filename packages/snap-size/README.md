# snap-size

> SnapSize measurement engine — scans imports and reports the real minified +
> gzip cost of every package a file uses.
>
> Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
> All rights reserved. Proprietary software — see [LICENSE](LICENSE).

## API

```js
const { measureImports, Lang } = require('snap-size');

const job = measureImports(
  'src/app.js',
  `import { expect } from 'chai';`,
  Lang.JAVASCRIPT,
  { timeoutMs: 20000, concurrency: 4 },
);

job.on('trace', note => console.log(note));
job.on('scanned', records => console.log(`${records.length} imports found`));
job.on('measured', r => console.log(`${r.name}@${r.version}: ${r.size}B min, ${r.gzip}B gzip`));
job.on('complete', all => console.log('done'));
job.on('failed', err => console.error(err));
```

Each measured record: `{ fileName, name, line, string, version, size, gzip, error? }` —
`size` is the minified bundle size in bytes, `gzip` the gzipped size, and
`error` is set when a package could not be bundled (missing, broken, or
timed out).

## How it works

1. **Scanner** — parses the source with Babel (JS/TS/Vue/Svelte script blocks)
   and emits one record per `import`, `require()`, and dynamic `import()`,
   including a runnable *probe* snippet that preserves the original import
   shape so tree-shaking is measured honestly.
2. **Locator** — walks up from the importing file the same way Node resolves
   modules, finds the installed package, and reads its manifest
   (peer dependencies become externals; monorepo workspaces work).
3. **Bundler** — compiles the probe with webpack in production mode inside an
   in-memory filesystem, minified with Terser, and measures the emitted
   bundle plus its gzip size. A watchdog race aborts pathological packages.
4. **Measure cache** — memoizes results per package version and dedupes
   identical in-flight requests.

## Static analyzers (also exported)

- `detectUnusedImports(fileName, text, lang)`
- `detectMemoryInefficiencies(fileName, text, lang)`
- `analyzePackageJson(manifest, usedImports)` / `analyzePackageLock(lockfile, manifest)`
- `analyzePythonSource(fileName, text)` / `analyzePythonProject({...})`

## Tests

```bash
npm test --workspace=snap-size
```
