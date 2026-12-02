const { workspace, RelativePattern } = require('vscode');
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

async function scanWorkspaceProject() {
  const folders = workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return;
  }

  const rootFolder = folders[0];
  try {
    const pkgUris = await workspace.findFiles(
      new RelativePattern(rootFolder, 'package.json'),
      '**/node_modules/**',
      1,
    );
    const lockUris = await workspace.findFiles(
      new RelativePattern(rootFolder, 'package-lock.json'),
      '**/node_modules/**',
      1,
    );

    const packageJson = pkgUris[0] ? await readJsonUri(pkgUris[0]) : null;
    const lockfile = lockUris[0] ? await readJsonUri(lockUris[0]) : null;

    const sourceFiles = await workspace.findFiles(
      new RelativePattern(rootFolder, '**/*.{js,jsx,ts,tsx,mjs,cjs,vue,svelte}'),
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

    updateProjectAnalysis({
      projectName: pkgResult.name,
      dependencies: pkgResult.dependencies,
      devDependencies: pkgResult.devDependencies,
      unusedDependencies: pkgResult.unusedDependencies,
      duplicates: lockResult.duplicates,
      dependencyTree: lockResult.dependencyTree,
      totalInstalled: lockResult.totalInstalled,
    });
  } catch (e) {
    logger.log(`SnapSize workspace scan error: ${e}`);
  }
}

module.exports = {
  scanWorkspaceProject,
};
