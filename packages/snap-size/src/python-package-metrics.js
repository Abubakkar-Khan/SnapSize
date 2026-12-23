const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');

const PYTHON_SIZE_SCRIPT = String.raw`
import importlib.util, importlib.metadata, sys, json, pathlib, zlib

name = sys.argv[1]

def dist_version_for(module_name):
    try:
        try:
            pkg_map = importlib.metadata.packages_distributions()
            dists = pkg_map.get(module_name) or []
            if dists:
                return dists[0], importlib.metadata.version(dists[0])
        except Exception:
            pass
        return module_name, importlib.metadata.version(module_name)
    except Exception:
        return module_name, None

def collect_paths(spec):
    paths = []
    if spec is None:
        return paths
    if spec.origin and spec.origin not in ('built-in', 'frozen'):
        p = pathlib.Path(spec.origin)
        if p.exists():
            if p.name == '__init__.py':
                paths.append(p.parent)
            else:
                paths.append(p)
    if spec.submodule_search_locations:
        for loc in spec.submodule_search_locations:
            p = pathlib.Path(loc)
            if p.exists():
                paths.append(p)
    seen = set()
    out = []
    for p in paths:
        try:
            rp = str(p.resolve())
        except Exception:
            rp = str(p)
        if rp not in seen:
            seen.add(rp)
            out.append(pathlib.Path(rp))
    return out

def is_stdlib_path(paths, spec):
    stdlib = pathlib.Path(sysconfig_get('stdlib')).resolve() if sysconfig_get('stdlib') else None
    platstdlib = pathlib.Path(sysconfig_get('platstdlib')).resolve() if sysconfig_get('platstdlib') else None
    if spec and spec.origin in ('built-in', 'frozen'):
        return True
    for p in paths:
        try:
            rp = p.resolve()
        except Exception:
            rp = p
        for base in (stdlib, platstdlib):
            if base and (rp == base or base in rp.parents):
                sp = str(rp).lower()
                if 'site-packages' in sp or 'dist-packages' in sp:
                    return False
                return True
    return False

def sysconfig_get(key):
    try:
        import sysconfig
        return sysconfig.get_paths().get(key, '')
    except Exception:
        return ''

def calc_size(paths):
    total = 0
    seen_files = set()
    compressor = zlib.compressobj(6, zlib.DEFLATED, 16 + zlib.MAX_WBITS)
    gzip_total = 0
    for p in paths:
        if p.is_file():
            candidates = [p]
        else:
            try:
                candidates = list(p.rglob('*'))
            except Exception:
                candidates = []
        for f in candidates:
            try:
                rp = str(f.resolve())
            except Exception:
                rp = str(f)
            if rp in seen_files:
                continue
            seen_files.add(rp)
            if '__pycache__' in f.parts:
                continue
            try:
                if not f.is_file():
                    continue
                data = f.read_bytes()
            except Exception:
                continue
            total += len(data)
            gzip_total += len(compressor.compress(data))
    gzip_total += len(compressor.flush())
    return total, gzip_total

try:
    spec = importlib.util.find_spec(name)
    if spec is None:
        print(json.dumps({"found": False, "name": name}))
        sys.exit(0)
    dist_name, version = dist_version_for(name)
    paths = collect_paths(spec)
    stdlib = is_stdlib_path(paths, spec)
    builtin = bool(spec and spec.origin in ('built-in', 'frozen'))
    if stdlib or builtin:
        size, gzip_size = 0, 0
    else:
        size, gzip_size = calc_size(paths)
    print(json.dumps({
        "found": True,
        "name": name,
        "distName": dist_name,
        "version": version,
        "size": size,
        "gzip": gzip_size,
        "stdlib": stdlib,
        "builtin": builtin,
        "paths": [str(p) for p in paths[:3]],
    }))
except Exception as e:
    print(json.dumps({"found": False, "name": name, "error": str(e)}))
`;

const binaryCache = new Map();
let globalPython;

function isFile(target) {
  try {
    return fs.statSync(target).isFile();
  } catch (_) {
    return false;
  }
}

function toDirectory(target) {
  if (!target) {
    return process.cwd();
  }
  try {
    const stat = fs.statSync(target);
    return stat.isDirectory() ? target : path.dirname(target);
  } catch (_) {
    return target;
  }
}

function venvPythonCandidates(startDir) {
  const candidates = [];
  const pushVenv = base => {
    if (process.platform === 'win32') {
      candidates.push(
        path.join(base, 'Scripts', 'python.exe'),
        path.join(base, 'bin', 'python.exe'),
      );
    } else {
      candidates.push(
        path.join(base, 'bin', 'python'),
        path.join(base, 'bin', 'python3'),
      );
    }
  };

  if (process.env.VIRTUAL_ENV) {
    pushVenv(process.env.VIRTUAL_ENV);
  }

  let cursor = path.resolve(toDirectory(startDir));
  for (let i = 0; i < 40; i++) {
    ['.venv', 'venv', 'env', '.env'].forEach(name =>
      pushVenv(path.join(cursor, name)),
    );
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      break;
    }
    cursor = parent;
  }
  return candidates;
}

function findPythonBinary(startDir) {
  const key = startDir ? path.resolve(toDirectory(startDir)) : '__global__';
  if (binaryCache.has(key)) {
    return binaryCache.get(key);
  }

  const candidates = startDir ? venvPythonCandidates(startDir) : [];
  for (const candidate of candidates) {
    if (!isFile(candidate)) {
      continue;
    }
    try {
      const res = childProcess.spawnSync(candidate, ['--version'], {
        encoding: 'utf8',
        timeout: 2000,
        windowsHide: true,
      });
      if (res.status === 0) {
        binaryCache.set(key, candidate);
        return candidate;
      }
    } catch (_) {
      // Broken virtualenv (e.g. missing base interpreter); try the next one.
    }
  }

  if (globalPython === undefined) {
    globalPython = null;
    const names =
      process.platform === 'win32'
        ? ['python', 'py', 'python3']
        : ['python3', 'python'];
    for (const bin of names) {
      try {
        const res = childProcess.spawnSync(bin, ['--version'], {
          encoding: 'utf8',
          timeout: 2000,
          windowsHide: true,
        });
        if (res.status === 0) {
          globalPython = bin;
          break;
        }
      } catch (_) {
        // try next candidate
      }
    }
  }

  binaryCache.set(key, globalPython);
  return globalPython;
}

function measurePythonPackage(name, timeoutMs = 10000, startFile = null) {
  return new Promise(resolve => {
    const pythonBin = findPythonBinary(startFile);
    if (!pythonBin) {
      resolve({
        found: false,
        name,
        error: new Error('Python runtime not found'),
      });
      return;
    }

    const limit = Math.max(
      1000,
      Math.min(Number.isFinite(timeoutMs) ? timeoutMs : 30000, 30000),
    );

    try {
      childProcess.execFile(
        pythonBin,
        ['-c', PYTHON_SIZE_SCRIPT, name],
        {
          encoding: 'utf8',
          timeout: limit,
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          if (error) {
            const timedOut =
              error.killed ||
              Boolean(error.signal) ||
              /timed?\s*out/i.test(String(error.message || ''));
            const detail = timedOut
              ? `Python package measurement timed out after ${limit}ms`
              : (stderr || '').trim() ||
                error.message ||
                'Failed to measure Python package';
            resolve({ found: false, name, error: new Error(detail) });
            return;
          }
          try {
            const output = String(stdout || '').trim();
            const lines = output.split(/\r?\n/).filter(Boolean);
            const parsed = JSON.parse(lines[lines.length - 1] || output);
            if (parsed && parsed.error && !parsed.found) {
              parsed.error = new Error(parsed.error);
            }
            resolve(parsed);
          } catch (parseError) {
            resolve({
              found: false,
              name,
              error: new Error(
                `Invalid Python size output: ${parseError.message}`,
              ),
            });
          }
        },
      );
    } catch (error) {
      resolve({
        found: false,
        name,
        error: error instanceof Error ? error : new Error(String(error)),
      });
    }
  });
}

module.exports = { measurePythonPackage, findPythonBinary };
