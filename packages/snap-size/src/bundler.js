// SnapSize core - bundler.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.

const path = require('path');
const os = require('os');
const fs = require('fs');
const zlib = require('zlib');
const webpack = require('webpack');
const { Volume } = require('memfs');
const TerserPlugin = require('terser-webpack-plugin');
const { externalPackages } = require('./package-locator.js');

const OUTPUT_MOUNT = '/snapsize-output';
const PLATFORM_ROOT = path.parse(process.cwd()).root;

let entryCounter = 0;

class BundleError extends Error {
  constructor(messages) {
    super(`webpack could not bundle this import: ${messages.join(' | ')}`);
    this.name = 'BundleError';
    this.details = messages;
  }
}

class BundleTimeoutError extends Error {
  constructor(timeoutMs) {
    super(`bundle measurement exceeded ${timeoutMs}ms and was abandoned`);
    this.name = 'BundleTimeoutError';
  }
}

function normalizeFsPath(target) {
  return String(target || '').replace(/\\/g, '/');
}

function stripBom(text) {
  return typeof text === 'string' && text.charCodeAt(0) === 0xfeff
    ? text.slice(1)
    : text;
}

// webpack 5.70's resolver passes package.json contents straight to JSON.parse,
// which rejects a UTF-8 BOM. Many Windows projects have BOM-prefixed manifests
// (PowerShell/Visual Studio often writes them), so normalise JSON reads before
// resolution instead of failing every package with "Can't resolve ...".
function makeJsonReadsBomSafe(inputFs) {
  if (!inputFs || inputFs.__snapsizeBomSafe) return;
  inputFs.__snapsizeBomSafe = true;

  const readFile = inputFs.readFile;
  const readFileSync = inputFs.readFileSync;

  if (typeof readFile === 'function') {
    inputFs.readJson = (target, callback) => {
      readFile.call(inputFs, target, (err, content) => {
        if (err) return callback(err);
        try {
          const text = Buffer.isBuffer(content)
            ? content.toString('utf8')
            : String(content);
          callback(null, JSON.parse(stripBom(text)));
        } catch (parseError) {
          callback(parseError);
        }
      });
    };
  }

  if (typeof readFileSync === 'function') {
    inputFs.readJsonSync = target => {
      const content = readFileSync.call(inputFs, target);
      const text = Buffer.isBuffer(content)
        ? content.toString('utf8')
        : String(content);
      return JSON.parse(stripBom(text));
    };
  }
}

function makeTempEntry(code) {
  entryCounter += 1;
  const dir = path.join(os.tmpdir(), 'snapsize-entries');
  fs.mkdirSync(dir, { recursive: true });
  const entryPath = path.join(
    dir,
    `entry-${process.pid}-${Date.now()}-${entryCounter}.mjs`,
  );
  fs.writeFileSync(entryPath, code, 'utf8');
  return entryPath;
}

function cleanupTempEntry(entryPath) {
  try {
    if (entryPath && fs.existsSync(entryPath)) fs.unlinkSync(entryPath);
  } catch (_) {
    // best-effort cleanup
  }
}

function buildBundleOptions({ entryPath, meta }) {
  const pkgDir = meta && meta.dir ? meta.dir : process.cwd();
  const projectRoot =
    meta && meta.projectRoot ? meta.projectRoot : path.dirname(pkgDir);
  const manifest = (meta && meta.manifest) || {};

  return {
    mode: 'production',
    target: 'web',
    entry: entryPath,
    output: {
      path: path.join(PLATFORM_ROOT, OUTPUT_MOUNT),
      filename: 'bundle.js',
    },
    devtool: false,
    snapshot: { managedPaths: [] },
    optimization: {
      minimize: true,
      minimizer: [new TerserPlugin({ parallel: false })],
      concatenateModules: true,
    },
    plugins: [
      new webpack.DefinePlugin({
        'process.env.NODE_ENV': JSON.stringify('production'),
      }),
      new webpack.optimize.ModuleConcatenationPlugin(),
      new webpack.IgnorePlugin({ resourceRegExp: /^electron$/ }),
    ],
    resolve: {
      mainFields: ['browser', 'module', 'main'],
      conditionNames: ['browser', 'import', 'module', 'default', 'require'],
      fullySpecified: false,
      modules: [
        path.join(projectRoot, 'node_modules'),
        path.join(pkgDir, 'node_modules'),
        'node_modules',
      ],
      extensions: ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.json'],
      fallback: {
        fs: false,
        path: false,
        os: false,
        crypto: false,
        stream: false,
        buffer: false,
        util: false,
        assert: false,
        url: false,
        http: false,
        https: false,
        zlib: false,
        tty: false,
        net: false,
        child_process: false,
      },
    },
    module: {
      rules: [
        {
          test: /\.m?js$/i,
          resolve: { fullySpecified: false },
        },
        { test: /\.s?css$/i, type: 'asset/source' },
        {
          test: /\.(png|jpe?g|gif|svg|woff2?|ttf|eot|wav|mp4|webm)(\?.*)?$/i,
          type: 'asset',
          parser: { dataUrlCondition: { maxSize: 10000 } },
        },
      ],
    },
    externals: externalPackages(manifest, manifest.name),
  };
}

function runCompiler(compiler) {
  return new Promise((resolve, reject) => {
    compiler.run((error, stats) => (error ? reject(error) : resolve(stats)));
  });
}

async function runWithWatchdog(compiler, timeoutMs) {
  if (!timeoutMs || timeoutMs === Infinity) {
    return runCompiler(compiler);
  }
  let watchdog;
  const timeout = new Promise((_, reject) => {
    watchdog = setTimeout(
      () => reject(new BundleTimeoutError(timeoutMs)),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([runCompiler(compiler), timeout]);
  } finally {
    clearTimeout(watchdog);
  }
}

function collectErrors(stats) {
  const json = stats.toJson({ errors: true, assets: true, all: false });
  const rawErrors = (json.errors || []).filter(Boolean);
  const messages = rawErrors.map(err =>
    typeof err === 'string' ? err : err.message || JSON.stringify(err),
  );
  return { json, messages };
}

function extractBundleContents(outputVolume, assetNames) {
  let files = {};
  try {
    files = outputVolume.toJSON();
  } catch (_) {
    files = {};
  }
  const contents = {};
  for (const name of assetNames) {
    const normalizedName = normalizeFsPath(name);
    const key = Object.keys(files).find(file => {
      const f = normalizeFsPath(file);
      return (
        f === normalizedName ||
        f.endsWith('/' + normalizedName) ||
        f.endsWith(normalizedName)
      );
    });
    if (key && typeof files[key] === 'string') {
      contents[name] = Buffer.from(files[key], 'utf8');
    } else {
      try {
        const outPath = path.posix.join(OUTPUT_MOUNT, name);
        contents[name] = Buffer.from(outputVolume.readFileSync(outPath));
      } catch (_) {
        contents[name] = null;
      }
    }
  }
  return contents;
}

async function measurePackage(record, meta, { timeoutMs = Infinity } = {}) {
  const entryPath = makeTempEntry(record.probe);
  try {
    const compiler = webpack(buildBundleOptions({ entryPath, meta }));
    makeJsonReadsBomSafe(compiler.inputFileSystem);
    const outputVolume = new Volume();
    compiler.outputFileSystem = outputVolume;

    const stats = await runWithWatchdog(compiler, timeoutMs);
    const { json, messages } = collectErrors(stats);

    const bundleAssets = (json.assets || []).filter(
      asset =>
        asset &&
        typeof asset.name === 'string' &&
        asset.name.includes('bundle') &&
        asset.name.endsWith('.js'),
    );
    const fallbackAssets =
      bundleAssets.length > 0
        ? bundleAssets
        : (json.assets || []).filter(
            asset =>
              asset &&
              typeof asset.name === 'string' &&
              asset.name.endsWith('.js'),
          );

    if (messages.length > 0 && fallbackAssets.length === 0) {
      throw new BundleError(messages);
    }

    const assetsToRead =
      fallbackAssets.length > 0 ? fallbackAssets : bundleAssets;
    const contents = extractBundleContents(
      outputVolume,
      assetsToRead.map(asset => asset.name),
    );

    let size = 0;
    let gzip = 0;
    for (const asset of assetsToRead) {
      size += typeof asset.size === 'number' ? asset.size : 0;
      const emitted = contents[asset.name];
      if (emitted) {
        gzip += zlib.gzipSync(emitted).length;
      }
    }

    if (assetsToRead.length === 0 && messages.length > 0) {
      throw new BundleError(messages);
    }

    return { size, gzip };
  } finally {
    cleanupTempEntry(entryPath);
  }
}

module.exports = { measurePackage, BundleError, BundleTimeoutError };
