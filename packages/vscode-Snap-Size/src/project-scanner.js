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
  analyzePythonSource,
  analyzePythonProject,
  measureImports,
} = require('snap-size');
const {
  updateFilePackages,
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
  if (/\.py$/i.test(fsPath)) {
    return Lang.PYTHON;
  }
  return null;
}

async function readTextUri(uri) {
  try {
    const raw = await workspace.fs.readFile(uri);
    const text = Buffer.from(raw).toString('utf8');
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  } catch (e) {
    return null;
  }
}

let workspaceMeasureGeneration = 0;

function isOpenDocument(fileName) {
  return workspace.textDocuments.some(doc => doc.fileName === fileName);
}

// Measure workspace files in the background, one file at a time, so the
// dashboard fills with package sizes without competing with the live editor
// pipeline. Open documents are left to extension.js's active-editor pipeline.
async function measureFilesInBackground(files, generation) {
  for (const file of files) {
    if (generation !== workspaceMeasureGeneration) {
      return;
    }
    if (isOpenDocument(file.fileName)) {
      continue;
    }
    await new Promise(resolve => {
      let finished = false;
      const finish = () => {
        if (!finished) {
          finished = true;
          resolve();
        }
      };
      try {
        const job = measureImports(file.fileName, file.text, file.lang, {
          concurrency: 2,
          timeoutMs: 20000,
        });
        job.on('complete', packages => {
          if (
            generation === workspaceMeasureGeneration &&
            !isOpenDocument(file.fileName)
          ) {
            updateFilePackages(file.fileName, packages || []);
          }
          finish();
        });
        job.on('failed', error => {
          logger.log(
            `SnapSize background measurement failed for ${file.fileName}: ${error}`,
          );
          finish();
        });
      } catch (error) {
        logger.log(
          `SnapSize background measurement failed for ${file.fileName}: ${error}`,
        );
        finish();
      }
    });
  }
}

async function readJsonUri(uri) {
  const text = await readTextUri(uri);
  if (!text) {
    return null;
  }
  try {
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

async function resolveManifestFolder(rootFolder, patterns) {
  for (const pat of patterns) {
    const rootMatch = await workspace.findFiles(
      new RelativePattern(rootFolder, pat),
      '**/node_modules/**',
      1,
    );
    if (rootMatch.length > 0) {
      return { uri: rootFolder.uri, kind: pat };
    }
  }

  // Fallback: check nested manifests (e.g. if user opened a parent folder)
  const activePath = window.activeTextEditor?.document?.uri?.fsPath;
  const allMatches = [];
  for (const pat of patterns) {
    const found = await workspace.findFiles(
      new RelativePattern(rootFolder, `**/${pat}`),
      '{**/node_modules/**,**/venv/**,**/.venv/**,**/dist/**,**/build/**,**/.git/**}',
      20,
    );
    found.forEach(u => allMatches.push({ uri: u, kind: pat }));
  }

  if (allMatches.length === 0) {
    return null;
  }

  if (activePath) {
    const matching = allMatches
      .filter(m => activePath.startsWith(path.dirname(m.uri.fsPath)))
      .sort((a, b) => b.uri.fsPath.length - a.uri.fsPath.length);
    if (matching.length > 0) {
      return {
        uri: matching[0].uri.with({
          path: path.posix.dirname(matching[0].uri.path),
        }),
        kind: matching[0].kind,
      };
    }
  }

  allMatches.sort((a, b) => a.uri.fsPath.length - b.uri.fsPath.length);
  return {
    uri: allMatches[0].uri.with({
      path: path.posix.dirname(allMatches[0].uri.path),
    }),
    kind: allMatches[0].kind,
  };
}

async function scanPythonWorkspace(projectUri, rootFolderName, generation) {
  const reqUris = await workspace.findFiles(
    new RelativePattern(projectUri, 'requirements*.txt'),
    '{**/venv/**,**/.venv/**,**/.git/**}',
    5,
  );
  const pyprojUris = await workspace.findFiles(
    new RelativePattern(projectUri, 'pyproject.toml'),
    '{**/venv/**,**/.venv/**,**/.git/**}',
    1,
  );
  const lockUris = await workspace.findFiles(
    new RelativePattern(projectUri, 'poetry.lock'),
    '{**/venv/**,**/.venv/**,**/.git/**}',
    1,
  );

  let requirementsText = '';
  for (const u of reqUris) {
    const txt = await readTextUri(u);
    if (txt) {
      requirementsText += `\n${txt}`;
    }
  }
  const pyprojectText = pyprojUris[0] ? await readTextUri(pyprojUris[0]) : '';
  const poetryLockText = lockUris[0] ? await readTextUri(lockUris[0]) : '';

  const pyFiles = await workspace.findFiles(
    new RelativePattern(projectUri, '**/*.py'),
    '{**/venv/**,**/.venv/**,**/__pycache__/**,**/node_modules/**,**/dist/**,**/build/**,**/.git/**}',
    300,
  );

  const usedImports = new Set();
  const filesToMeasure = [];

  for (const fileUri of pyFiles) {
    try {
      const text = await readTextUri(fileUri);
      if (!text) {
        continue;
      }
      const res = analyzePythonSource(fileUri.fsPath, text);
      res.imports.forEach(p => {
        if (p && p.name) {
          usedImports.add(p.name);
        }
      });
      updateFileStaticAnalysis(
        fileUri.fsPath,
        res.unusedImports,
        res.memoryWarnings,
      );
      if (res.imports.length > 0) {
        filesToMeasure.push({
          fileName: fileUri.fsPath,
          lang: Lang.PYTHON,
          text,
        });
      }
    } catch (err) {
      // Ignore individual unparseable Python files
    }
  }

  const pyResult = analyzePythonProject({
    projectName: rootFolderName || 'python-project',
    requirementsText,
    pyprojectText,
    poetryLockText,
    usedImports: Array.from(usedImports),
  });

  updateProjectAnalysis({
    projectName: pyResult.name,
    dependencies: pyResult.dependencies,
    devDependencies: pyResult.devDependencies,
    unusedDependencies: pyResult.unusedDependencies,
    duplicates: pyResult.duplicates,
    dependencyTree: pyResult.dependencyTree,
    totalInstalled: pyResult.totalInstalled,
  });
  void measureFilesInBackground(filesToMeasure, generation);
}

async function scanWorkspaceProject() {
  const folders = workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return;
  }

  const rootFolder = folders[0];
  const generation = ++workspaceMeasureGeneration;
  try {
    const resolved = await resolveManifestFolder(rootFolder, [
      'package.json',
      'requirements.txt',
      'pyproject.toml',
    ]);

    const activeIsPython =
      window.activeTextEditor?.document?.languageId === 'python';

    // If Python manifest is found (and no package.json at same level) or active file is Python without package.json
    if (
      (resolved &&
        (resolved.kind === 'requirements.txt' ||
          resolved.kind === 'pyproject.toml')) ||
      (!resolved && activeIsPython)
    ) {
      const pyUri = resolved ? resolved.uri : rootFolder.uri;
      await scanPythonWorkspace(pyUri, rootFolder.name, generation);
      return;
    }

    // Check if there are .py files and no package.json at all
    if (!resolved) {
      const anyPy = await workspace.findFiles(
        new RelativePattern(rootFolder, '**/*.py'),
        '{**/venv/**,**/.venv/**,**/.git/**}',
        1,
      );
      if (anyPy.length > 0) {
        await scanPythonWorkspace(rootFolder.uri, rootFolder.name, generation);
        return;
      }
    }

    const projectUri = resolved ? resolved.uri : rootFolder.uri;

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
      new RelativePattern(
        projectUri,
        '**/*.{js,jsx,ts,tsx,mjs,cjs,vue,svelte}',
      ),
      '{**/node_modules/**,**/dist/**,**/build/**,**/.git/**,**/out/**}',
      500,
    );

    const usedImports = new Set();
    const filesToMeasure = [];

    for (const fileUri of sourceFiles) {
      const lang = inferLanguage(fileUri.fsPath);
      if (!lang) {
        continue;
      }
      try {
        const text = await readTextUri(fileUri);
        if (!text) {
          continue;
        }

        const pkgs = getPackages(fileUri.fsPath, text, lang);
        pkgs.forEach(p => {
          if (p && p.name) {
            usedImports.add(p.name);
          }
        });
        if (pkgs.length > 0) {
          filesToMeasure.push({
            fileName: fileUri.fsPath,
            lang,
            text,
          });
        }

        const unused = detectUnusedImports(fileUri.fsPath, text, lang);
        const memory = detectMemoryInefficiencies(fileUri.fsPath, text, lang);
        updateFileStaticAnalysis(fileUri.fsPath, unused, memory);
      } catch (err) {
        // Ignore individual unparseable files
      }
    }

    const pkgResult = analyzePackageJson(packageJson, Array.from(usedImports));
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
    void measureFilesInBackground(filesToMeasure, generation);
  } catch (e) {
    logger.log(`SnapSize workspace scan error: ${e}`);
  }
}

module.exports = {
  scanWorkspaceProject,
};
