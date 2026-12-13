const path = require('path');
const { window, workspace, RelativePattern } = require('vscode');
const { Buffer } = require('buffer');
const {
  Lang,
  getPackages,
  detectUnusedImports,
  detectMemoryInefficiencies,
  analyzePackageJson,
  analyzePackageLock,
} = require('import-cost');
const {
  updateFileStaticAnalysis,
  updateProjectAnalysis,
} = require('./state');
const logger = require('./logger');

function inferLanguage(fsPath) {
  if (/\.tsx?$/i.test(fsPath)) {
    return Lang.TYPESCRIPT;
  }
  if (/\.jsx?$|\.mjs$|\.cjs$/i.test(fsPath)) {
    return Lang.JAVASCRIPT;
  }
  if (/\.vue$/i.test(fsPath)) {
    return Lang.VUE;
  }
  if (/\.svelte$/i.test(fsPath)) {
    return Lang.SVELTE;
  }
  return null;
}

async function readJsonUri(uri) {
  try {
    const raw = await workspace.fs.readFile(uri);
    const text = Buffer.from(raw).toString('utf8');
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

function buildFallbackTreeFromPackageJson(packageJson) {
  if (!packageJson || typeof packageJson !== 'object') {
    return { nodes: [], edges: [] };
  }
  const rootName = packageJson.name || 'project';
  const rootId = `${rootName}@root`;
  const nodes = [
    {
      id: rootId,
      name: rootName,
      version: packageJson.version || '1.0.0',
      isRoot: true,
      isDirect: false,
      isDev: false,
    },
  ];
  const edges = [];

  const addDeps = (depsObj, isDev) => {
    Object.entries(depsObj || {}).forEach(([name, version]) => {
      const id = `${name}@${version}`;
      nodes.push({
        id,
        name,
        version: String(version),
        isRoot: false,
        isDirect: true,
        isDev,
      });
      edges.push({ from: rootId, to: id });
    });
  };

  addDeps(packageJson.dependencies, false);
  addDeps(packageJson.devDependencies, true);
  return { nodes, edges };
}

async function resolveProjectRootUri(rootFolder) {
  // 1. Check rootFolder directly
  const rootPkg = await workspace.findFiles(
    new RelativePattern(rootFolder, 'package.json'),
    '**/node_modules/**',
    1,
  );
  if (rootPkg.length > 0) {
    return rootFolder.uri;
  }

  // 2. If user opened a parent folder, find nested package.json files
  const allPkgs = await workspace.findFiles(
    new RelativePattern(rootFolder, '**/package.json'),
    '{**/node_modules/**,**/dist/**,**/build/**,**/.git/**}',
    25,
  );
  if (allPkgs.length === 0) {
    return rootFolder.uri;
  }

  // Prefer the package.json whose folder contains the currently active editor file
  const activePath = window.activeTextEditor?.document?.uri?.fsPath;
  if (activePath) {
    const matching = allPkgs
      .filter(u => activePath.startsWith(path.dirname(u.fsPath)))
      .sort((a, b) => b.fsPath.length - a.fsPath.length);
    if (matching.length > 0) {
      return matching[0].with({ path: path.posix.dirname(matching[0].path) });
    }
  }

  // Otherwise pick the shallowest package.json
  allPkgs.sort((a, b) => a.fsPath.length - b.fsPath.length);
  return allPkgs[0].with({ path: path.posix.dirname(allPkgs[0].path) });
}

async function scanWorkspaceProject() {
  const folders = workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return;
  }

  const rootFolder = folders[0];
  try {
    const projectUri = await resolveProjectRootUri(rootFolder);

    const pkgUris = await workspace.findFiles(
      new RelativePattern(projectUri, 'package.json'),
      '**/node_modules/**',
      1,
    );
    const lockUris = await workspace.findFiles(
      new RelativePattern(projectUri, 'package-lock.json'),
      '**/node_modules/**',
      1,
    );

    const packageJson = pkgUris[0] ? await readJsonUri(pkgUris[0]) : null;
    const lockfile = lockUris[0] ? await readJsonUri(lockUris[0]) : null;

    const sourceFiles = await workspace.findFiles(
      new RelativePattern(projectUri, '**/*.{js,jsx,ts,tsx,mjs,cjs,vue,svelte}'),
      '{**/node_modules/**,**/dist/**,**/build/**,**/.git/**,**/out/**}',
      500,
    );

    const usedImports = new Set();

    for (const fileUri of sourceFiles) {
      const lang = inferLanguage(fileUri.fsPath);
      if (!lang) {
        continue;
      }
      try {
        const raw = await workspace.fs.readFile(fileUri);
        const text = Buffer.from(raw).toString('utf8');

        const pkgs = getPackages(fileUri.fsPath, text, lang);
        pkgs.forEach(p => {
          if (p && p.name) {
            usedImports.add(p.name);
          }
        });

        const unused = detectUnusedImports(fileUri.fsPath, text, lang);
        const memory = detectMemoryInefficiencies(fileUri.fsPath, text, lang);
        updateFileStaticAnalysis(fileUri.fsPath, unused, memory);
      } catch (err) {
        // Ignore individual unparseable files
      }
    }

    const pkgResult = analyzePackageJson(
      packageJson,
      Array.from(usedImports),
    );
    const lockResult = analyzePackageLock(lockfile, packageJson);

    const dependencyTree =
      lockResult.dependencyTree && lockResult.dependencyTree.nodes.length > 0
        ? lockResult.dependencyTree
        : buildFallbackTreeFromPackageJson(packageJson);

    updateProjectAnalysis({
      projectName: pkgResult.name,
      dependencies: pkgResult.dependencies,
      devDependencies: pkgResult.devDependencies,
      unusedDependencies: pkgResult.unusedDependencies,
      duplicates: lockResult.duplicates,
      dependencyTree,
      totalInstalled: lockResult.totalInstalled,
    });
  } catch (e) {
    logger.log(`SnapSize workspace scan error: ${e}`);
  }
}

module.exports = {
  scanWorkspaceProject,
};
