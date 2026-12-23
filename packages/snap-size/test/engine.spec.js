// SnapSize core — engine test suite.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { expect } = require('chai');
const {
  measureImports,
  getPackages,
  getOptimizationRecommendations,
  sumPotentialSavings,
  Lang,
} = require('../src/index.js');
const { scanImports } = require('../src/scanner.js');
const { basePackageName } = require('../src/package-locator.js');

const DEMO = path.join(__dirname, 'fixtures', 'demo');
const fixture = name => path.join(DEMO, name);

function once(emitter, event) {
  return new Promise(resolve => emitter.on(event, resolve));
}

function collect(emitter) {
  const log = {
    trace: [],
    measured: [],
    complete: null,
    failed: null,
    scanned: null,
  };
  emitter.on('trace', m => log.trace.push(m));
  emitter.on('scanned', s => (log.scanned = s));
  emitter.on('measured', m => log.measured.push(m));
  emitter.on('complete', c => (log.complete = c));
  emitter.on('failed', f => (log.failed = f));
  return log;
}

describe('SnapSize engine', () => {
  it('measures a real installed package end to end', async () => {
    const emitter = measureImports(
      fixture('basic.js'),
      `import { expect } from 'chai';`,
      Lang.JAVASCRIPT,
    );
    const log = collect(emitter);
    await once(emitter, 'complete');
    expect(log.failed).to.equal(null);
    expect(log.complete).to.have.lengthOf(1);
    const result = log.complete[0];
    expect(result.name).to.equal('chai');
    expect(result.version).to.match(/^chai@\d/);
    expect(result.size).to.be.above(1000);
    expect(result.gzip).to.be.above(0);
    expect(result.gzip).to.be.at.most(result.size);
    expect(result.error).to.equal(undefined);
  });

  it('maps records back to their source lines', async () => {
    const source = [
      '// first line is a comment',
      'import { expect } from "chai";',
      'const later = 1;',
    ].join('\n');
    const emitter = measureImports(
      fixture('basic.js'),
      source,
      Lang.JAVASCRIPT,
    );
    const log = collect(emitter);
    await once(emitter, 'complete');
    expect(log.complete[0].line).to.equal(2);
  });

  it('filters relative imports and reports missing packages as errors', async () => {
    const source = [
      `import { expect } from 'chai';`,
      `import helper from './helper';`,
      `import ghost from 'definitely-not-installed-xyz';`,
    ].join('\n');
    const emitter = measureImports(
      fixture('basic.js'),
      source,
      Lang.JAVASCRIPT,
    );
    const log = collect(emitter);
    await once(emitter, 'complete');
    expect(log.complete.map(r => r.name)).to.deep.equal([
      'chai',
      'definitely-not-installed-xyz',
    ]);
    expect(log.complete[0].error).to.equal(undefined);
    expect(log.complete[1].size).to.equal(0);
    expect(log.complete[1].error).to.be.an('error');
    expect(String(log.complete[1].error.message)).to.contain('not installed');
    expect(
      log.trace.some(t =>
        t.includes('Not installed: definitely-not-installed-xyz'),
      ),
    ).to.equal(true);
  });

  it('handles require(), template-literal requires, and dynamic import()', () => {
    const source = [
      "const a = require('memfs');",
      'const b = require(`memfs`);',
      "import('memfs').then(m => m);",
    ].join('\n');
    const records = scanImports(fixture('basic.js'), source, Lang.JAVASCRIPT);
    expect(records.map(r => r.name)).to.deep.equal(['memfs', 'memfs', 'memfs']);
  });

  it('respects import shapes when building probes', () => {
    const named = scanImports(
      fixture('basic.js'),
      `import { expect, use } from 'chai';`,
      Lang.JAVASCRIPT,
    );
    const full = scanImports(
      fixture('basic.js'),
      `import * as everything from 'chai';`,
      Lang.JAVASCRIPT,
    );
    expect(named[0].probe).to.contain(
      '{ expect as __snapNamed0, use as __snapNamed1 }',
    );
    expect(full[0].probe).to.contain('* as __snapNamespace');
  });

  it('maps Vue script-block imports onto the real file lines', async () => {
    const vue = [
      '<template>',
      '  <div/>',
      '</template>',
      '<script>',
      "import { expect } from 'chai';",
      'export default {};',
      '</script>',
    ].join('\n');
    const emitter = measureImports(fixture('component.vue'), vue, Lang.VUE);
    const log = collect(emitter);
    await once(emitter, 'complete');
    expect(log.complete[0].name).to.equal('chai');
    expect(log.complete[0].line).to.equal(5);
  });

  it('parses TypeScript imports', () => {
    const records = scanImports(
      fixture('basic.ts'),
      `import type { Stats } from 'fs';\nimport { expect } from 'chai';`,
      Lang.TYPESCRIPT,
    );
    expect(records).to.have.lengthOf(1); // type-only import is dropped
    expect(records[0].name).to.equal('chai');
  });

  it('aborts slow bundles through the watchdog and reports the error', async () => {
    const emitter = measureImports(
      fixture('basic.js'),
      `import { expect } from 'chai';`,
      Lang.JAVASCRIPT,
      { timeoutMs: 1 },
    );
    const log = collect(emitter);
    await once(emitter, 'complete');
    expect(log.complete[0].size).to.equal(0);
    expect(log.complete[0].error).to.be.an('error');
  });

  it('memoizes measurements per package version', async () => {
    const run = () =>
      new Promise(resolve => {
        const e = measureImports(
          fixture('basic.js'),
          `import { expect } from 'chai';`,
          Lang.JAVASCRIPT,
        );
        e.on('complete', resolve);
      });
    const [a, b] = [await run(), await run()];
    expect(a[0].size).to.equal(b[0].size);
    expect(a[0].gzip).to.equal(b[0].gzip);
  });

  it('computes stable base names for scoped and nested specifiers', () => {
    expect(basePackageName('@babel/core')).to.equal('@babel/core');
    expect(basePackageName('@babel/core/lib/x')).to.equal('@babel/core');
    expect(basePackageName('memfs/lib/volume')).to.equal('memfs');
  });

  it('measures packages from a project whose package.json has a UTF-8 BOM', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapsize-bom-'));
    try {
      const appRoot = path.join(tmp, 'app');
      const pkgDir = path.join(appRoot, 'node_modules', 'tiny-esm');
      fs.mkdirSync(path.join(appRoot, 'src'), { recursive: true });
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(
        path.join(appRoot, 'package.json'),
        '\uFEFF' + JSON.stringify({ name: 'bom-app', version: '1.0.0' }),
        'utf8',
      );
      fs.writeFileSync(
        path.join(pkgDir, 'package.json'),
        JSON.stringify({
          name: 'tiny-esm',
          version: '1.2.3',
          type: 'module',
          exports: { '.': { import: './index.mjs' } },
        }),
        'utf8',
      );
      fs.writeFileSync(
        path.join(pkgDir, 'index.mjs'),
        "import { value } from './helper';\nexport default value;\n",
        'utf8',
      );
      fs.writeFileSync(
        path.join(pkgDir, 'helper.js'),
        'export const value = 42;\n',
        'utf8',
      );

      const emitter = measureImports(
        path.join(appRoot, 'src', 'app.js'),
        "import value from 'tiny-esm';\nconsole.log(value);\n",
        Lang.JAVASCRIPT,
        { timeoutMs: 20000 },
      );
      const log = collect(emitter);
      await once(emitter, 'complete');
      expect(log.complete[0].name).to.equal('tiny-esm');
      expect(log.complete[0].version).to.equal('tiny-esm@1.2.3');
      expect(log.complete[0].error).to.equal(undefined);
      expect(log.complete[0].size).to.be.above(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('strips a UTF-8 BOM before analyzing Python imports', function () {
    const { execFileSync } = require('child_process');
    try {
      execFileSync('python', ['--version'], { stdio: 'ignore' });
    } catch {
      this.skip();
    }
    const records = getPackages(
      fixture('script.py'),
      '\uFEFFimport os\nimport requests\n',
      Lang.PYTHON,
    );
    expect(records.map(r => r.name)).to.include.members(['os', 'requests']);
  });

  it('routes Python sources to the Python analyzer via getPackages', function () {
    const { execFileSync } = require('child_process');
    try {
      execFileSync('python', ['--version'], { stdio: 'ignore' });
    } catch {
      this.skip();
    }
    const records = getPackages(
      fixture('script.py'),
      'import os\nimport requests\n',
      Lang.PYTHON,
    );
    expect(records.length).to.be.at.least(2);
    expect(records[0]).to.include.all.keys('fileName', 'name', 'line');
  });

  it('counts potential savings once per package and caps at measured size', () => {
    const analyzedPackages = [
      { name: 'moment', fileName: 'a.js', line: 1, size: 300000, gzip: 80000 },
      { name: 'moment', fileName: 'b.js', line: 1, size: 300000, gzip: 80000 },
      { name: 'lodash', fileName: 'a.js', line: 2, size: 70000, gzip: 25000 },
      { name: 'lodash', fileName: 'b.js', line: 2, size: 65200, gzip: 24000 },
    ];
    const recs = getOptimizationRecommendations({ analyzedPackages });
    const totalSize = 300000 + 70000;
    const savings = sumPotentialSavings(recs, totalSize);
    const maxMoment = Math.max(
      ...recs
        .filter(r => r.rootPackageName === 'moment')
        .map(r => r.comparison.savingsBytes),
    );
    const maxLodash = Math.max(
      ...recs
        .filter(r => r.rootPackageName === 'lodash')
        .map(r => r.comparison.savingsBytes),
    );
    expect(savings).to.equal(maxMoment + maxLodash);
    expect(savings).to.be.at.most(totalSize);
    // Even if package sizes shrink later, savings can never exceed the total.
    expect(sumPotentialSavings(recs, 100000)).to.equal(100000);

    // Unmeasured packages (static fallback estimates) must not inflate the KPI.
    const unmeasured = getOptimizationRecommendations({
      analyzedPackages: [
        { name: 'pandas', fileName: 'a.py', line: 1, size: 0, gzip: 0 },
      ],
    });
    expect(sumPotentialSavings(unmeasured, 1000)).to.equal(0);

    // Same package recommended by two categories counts once (the larger).
    const duplicateCategory = getOptimizationRecommendations({
      analyzedPackages: [
        {
          name: 'moment',
          fileName: 'a.js',
          line: 1,
          size: 300000,
          gzip: 80000,
        },
      ],
      unusedImports: [
        {
          fileName: 'a.js',
          line: 1,
          importLine: 1,
          packageName: 'moment',
          localName: 'moment',
          message: 'Unused import',
          totalSpecifiers: 1,
        },
      ],
    });
    expect(sumPotentialSavings(duplicateCategory, 300000)).to.equal(300000);
  });
});
