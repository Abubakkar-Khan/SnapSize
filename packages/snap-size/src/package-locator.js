// SnapSize core — package locator.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.
//
// Resolves where an imported package actually lives on disk:
//
//   scan record  →  node_modules/<pkg>  →  package.json manifest
//
// The walk mirrors how Node itself resolves modules: start next to the
// importing file, look for a project root (any folder with a package.json),
// check its node_modules, then keep going above that root — which is what
// makes monorepo workspaces resolve correctly.

const path = require('path');
const io = require('./io.js');

const NODE_BUILTINS = new Set([
  'assert',
  'async_hooks',
  'buffer',
  'child_process',
  'cluster',
  'console',
  'constants',
  'crypto',
  'dgram',
  'diagnostics_channel',
  'dns',
  'domain',
  'events',
  'fs',
  'http',
  'http2',
  'https',
  'inspector',
  'module',
  'net',
  'os',
  'path',
  'perf_hooks',
  'process',
  'punycode',
  'querystring',
  'readline',
  'repl',
  'stream',
  'string_decoder',
  'sys',
  'timers',
  'tls',
  'trace_events',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'worker_threads',
  'zlib',
]);

function isBarePackageSpecifier(specifier) {
  if (!specifier || typeof specifier !== 'string') return false;
  if (
    specifier.startsWith('.') ||
    specifier.startsWith('/') ||
    specifier.startsWith('#')
  )
    return false;
  if (specifier.startsWith('~/') || specifier.startsWith('~')) return false;
  // Common tsconfig/vite path aliases like "@/components/foo" are local
  // imports, not a scoped package ("@" with no scope name).
  if (specifier.startsWith('@') && !/^@[^/]+\/[^/]+/.test(specifier))
    return false;
  if (/^[a-zA-Z]+:/.test(specifier)) return false; // data:, node:, https:, etc.
  const base = basePackageName(
    specifier.startsWith('node:') ? specifier.slice(5) : specifier,
  );
  if (NODE_BUILTINS.has(base)) return false;
  return true;
}

// '@scope/pkg/sub' -> '@scope/pkg', 'pkg/sub' -> 'pkg'
function basePackageName(specifier) {
  const raw = specifier.startsWith('node:') ? specifier.slice(5) : specifier;
  const parts = raw.split('/');
  return raw.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

// Walks up from `startDir` until a folder containing package.json is found.
async function nearestProjectRoot(startDir) {
  let dir = path.resolve(startDir);
  // Guard against pathological loops on exotic paths.
  for (let i = 0; i < 128; i++) {
    if (await io.pathExists(path.join(dir, 'package.json'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return null; // reached the filesystem root
    }
    dir = parent;
  }
  return null;
}

// Finds the installed copy of a package for a scan record.
// Returns { packageDir, projectRoot } or null when nothing is installed.
async function locatePackage(record) {
  const pkgName = basePackageName(record.name);
  let cursor = path.dirname(path.resolve(record.file));

  for (let i = 0; i < 128; i++) {
    const projectRoot = await nearestProjectRoot(cursor);
    if (!projectRoot) {
      return null;
    }
    const candidate = path.join(projectRoot, 'node_modules', pkgName);
    if (await io.pathExists(candidate)) {
      return { packageDir: candidate, projectRoot };
    }
    // Not in this project — try the workspace above it (monorepos).
    const parent = path.dirname(projectRoot);
    if (parent === projectRoot) {
      return null;
    }
    cursor = parent;
  }
  return null;
}

// Reads package.json for a located package. Returns { dir, manifest } or null.
async function readPackageMeta(record) {
  const located = await locatePackage(record);
  if (!located) {
    return null;
  }
  try {
    const manifest = await io.readJsonFile(
      path.join(located.packageDir, 'package.json'),
    );
    return {
      dir: located.packageDir,
      projectRoot: located.projectRoot,
      manifest,
    };
  } catch {
    return null; // unreadable manifest counts as "not installed"
  }
}

// Human-friendly version label used as the measurement cache key.
function versionLabel(record, manifest) {
  return `${basePackageName(record.name)}@${manifest.version}`;
}

// Packages that should never be pulled into the measured bundle because
// they are provided by the host environment (peer dependencies, plus the
// usual React pair that almost every UI package declares as peer).
function externalPackages(manifest, selfSpecifier) {
  const self = basePackageName(selfSpecifier);
  return Object.keys(manifest.peerDependencies || {})
    .concat(['react', 'react-dom'])
    .filter(name => basePackageName(name) !== self);
}

module.exports = {
  isBarePackageSpecifier,
  basePackageName,
  nearestProjectRoot,
  locatePackage,
  readPackageMeta,
  versionLabel,
  externalPackages,
};
