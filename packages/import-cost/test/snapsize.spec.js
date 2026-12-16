const { expect } = require('chai');
const {
  Lang,
  detectUnusedImports,
  detectMemoryInefficiencies,
  normalizePackageName,
  analyzePackageJson,
  analyzePackageLock,
  getOptimizationRecommendations,
} = require('../src/index.js');

describe('SnapSize Core Analyzers', () => {
  describe('detectUnusedImports', () => {
    it('detects unused default and named ES imports', () => {
      const code = `
        import React from 'react';
        import { map, filter } from 'lodash';
        import './styles.css';
        console.log(map([1, 2], x => x));
      `;
      const unused = detectUnusedImports('app.js', code, Lang.JAVASCRIPT);
      expect(unused.map(u => u.localName)).to.deep.equal(['React', 'filter']);
    });

    it('does not flag React when JSX is used or TS types when referenced', () => {
      const code = `
        import React from 'react';
        import type { FC } from 'react';
        import { unusedHelper } from './helpers';
        export const App: FC = () => <div />;
      `;
      const unused = detectUnusedImports('App.tsx', code, Lang.TYPESCRIPT);
      expect(unused.map(u => u.localName)).to.deep.equal(['unusedHelper']);
    });

    it('detects unused CommonJS require bindings', () => {
      const code = `
        const fs = require('fs');
        const { join, resolve } = require('path');
        console.log(join('a', 'b'));
      `;
      const unused = detectUnusedImports('script.js', code, Lang.JAVASCRIPT);
      expect(unused.map(u => u.localName)).to.deep.equal(['fs', 'resolve']);
    });
  });

  describe('detectMemoryInefficiencies', () => {
    it('detects array and object allocations inside loops', () => {
      const code = `
        for (let i = 0; i < 10; i++) {
          const arr = [1, 2, 3];
          const obj = { a: i };
          console.log(arr, obj);
        }
      `;
      const warnings = detectMemoryInefficiencies(
        'loop.js',
        code,
        Lang.JAVASCRIPT,
      );
      const ruleIds = warnings.map(w => w.ruleId);
      expect(ruleIds).to.include('array-in-loop');
      expect(ruleIds).to.include('object-in-loop');
      expect(warnings[0].isApproximate).to.equal(true);
    });

    it('detects spread on accumulator inside .reduce()', () => {
      const code = `
        const flat = items.reduce((acc, item) => [...acc, item], []);
      `;
      const warnings = detectMemoryInefficiencies(
        'reduce.js',
        code,
        Lang.JAVASCRIPT,
      );
      expect(warnings).to.have.lengthOf(1);
      expect(warnings[0].ruleId).to.equal('spread-in-reduce');
    });

    it('detects repeated array copies inside loops', () => {
      const code = `
        items.forEach(item => {
          const copy = [...baseList];
          console.log(copy, item);
        });
      `;
      const warnings = detectMemoryInefficiencies(
        'copy.js',
        code,
        Lang.JAVASCRIPT,
      );
      expect(warnings.some(w => w.ruleId === 'repeated-array-copy')).to.equal(
        true,
      );
    });
  });

  describe('dependency-analyzer', () => {
    it('normalizes scoped and subpath package names', () => {
      expect(normalizePackageName('lodash/debounce')).to.equal('lodash');
      expect(normalizePackageName('@mui/material/Button')).to.equal(
        '@mui/material',
      );
      expect(normalizePackageName('./local')).to.equal(null);
    });

    it('detects unused dependencies in package.json', () => {
      const pkg = {
        name: 'demo-app',
        dependencies: {
          react: '^18.0.0',
          moment: '^2.29.0',
          lodash: '^4.17.21',
        },
        devDependencies: {
          mocha: '^9.0.0',
        },
      };
      const result = analyzePackageJson(pkg, ['react', 'lodash/debounce']);
      expect(result.unusedDependencies.map(d => d.name)).to.deep.equal([
        'moment',
      ]);
    });

    it('detects duplicate package versions and builds dependency tree from lockfile v2/v3', () => {
      const lockfile = {
        name: 'demo-app',
        lockfileVersion: 3,
        packages: {
          '': {
            name: 'demo-app',
            dependencies: { a: '^1.0.0', b: '^1.0.0' },
          },
          'node_modules/a': { version: '1.0.0', dependencies: { lodash: '4.17.20' } },
          'node_modules/b': { version: '1.0.0', dependencies: { lodash: '4.17.21' } },
          'node_modules/a/node_modules/lodash': { version: '4.17.20' },
          'node_modules/lodash': { version: '4.17.21' },
        },
      };
      const result = analyzePackageLock(lockfile, {
        name: 'demo-app',
        dependencies: { a: '^1.0.0', b: '^1.0.0' },
      });
      expect(result.duplicates).to.have.lengthOf(1);
      expect(result.duplicates[0].name).to.equal('lodash');
      expect(result.duplicates[0].versionCount).to.equal(2);
      expect(result.dependencyTree.nodes.length).to.be.greaterThan(3);
      expect(result.dependencyTree.edges.length).to.be.greaterThan(2);
    });
  });

  describe('getOptimizationRecommendations', () => {
    it('generates alternative package recommendations with before/after comparison', () => {
      const recs = getOptimizationRecommendations({
        analyzedPackages: [
          {
            fileName: 'index.js',
            name: 'moment',
            line: 1,
            size: 290000,
            gzip: 72000,
          },
          {
            fileName: 'index.js',
            name: 'lodash',
            line: 2,
            size: 72000,
            gzip: 25000,
          },
        ],
      });
      expect(recs).to.have.lengthOf(2);
      expect(recs[0].alternative).to.include('Day.js');
      expect(recs[0].comparison.isBeforeMeasured).to.equal(true);
      expect(recs[0].comparison.savingsPercent).to.be.greaterThan(90);
      expect(recs[1].quickFixAvailable).to.equal(true);
    });

    it('covers expanded catalog of heavy and legacy packages', () => {
      const recs = getOptimizationRecommendations({
        analyzedPackages: [
          { fileName: 'a.js', name: 'moment-timezone', line: 1, size: 950000, gzip: 190000 },
          { fileName: 'a.js', name: 'crypto-js', line: 2, size: 65000, gzip: 20000 },
          { fileName: 'a.js', name: 'joi', line: 3, size: 145000, gzip: 42000 },
          { fileName: 'a.js', name: 'bluebird', line: 4, size: 80000, gzip: 24000 },
          { fileName: 'a.js', name: 'numeral', line: 5, size: 24000, gzip: 8000 },
          { fileName: 'a.js', name: 'ora', line: 6, size: 22000, gzip: 7500 },
        ],
      });
      expect(recs).to.have.lengthOf(6);
      expect(recs.map(r => r.alternative).join(' ')).to.include('Web Crypto');
      expect(recs.map(r => r.alternative).join(' ')).to.include('Intl.NumberFormat');
    });
  });
});
