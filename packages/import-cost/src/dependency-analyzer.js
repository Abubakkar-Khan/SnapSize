/**
 * Normalize an import specifier to its root npm package name,
 * or null for relative/node-builtin imports.
 */
function normalizePackageName(importSpecifier) {
  if (!importSpecifier || typeof importSpecifier !== 'string') {
    return null;
  }
  if (
    importSpecifier.startsWith('.') ||
    importSpecifier.startsWith('/') ||
    importSpecifier.startsWith('node:')
  ) {
    return null;
  }
  if (importSpecifier.startsWith('@')) {
    const parts = importSpecifier.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : importSpecifier;
  }
  return importSpecifier.split('/')[0];
}

/**
 * Analyze package.json dependencies against a set/array of imported package names.
 */
function analyzePackageJson(packageJson, usedImports = []) {
  if (!packageJson || typeof packageJson !== 'object') {
    return {
      name: 'unknown',
      dependencies: [],
      devDependencies: [],
      unusedDependencies: [],
      totalDeclared: 0,
    };
  }

  const usedSet = new Set();
  usedImports.forEach(imp => {
    const normalized = normalizePackageName(imp);
    if (normalized) {
      usedSet.add(normalized);
    }
  });

  const depsObj = packageJson.dependencies || {};
  const devDepsObj = packageJson.devDependencies || {};

  const dependencies = Object.entries(depsObj).map(([name, versionRange]) => ({
    name,
    versionRange,
    isUsed: usedSet.has(name),
    type: 'dependency',
  }));

  const devDependencies = Object.entries(devDepsObj).map(
    ([name, versionRange]) => ({
      name,
      versionRange,
      isUsed: usedSet.has(name),
      type: 'devDependency',
    }),
  );

  const unusedDependencies = dependencies.filter(d => !d.isUsed);

  return {
    name: packageJson.name || 'project',
    dependencies,
    devDependencies,
    unusedDependencies,
    totalDeclared: dependencies.length + devDependencies.length,
  };
}

function extractNameFromNodeModulesPath(pkgPath) {
  const marker = 'node_modules/';
  const idx = pkgPath.lastIndexOf(marker);
  if (idx === -1) {
    return null;
  }
  return pkgPath.slice(idx + marker.length);
}

/**
 * Analyze package-lock.json (v1, v2, or v3) to detect duplicate package versions
 * and build a dependency tree for visualization.
 */
function analyzePackageLock(lockfile, packageJson = null) {
  if (!lockfile || typeof lockfile !== 'object') {
    return {
      duplicates: [],
      dependencyTree: { nodes: [], edges: [] },
      totalInstalled: 0,
    };
  }

  const versionsByPkg = new Map(); // name -> Map<version, Set<path>>
  const nodesMap = new Map(); // "name@version" -> node
  const edgesSet = new Set(); // "from->to"
  const edges = [];

  const directDeps = new Set(
    Object.keys((packageJson && packageJson.dependencies) || {}),
  );
  const directDevDeps = new Set(
    Object.keys((packageJson && packageJson.devDependencies) || {}),
  );

  function recordPackageVersion(name, version, locationPath) {
    if (!name || !version) {
      return;
    }
    if (!versionsByPkg.has(name)) {
      versionsByPkg.set(name, new Map());
    }
    const vMap = versionsByPkg.get(name);
    if (!vMap.has(version)) {
      vMap.set(version, new Set());
    }
    vMap.get(version).add(locationPath);
  }

  function addNode(name, version, isDirect, isDev) {
    const id = `${name}@${version}`;
    if (!nodesMap.has(id)) {
      nodesMap.set(id, {
        id,
        name,
        version,
        isDirect,
        isDev,
      });
    }
    return id;
  }

  function addEdge(fromId, toId) {
    const key = `${fromId}->${toId}`;
    if (!edgesSet.has(key)) {
      edgesSet.add(key);
      edges.push({ from: fromId, to: toId });
    }
  }

  const rootName =
    (packageJson && packageJson.name) || lockfile.name || 'project';
  const rootId = `${rootName}@root`;
  nodesMap.set(rootId, {
    id: rootId,
    name: rootName,
    version: (packageJson && packageJson.version) || lockfile.version || 'root',
    isRoot: true,
    isDirect: false,
    isDev: false,
  });

  if (lockfile.packages && typeof lockfile.packages === 'object') {
    // Lockfile v2 / v3
    const pkgEntries = Object.entries(lockfile.packages);
    const pathToId = new Map();
    pathToId.set('', rootId);

    pkgEntries.forEach(([pkgPath, info]) => {
      if (!pkgPath || !info || !info.version) {
        return;
      }
      const name = extractNameFromNodeModulesPath(pkgPath);
      if (!name) {
        return;
      }
      recordPackageVersion(name, info.version, pkgPath);
      const isDirect =
        pkgPath === `node_modules/${name}` &&
        (directDeps.has(name) || directDevDeps.has(name));
      const isDev = Boolean(info.dev) || directDevDeps.has(name);
      const id = addNode(name, info.version, isDirect, isDev);
      pathToId.set(pkgPath, id);
    });

    // Build edges from direct dependencies and transitive dependencies
    pkgEntries.forEach(([pkgPath, info]) => {
      if (!info) {
        return;
      }
      const parentId = pkgPath === '' ? rootId : pathToId.get(pkgPath);
      if (!parentId) {
        return;
      }
      const deps = {
        ...(info.dependencies || {}),
        ...(pkgPath === '' ? info.devDependencies || {} : {}),
      };
      Object.keys(deps).forEach(depName => {
        // Resolve closest node_modules/<depName> walking up
        let searchPrefix = pkgPath ? `${pkgPath}/` : '';
        let targetId = null;
        while (true) {
          const candidate = `${searchPrefix}node_modules/${depName}`;
          if (pathToId.has(candidate)) {
            targetId = pathToId.get(candidate);
            break;
          }
          if (!searchPrefix) {
            break;
          }
          const lastNm = searchPrefix.lastIndexOf('node_modules/', searchPrefix.length - 2);
          searchPrefix = lastNm > 0 ? searchPrefix.slice(0, lastNm) : '';
        }
        if (targetId && targetId !== parentId) {
          addEdge(parentId, targetId);
        }
      });
    });
  } else if (lockfile.dependencies && typeof lockfile.dependencies === 'object') {
    // Lockfile v1
    function walkV1(depsObj, parentId, prefix) {
      Object.entries(depsObj).forEach(([name, info]) => {
        if (!info || !info.version) {
          return;
        }
        const locPath = `${prefix}node_modules/${name}`;
        recordPackageVersion(name, info.version, locPath);
        const isDirect =
          parentId === rootId &&
          (directDeps.has(name) || directDevDeps.has(name));
        const id = addNode(name, info.version, isDirect, Boolean(info.dev));
        addEdge(parentId, id);
        if (info.dependencies) {
          walkV1(info.dependencies, id, `${locPath}/`);
        }
      });
    }
    walkV1(lockfile.dependencies, rootId, '');
  }

  const duplicates = [];
  versionsByPkg.forEach((vMap, name) => {
    if (vMap.size > 1) {
      const versions = [];
      vMap.forEach((paths, version) => {
        versions.push({
          version,
          paths: Array.from(paths),
        });
      });
      duplicates.push({
        name,
        versionCount: versions.length,
        versions,
      });
    }
  });

  duplicates.sort((a, b) => b.versionCount - a.versionCount);

  return {
    duplicates,
    dependencyTree: {
      nodes: Array.from(nodesMap.values()),
      edges,
    },
    totalInstalled: versionsByPkg.size,
  };
}

module.exports = {
  normalizePackageName,
  analyzePackageJson,
  analyzePackageLock,
};
