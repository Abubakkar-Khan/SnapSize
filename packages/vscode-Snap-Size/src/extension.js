// SnapSize — VS Code extension entry point.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.
/* global self */

// Minimal globals so the bundled engine can also run inside a web worker
// (web extension builds). Node builds skip this block entirely.
if (typeof self !== 'undefined') {
  self.setImmediate = self.setImmediate || (fn => setTimeout(fn, 0));
  self.global = self;
  self.Buffer = self.Buffer || require('buffer').Buffer;
  self.process = self.process || require('process/browser');
  self.process.hrtime =
    self.process.hrtime || require('browser-process-hrtime');
  self.process.stderr = self.process.stderr || {};
}

const { window, workspace, commands, languages } = require('vscode');
const {
  measureImports,
  shutdown,
  Lang,
  detectUnusedImports,
  detectMemoryInefficiencies,
  analyzePythonSource,
} = require('snap-size');
const { measured, setDecorations, clearDecorations } = require('./decorator');
const {
  updateFilePackages,
  updateFilePackage,
  updateFileStaticAnalysis,
} = require('./state');
const {
  updateDiagnosticsForFile,
  clearAllDiagnostics,
  disposeDiagnostics,
} = require('./diagnostics');
const { SnapSizeCodeActionProvider } = require('./code-actions');
const { ResourceExplorerProvider } = require('./resource-explorer');
const { openDashboardPanel } = require('./dashboard-panel');
const { openOptimizationPanel } = require('./optimization-panel');
const { scanWorkspaceProject } = require('./project-scanner');
const logger = require('./logger');
const { version: EXTENSION_VERSION } = require('../package.json');

let isActive = true;
const pendingTimers = new Map();

function scheduleProcessActiveFile(document, delayMs = 450) {
  if (!document || !document.fileName) return;
  const key = document.fileName;
  const existing = pendingTimers.get(key);
  if (existing) clearTimeout(existing);
  pendingTimers.set(
    key,
    setTimeout(() => {
      pendingTimers.delete(key);
      processActiveFile(document);
    }, delayMs),
  );
}

function activate(context) {
  try {
    logger.log(`starting SnapSize v${EXTENSION_VERSION}...`);
    const resourceExplorer = new ResourceExplorerProvider();

    context.subscriptions.push(
      window.registerTreeDataProvider(
        'snapsizeResourceExplorer',
        resourceExplorer,
      ),
      languages.registerCodeActionsProvider(
        [
          { language: 'javascript' },
          { language: 'javascriptreact' },
          { language: 'typescript' },
          { language: 'typescriptreact' },
          { language: 'vue' },
          { language: 'svelte' },
          { language: 'python' },
        ],
        new SnapSizeCodeActionProvider(),
      ),
      commands.registerCommand('snapsize.toggle', () => {
        isActive = !isActive;
        if (isActive) {
          processActiveFile(window.activeTextEditor?.document);
        } else {
          deactivate();
        }
      }),
      commands.registerCommand('snapsize.openDashboard', () => {
        openDashboardPanel();
      }),
      commands.registerCommand('snapsize.openOptimizationPanel', filter => {
        openOptimizationPanel(filter);
      }),
      commands.registerCommand('snapsize.rescanProject', async () => {
        await scanWorkspaceProject();
        resourceExplorer.refresh();
      }),
      workspace.onDidChangeTextDocument(ev => {
        // Live updates while typing (debounced to avoid heavy re-bundling on every keystroke)
        scheduleProcessActiveFile(ev.document, 450);
        if (
          ev.document.fileName.endsWith('package.json') ||
          ev.document.fileName.endsWith('package-lock.json') ||
          ev.document.fileName.endsWith('requirements.txt') ||
          ev.document.fileName.endsWith('pyproject.toml')
        ) {
          scanWorkspaceProject();
        }
      }),
      workspace.onDidSaveTextDocument(doc => {
        processActiveFile(doc);
      }),
      window.onDidChangeActiveTextEditor(ev => processActiveFile(ev?.document)),
    );

    processActiveFile(window.activeTextEditor?.document);
    scanWorkspaceProject();
  } catch (e) {
    logger.log('wrapping error: ' + e);
  }
  return { logger };
}

function deactivate() {
  pendingTimers.forEach(timer => clearTimeout(timer));
  pendingTimers.clear();
  shutdown();
  logger.dispose();
  clearDecorations();
  clearAllDiagnostics();
  disposeDiagnostics();
}

// One live measurement job per file; restarting analysis for a file
// detaches the previous job first.
const jobs = {};

async function processActiveFile(document) {
  const lang = document && detectLanguage(document);
  if (isActive && document && lang) {
    const { fileName } = document;
    jobs[fileName]?.removeAllListeners();

    const { timeout } = workspace.getConfiguration('snapsize');
    const options = { concurrency: 4, timeoutMs: timeout };
    const text = document.getText();
    // True only when the source still contains something that looks like a
    // real bare-package import. Used to avoid clearing previous markers on a
    // temporarily broken parse while still clearing when all package imports
    // were removed (e.g. only relative/local imports remain).
    const hasImportLike =
      /(?:import\s+(?:[^'"]*?\s+from\s+)?|export\s+[^;]*?\s+from\s+|require\s*\(\s*|import\s*\(\s*)['"](?!\.|\/|~|#|@\/)[^'"]+['"]/.test(
        text,
      );

    // Fast static checks first: unused imports and memory warnings.
    const pythonResult =
      lang === Lang.PYTHON ? analyzePythonSource(fileName, text) : null;
    const unusedImports =
      lang === Lang.PYTHON
        ? (pythonResult && pythonResult.unusedImports) || []
        : detectUnusedImports(fileName, text, lang);
    const memoryWarnings =
      lang === Lang.PYTHON
        ? (pythonResult && pythonResult.memoryWarnings) || []
        : detectMemoryInefficiencies(fileName, text, lang);
    updateFileStaticAnalysis(fileName, unusedImports, memoryWarnings);
    updateDiagnosticsForFile(document, unusedImports, memoryWarnings, []);

    const job = measureImports(fileName, text, lang, options);
    job.on('failed', e => logger.log(`measurement failed: ${e}`));
    job.on('scanned', packages => {
      // While typing, incomplete syntax can produce a temporary empty parse.
      // Keep previous markers in that case to avoid flicker.
      if ((!packages || packages.length === 0) && hasImportLike) {
        return;
      }
      setDecorations(fileName, packages);
      // Show discovered imports immediately (useful while typing/before sizes resolve).
      updateFilePackages(fileName, packages);
    });
    job.on('measured', packageInfo => {
      measured(fileName, packageInfo);
      // Update live so the dashboard reflects each package as it finishes.
      updateFilePackage(fileName, packageInfo);
    });
    job.on('complete', packages => {
      if ((!packages || packages.length === 0) && hasImportLike) {
        return;
      }
      setDecorations(fileName, packages);
      updateFilePackages(fileName, packages);
      updateDiagnosticsForFile(
        document,
        unusedImports,
        memoryWarnings,
        packages,
      );
    });
    job.on('trace', note => logger.log(note));
    jobs[fileName] = job;
  }
}

// Editor languageId first, then user-configured file-extension patterns.
function detectLanguage({ fileName, languageId }) {
  if (languageId === 'Log') {
    return undefined;
  }
  const configuration = workspace.getConfiguration('snapsize');
  const matches = key =>
    new RegExp((configuration[key] || []).join('|')).test(fileName);

  if (languageId === 'python' || matches('pythonExtensions')) {
    return Lang.PYTHON;
  }
  if (languageId === 'svelte' || matches('svelteExtensions')) {
    return Lang.SVELTE;
  }
  if (languageId === 'vue' || matches('vueExtensions')) {
    return Lang.VUE;
  }
  if (
    languageId === 'typescript' ||
    languageId === 'typescriptreact' ||
    matches('typescriptExtensions')
  ) {
    return Lang.TYPESCRIPT;
  }
  if (
    languageId === 'javascript' ||
    languageId === 'javascriptreact' ||
    matches('javascriptExtensions')
  ) {
    return Lang.JAVASCRIPT;
  }
  return undefined;
}

module.exports = {
  activate,
  deactivate,
};
