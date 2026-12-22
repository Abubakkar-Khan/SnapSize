const IMPORT_TO_PYPI = {
  pil: 'pillow',
  cv2: 'opencv-python',
  sklearn: 'scikit-learn',
  yaml: 'pyyaml',
  bs4: 'beautifulsoup4',
  dotenv: 'python-dotenv',
  dateutil: 'python-dateutil',
  jwt: 'pyjwt',
  jose: 'python-jose',
  docx: 'python-docx',
  fitz: 'pymupdf',
  serial: 'pyserial',
  crypto: 'pycryptodome',
  cryptodome: 'pycryptodome',
  git: 'gitpython',
  attr: 'attrs',
};

function normalizePythonName(name) {
  if (!name || typeof name !== 'string') {
    return '';
  }
  return name.trim().toLowerCase().replace(/[-_.]+/g, '-');
}

function mapImportToPyPi(importName) {
  const clean = normalizePythonName((importName || '').split('.')[0]);
  return IMPORT_TO_PYPI[clean] || clean;
}

function parseRequirementSpec(rawLine) {
  const line = (rawLine || '').split('#')[0].trim();
  if (!line || line.startsWith('-')) {
    return null;
  }
  // Strip environment markers e.g. "; python_version < '3.11'"
  const withoutMarker = line.split(';')[0].trim();
  // Match name, optional [extras], optional version specifier
  const match = withoutMarker.match(
    /^([A-Za-z0-9_.-]+)(?:\[[^\]]+\])?\s*(.*)$/,
  );
  if (!match) {
    return null;
  }
  const rawName = match[1];
  const versionRange = (match[2] || '*').trim() || '*';
  return {
    name: rawName,
    normalizedName: normalizePythonName(rawName),
    versionRange,
  };
}

function parseRequirementsTxt(text) {
  if (!text || typeof text !== 'string') {
    return [];
  }
  const entries = [];
  text.split(/\r?\n/).forEach(line => {
    const parsed = parseRequirementSpec(line);
    if (parsed) {
      entries.push({ ...parsed, source: 'requirements.txt' });
    }
  });
  return entries;
}

function parsePyprojectToml(text) {
  if (!text || typeof text !== 'string') {
    return { name: null, version: null, dependencies: [], devDependencies: [] };
  }

  let projectName = null;
  let projectVersion = null;
  const dependencies = [];
  const devDependencies = [];

  const lines = text.split(/\r?\n/);
  let currentSection = '';
  let inArrayKey = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.split('#')[0].trim();
    if (!line) {
      continue;
    }

    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim();
      inArrayKey = null;
      continue;
    }

    if (currentSection === 'project' || currentSection === 'tool.poetry') {
      const nameMatch = line.match(/^name\s*=\s*["']([^"']+)["']/);
      if (nameMatch && !projectName) {
        projectName = nameMatch[1];
      }
      const verMatch = line.match(/^version\s*=\s*["']([^"']+)["']/);
      if (verMatch && !projectVersion) {
        projectVersion = verMatch[1];
      }
    }

    // Handle PEP 621 [project] dependencies = [ ... ]
    if (currentSection === 'project' || currentSection.startsWith('project.optional-dependencies')) {
      const isDev = currentSection.startsWith('project.optional-dependencies');
      if (inArrayKey) {
        if (line.includes(']')) {
          const beforeClose = line.split(']')[0];
          const matches = beforeClose.match(/["']([^"']+)["']/g) || [];
          matches.forEach(m => {
            const spec = parseRequirementSpec(m.slice(1, -1));
            if (spec) {
              (isDev ? devDependencies : dependencies).push({
                ...spec,
                source: 'pyproject.toml',
              });
            }
          });
          inArrayKey = null;
        } else {
          const matches = line.match(/["']([^"']+)["']/g) || [];
          matches.forEach(m => {
            const spec = parseRequirementSpec(m.slice(1, -1));
            if (spec) {
              (isDev ? devDependencies : dependencies).push({
                ...spec,
                source: 'pyproject.toml',
              });
            }
          });
        }
        continue;
      }

      const arrStart = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*\[(.*)$/);
      if (
        arrStart &&
        (arrStart[1] === 'dependencies' ||
          currentSection.startsWith('project.optional-dependencies'))
      ) {
        const rest = arrStart[2];
        const matches = rest.match(/["']([^"']+)["']/g) || [];
        matches.forEach(m => {
          const spec = parseRequirementSpec(m.slice(1, -1));
          if (spec) {
            (isDev ? devDependencies : dependencies).push({
              ...spec,
              source: 'pyproject.toml',
            });
          }
        });
        if (!rest.includes(']')) {
          inArrayKey = arrStart[1];
        }
      }
    }

    // Handle Poetry [tool.poetry.dependencies] / [tool.poetry.group.*.dependencies]
    if (
      currentSection === 'tool.poetry.dependencies' ||
      currentSection === 'tool.poetry.dev-dependencies' ||
      /^tool\.poetry\.group\..+\.dependencies$/.test(currentSection)
    ) {
      const isDev = currentSection !== 'tool.poetry.dependencies';
      const kvMatch = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/);
      if (kvMatch) {
        const pkgName = kvMatch[1];
        if (normalizePythonName(pkgName) === 'python') {
          continue;
        }
        let ver = kvMatch[2].trim();
        const strMatch = ver.match(/^["']([^"']+)["']$/);
        const objVerMatch = ver.match(/version\s*=\s*["']([^"']+)["']/);
        if (strMatch) {
          ver = strMatch[1];
        } else if (objVerMatch) {
          ver = objVerMatch[1];
        }
        (isDev ? devDependencies : dependencies).push({
          name: pkgName,
          normalizedName: normalizePythonName(pkgName),
          versionRange: ver,
          source: 'pyproject.toml',
        });
      }
    }
  }

  return {
    name: projectName,
    version: projectVersion,
    dependencies,
    devDependencies,
  };
}

function parsePoetryLock(text) {
  if (!text || typeof text !== 'string') {
    return [];
  }
  const blocks = text.split(/\[\[package\]\]/);
  const packages = [];
  blocks.slice(1).forEach(block => {
    const nameMatch = block.match(/^name\s*=\s*["']([^"']+)["']/m);
    const verMatch = block.match(/^version\s*=\s*["']([^"']+)["']/m);
    if (!nameMatch || !verMatch) {
      return;
    }
    const deps = [];
    const depsSection = block.match(/\[package\.dependencies\]([\s\S]*?)(?=\n\[|$)/);
    if (depsSection) {
      depsSection[1].split(/\r?\n/).forEach(l => {
        const m = l.trim().match(/^([A-Za-z0-9_.-]+)\s*=/);
        if (m) {
          deps.push(normalizePythonName(m[1]));
        }
      });
    }
    packages.push({
      name: nameMatch[1],
      normalizedName: normalizePythonName(nameMatch[1]),
      version: verMatch[1],
      deps,
    });
  });
  return packages;
}

/**
 * Analyze Python dependencies from requirements.txt, pyproject.toml, and optional poetry.lock.
 * Returns the unified SnapSize projectAnalysis shape.
 */
function analyzePythonProject({
  projectName = 'python-project',
  requirementsText = '',
  pyprojectText = '',
  poetryLockText = '',
  usedImports = [],
} = {}) {
  const reqDeps = parseRequirementsTxt(requirementsText);
  const pyproj = parsePyprojectToml(pyprojectText);

  const usedSet = new Set();
  usedImports.forEach(imp => {
    const mapped = mapImportToPyPi(imp);
    if (mapped) {
      usedSet.add(mapped);
    }
  });

  const allDeclared = [...reqDeps, ...pyproj.dependencies];
  const versionsByPkg = new Map(); // normalizedName -> Map<versionRange, Set<source>>

  allDeclared.forEach(dep => {
    if (!versionsByPkg.has(dep.normalizedName)) {
      versionsByPkg.set(dep.normalizedName, new Map());
    }
    const vMap = versionsByPkg.get(dep.normalizedName);
    if (!vMap.has(dep.versionRange)) {
      vMap.set(dep.versionRange, new Set());
    }
    vMap.get(dep.versionRange).add(dep.source);
  });

  // Deduplicate direct dependencies list by normalizedName
  const directByNorm = new Map();
  allDeclared.forEach(dep => {
    if (!directByNorm.has(dep.normalizedName)) {
      directByNorm.set(dep.normalizedName, {
        name: dep.name,
        normalizedName: dep.normalizedName,
        versionRange: dep.versionRange,
        isUsed: usedSet.has(dep.normalizedName),
        type: 'dependency',
      });
    }
  });

  const dependencies = Array.from(directByNorm.values());
  const devDependencies = pyproj.devDependencies.map(d => ({
    name: d.name,
    normalizedName: d.normalizedName,
    versionRange: d.versionRange,
    isUsed: usedSet.has(d.normalizedName),
    type: 'devDependency',
  }));

  const unusedDependencies = dependencies.filter(d => !d.isUsed);

  // Detect duplicate declarations / conflicting versions
  const lockPackages = parsePoetryLock(poetryLockText);
  lockPackages.forEach(lp => {
    if (!versionsByPkg.has(lp.normalizedName)) {
      versionsByPkg.set(lp.normalizedName, new Map());
    }
    const vMap = versionsByPkg.get(lp.normalizedName);
    if (!vMap.has(lp.version)) {
      vMap.set(lp.version, new Set());
    }
    vMap.get(lp.version).add('poetry.lock');
  });

  const duplicates = [];
  versionsByPkg.forEach((vMap, normName) => {
    if (vMap.size > 1) {
      const versions = [];
      vMap.forEach((sources, ver) => {
        versions.push({ version: ver, paths: Array.from(sources) });
      });
      duplicates.push({
        name: normName,
        versionCount: versions.length,
        versions,
      });
    }
  });

  // Build dependency tree
  const resolvedName = pyproj.name || projectName || 'python-project';
  const rootId = `${resolvedName}@root`;
  const nodesMap = new Map();
  const edges = [];
  const edgesSet = new Set();

  nodesMap.set(rootId, {
    id: rootId,
    name: resolvedName,
    version: pyproj.version || '1.0.0',
    isRoot: true,
    isDirect: false,
    isDev: false,
  });

  function addEdge(from, to) {
    const key = `${from}->${to}`;
    if (!edgesSet.has(key)) {
      edgesSet.add(key);
      edges.push({ from, to });
    }
  }

  const lockByNorm = new Map();
  lockPackages.forEach(lp => {
    if (!lockByNorm.has(lp.normalizedName)) {
      lockByNorm.set(lp.normalizedName, lp);
    }
  });

  dependencies.forEach(dep => {
    const locked = lockByNorm.get(dep.normalizedName);
    const ver = locked ? locked.version : dep.versionRange;
    const id = `${dep.name}@${ver}`;
    if (!nodesMap.has(id)) {
      nodesMap.set(id, {
        id,
        name: dep.name,
        version: ver,
        isRoot: false,
        isDirect: true,
        isDev: false,
      });
    }
    addEdge(rootId, id);
  });

  devDependencies.forEach(dep => {
    const locked = lockByNorm.get(dep.normalizedName);
    const ver = locked ? locked.version : dep.versionRange;
    const id = `${dep.name}@${ver}`;
    if (!nodesMap.has(id)) {
      nodesMap.set(id, {
        id,
        name: dep.name,
        version: ver,
        isRoot: false,
        isDirect: true,
        isDev: true,
      });
    }
    addEdge(rootId, id);
  });

  // Add transitive nodes & edges from poetry.lock if available
  lockPackages.forEach(lp => {
    const parentId = `${lp.name}@${lp.version}`;
    if (!nodesMap.has(parentId)) {
      nodesMap.set(parentId, {
        id: parentId,
        name: lp.name,
        version: lp.version,
        isRoot: false,
        isDirect: directByNorm.has(lp.normalizedName),
        isDev: false,
      });
    }
    lp.deps.forEach(depNorm => {
      const target = lockByNorm.get(depNorm);
      if (!target) {
        return;
      }
      const targetId = `${target.name}@${target.version}`;
      if (!nodesMap.has(targetId)) {
        nodesMap.set(targetId, {
          id: targetId,
          name: target.name,
          version: target.version,
          isRoot: false,
          isDirect: directByNorm.has(target.normalizedName),
          isDev: false,
        });
      }
      if (targetId !== parentId) {
        addEdge(parentId, targetId);
      }
    });
  });

  return {
    name: resolvedName,
    dependencies,
    devDependencies,
    unusedDependencies,
    duplicates,
    dependencyTree: {
      nodes: Array.from(nodesMap.values()),
      edges,
    },
    totalInstalled: Math.max(dependencies.length, lockPackages.length),
  };
}

module.exports = {
  normalizePythonName,
  mapImportToPyPi,
  parseRequirementsTxt,
  parsePyprojectToml,
  parsePoetryLock,
  analyzePythonProject,
};
