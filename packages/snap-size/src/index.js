// SnapSize core — public API.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.
//
// measureImports(fileName, text, language, options) walks a source file and
// reports the real cost of every package it imports. Progress arrives as
// events on the returned emitter:
//
//   'trace'     — human-readable progress notes
//   'scanned'   — records found in this file (before sizes are known)
//   'measured'  — one finished measurement { fileName, name, line, version,
//                 size (minified bytes), gzip (gzipped bytes), error? }
//   'complete'  — all measurements for the file
//   'failed'    — fatal pipeline error (bad source, unreadable project…)
//
// Results are memoized per package version, and identical concurrent
// requests share one in-flight job.

const { EventEmitter } = require('events');
const crypto = require('crypto');
const { Lang } = require('./langs.js');
const { scanImports } = require('./scanner.js');
const { readPackageMeta, versionLabel } = require('./package-locator.js');
const { memoize, clearCache } = require('./measure-cache.js');
const { measurePackage } = require('./bundler.js');
const { analyzePythonSource } = require('./python-ast-bridge.js');
const { measurePythonPackage } = require('./python-package-metrics.js');

const DEFAULT_CONCURRENCY = 4;

function measurementKey(version, record, timeoutMs) {
  const probe = record && typeof record.probe === 'string' ? record.probe : '';
  // Different import shapes/subpaths can have different real costs.
  const hash = crypto
    .createHash('sha1')
    .update(probe)
    .digest('hex')
    .slice(0, 12);
  const timeoutKey = timeoutMs === Infinity ? 'inf' : String(timeoutMs);
  return `${version}::${record.name}::${hash}::t${timeoutKey}`;
}

// Runs `worker` over `items` with at most `limit` jobs in flight.
async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const lanes = Array.from(
    { length: Math.max(1, Math.min(limit, items.length)) },
    async () => {
      while (cursor < items.length) {
        const index = cursor++;
        results[index] = await worker(items[index], index);
      }
    },
  );
  await Promise.all(lanes);
  return results;
}

function measureImports(
  fileName,
  text,
  language,
  { timeoutMs = Infinity, concurrency = DEFAULT_CONCURRENCY } = {},
) {
  const emitter = new EventEmitter();
  const trace = message => emitter.emit('trace', message);

  queueMicrotask(async () => {
    try {
      trace(`Scanning ${fileName} for package imports...`);

      if (language === Lang.PYTHON) {
        const rawImports = (
          analyzePythonSource(fileName, text).imports || []
        ).filter(pkg => pkg && pkg.name && !pkg.name.startsWith('.'));
        // Keep first occurrence per module name for stable display.
        const seen = new Set();
        const records = rawImports
          .filter(pkg => {
            if (seen.has(pkg.name)) return false;
            seen.add(pkg.name);
            return true;
          })
          .map(pkg => ({
            file: pkg.fileName || fileName,
            name: pkg.name,
            line: pkg.line || 1,
            probe: `import ${pkg.name}`,
          }));

        trace(`Found ${records.length} Python import(s)`);

        const resolved = records.map(record => ({
          record,
          meta: null,
          version: `python:${record.name}`,
        }));
        emitter.emit(
          'scanned',
          resolved.map(item => toPublic(item, {})),
        );

        const measured = await runPool(
          resolved,
          Math.max(1, concurrency),
          async item => {
            const outcome = await memoize(item.version, async () => {
              const measuredPkg = await measurePythonPackage(
                item.record.name,
                timeoutMs,
                item.record.file,
              );
              if (!measuredPkg || !measuredPkg.found) {
                const err =
                  (measuredPkg && measuredPkg.error) ||
                  new Error(`Python package not found: ${item.record.name}`);
                return {
                  size: 0,
                  gzip: 0,
                  error: err instanceof Error ? err : new Error(String(err)),
                };
              }
              if (measuredPkg.stdlib || measuredPkg.builtin) {
                return {
                  size: 0,
                  gzip: 0,
                  error: new Error(
                    `Standard library module (${item.record.name}) - no install size`,
                  ),
                  pythonMeta: measuredPkg,
                };
              }
              return {
                size:
                  typeof measuredPkg.size === 'number' ? measuredPkg.size : 0,
                gzip:
                  typeof measuredPkg.gzip === 'number' ? measuredPkg.gzip : 0,
                pythonMeta: measuredPkg,
              };
            }).catch(error => ({ size: 0, gzip: 0, error }));

            // Attach version info from python measurement when available.
            if (outcome && outcome.pythonMeta) {
              const pm = outcome.pythonMeta;
              const dist = pm.distName || item.record.name;
              const ver = pm.version || 'unknown';
              item.version = `${dist}@${ver}`;
            }
            const result = toPublic(item, outcome);
            if (outcome && outcome.pythonMeta) {
              result.python = {
                distName: outcome.pythonMeta.distName,
                stdlib: !!outcome.pythonMeta.stdlib,
                builtin: !!outcome.pythonMeta.builtin,
              };
            }
            emitter.emit('measured', result);
            return result;
          },
        );
        emitter.emit('complete', measured);
        return;
      }

      const { isBarePackageSpecifier } = require('./package-locator.js');
      const records = scanImports(fileName, text, language).filter(record => {
        const name = record && record.name ? String(record.name) : '';
        return isBarePackageSpecifier(name);
      });
      trace(`Found ${records.length} package import(s)`);

      // Resolve every import to an installed package before measuring.
      // Uninstalled packages stay as explicit error results so the UI can
      // explain why a line has no size instead of silently disappearing.
      const resolved = await Promise.all(
        records.map(async record => {
          const meta = await readPackageMeta(record);
          if (meta) {
            return {
              record,
              meta,
              version: versionLabel(record, meta.manifest),
            };
          }
          trace(`Not installed: ${record.name}`);
          return {
            record,
            meta: null,
            version: `unresolved:${record.name}`,
            unresolved: true,
          };
        }),
      );
      emitter.emit(
        'scanned',
        resolved.map(item => toPublic(item, {})),
      );

      const measured = await runPool(resolved, concurrency, async item => {
        if (item.unresolved) {
          const result = toPublic(item, {
            size: 0,
            gzip: 0,
            error: new Error(
              `Package not installed: ${item.record.name} (run npm/pip install in the project root)`,
            ),
          });
          emitter.emit('measured', result);
          return result;
        }
        const key = measurementKey(item.version, item.record, timeoutMs);
        const outcome = await memoize(key, () =>
          measurePackage(item.record, item.meta, { timeoutMs }),
        ).catch(error => ({ size: 0, gzip: 0, error }));
        const result = toPublic(item, outcome);
        emitter.emit('measured', result);
        return result;
      });
      emitter.emit('complete', measured);
    } catch (error) {
      emitter.emit('failed', error);
    }
  });

  return emitter;
}

function toPublic({ record, meta, version }, { size, gzip, error } = {}) {
  const result = {
    fileName: record.file,
    name: record.name,
    line: record.line,
    string: record.probe,
    version,
  };
  if (meta && meta.manifest) {
    result.packageMeta = { name: meta.manifest.name, main: meta.manifest.main };
  }
  if (size !== undefined) {
    result.size = size;
    result.gzip = gzip;
  }
  if (error) {
    result.error = error;
  }
  return result;
}

// Kept for API stability with older call sites; the engine no longer runs
// worker processes, so shutdown only drops cached measurements.
function shutdown() {
  clearCache();
}

module.exports = {
  measureImports,
  shutdown,
  clearMeasureCache: clearCache,
  Lang,
  // Shared analysis facade (also consumed by the static analyzers).
  getPackages: require('./parser.js').getPackages,
  parseSource: require('./parser.js').parseSource,
  // SnapSize original analyzers and data sources.
  detectUnusedImports: require('./unused-imports.js').detectUnusedImports,
  detectMemoryInefficiencies: require('./memory-analyzer.js')
    .detectMemoryInefficiencies,
  normalizePackageName: require('./dependency-analyzer.js')
    .normalizePackageName,
  analyzePackageJson: require('./dependency-analyzer.js').analyzePackageJson,
  analyzePackageLock: require('./dependency-analyzer.js').analyzePackageLock,
  analyzePythonSource: require('./python-ast-bridge.js').analyzePythonSource,
  normalizePythonName: require('./python-dependency-analyzer.js')
    .normalizePythonName,
  mapImportToPyPi: require('./python-dependency-analyzer.js').mapImportToPyPi,
  parseRequirementsTxt: require('./python-dependency-analyzer.js')
    .parseRequirementsTxt,
  parsePyprojectToml: require('./python-dependency-analyzer.js')
    .parsePyprojectToml,
  analyzePythonProject: require('./python-dependency-analyzer.js')
    .analyzePythonProject,
  PACKAGE_ALTERNATIVES: require('./recommendations.js').PACKAGE_ALTERNATIVES,
  getOptimizationRecommendations: require('./recommendations.js')
    .getOptimizationRecommendations,
  sumPotentialSavings: require('./recommendations.js').sumPotentialSavings,
};
