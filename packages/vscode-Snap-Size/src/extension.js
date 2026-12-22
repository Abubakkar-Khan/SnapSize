if (typeof self !== 'undefined') {
  /* global self */
  //hacks for global scope of web worker
  self.setImmediate = self.setImmediate || (fn => setTimeout(fn, 0));
  self.Buffer = self.Buffer || require('buffer').Buffer;
  self.process = require('process/browser');
  self.process.hrtime = require('browser-process-hrtime');
  self.process.stderr = {};
}

const { window, workspace, commands, languages } = require('vscode');
const {
  importCost,
  cleanup,
  Lang,
  detectUnusedImports,
  detectMemoryInefficiencies,
  analyzePythonSource,
} = require('import-cost');
const { calculated, setDecorations, clearDecorations } = require('./decorator');
const { updateFilePackages, updateFileStaticAnalysis } = require('./state');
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

let isActive = true;

function activate(context) {
  try {
    logger.log('starting SnapSize...');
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
        processActiveFile(ev.document);
        if (
          ev.document.fileName.endsWith('package.json') ||
          ev.document.fileName.endsWith('package-lock.json') ||
          ev.document.fileName.endsWith('requirements.txt') ||
          ev.document.fileName.endsWith('pyproject.toml')
        ) {
          scanWorkspaceProject();
        }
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
  cleanup();
  logger.dispose();
  clearDecorations();
  clearAllDiagnostics();
  disposeDiagnostics();
}

let emitters = {};
async function processActiveFile(document) {
  const lang = document && language(document);
  if (isActive && document && lang) {
    const { fileName } = document;
    emitters[fileName]?.removeAllListeners();

    const { timeout } = workspace.getConfiguration('snapsize');
    const config = { concurrent: false, maxCallTime: timeout };
    const text = document.getText();

    // Python files use Python's built-in `ast` module instead of Webpack bundling
    if (lang === Lang.PYTHON) {
      const pyResult = analyzePythonSource(fileName, text);
      updateFileStaticAnalysis(
        fileName,
        pyResult.unusedImports,
        pyResult.memoryWarnings,
      );
      updateFilePackages(fileName, pyResult.imports);
      updateDiagnosticsForFile(
        document,
        pyResult.unusedImports,
        pyResult.memoryWarnings,
        pyResult.imports,
      );
      return;
    }

    // Run fast static AST checks (unused imports & memory inefficiency warnings)
    const unusedImports = detectUnusedImports(fileName, text, lang);
    const memoryWarnings = detectMemoryInefficiencies(fileName, text, lang);
    updateFileStaticAnalysis(fileName, unusedImports, memoryWarnings);
    updateDiagnosticsForFile(document, unusedImports, memoryWarnings, []);

    const emitter = importCost(fileName, text, lang, config);
    emitter.on('error', e => logger.log(`importCost error: ${e}`));
    emitter.on('start', packages => setDecorations(fileName, packages));
    emitter.on('calculated', packageInfo => calculated(fileName, packageInfo));
    emitter.on('done', packages => {
      setDecorations(fileName, packages);
      updateFilePackages(fileName, packages);
      updateDiagnosticsForFile(
        document,
        unusedImports,
        memoryWarnings,
        packages,
      );
    });
    emitter.on('log', log => logger.log(log));
    emitters[fileName] = emitter;
  }
}

function language({ fileName, languageId }) {
  if (languageId === 'Log') {
    return;
  }
  const configuration = workspace.getConfiguration('snapsize');
  const typescriptRegex = new RegExp(
    configuration.typescriptExtensions.join('|'),
  );
  const javascriptRegex = new RegExp(
    configuration.javascriptExtensions.join('|'),
  );
  const vueRegex = new RegExp(configuration.vueExtensions.join('|'));
  const svelteRegex = new RegExp(configuration.svelteExtensions.join('|'));
  const pythonRegex = new RegExp(
    (configuration.pythonExtensions || ['\\.py$']).join('|'),
  );
  if (languageId === 'python' || pythonRegex.test(fileName)) {
    return Lang.PYTHON;
  } else if (languageId === 'svelte' || svelteRegex.test(fileName)) {
    return Lang.SVELTE;
  } else if (languageId === 'vue' || vueRegex.test(fileName)) {
    return Lang.VUE;
  } else if (
    languageId === 'typescript' ||
    languageId === 'typescriptreact' ||
    typescriptRegex.test(fileName)
  ) {
    return Lang.TYPESCRIPT;
  } else if (
    languageId === 'javascript' ||
    languageId === 'javascriptreact' ||
    javascriptRegex.test(fileName)
  ) {
    return Lang.JAVASCRIPT;
  } else {
    return undefined;
  }
}

module.exports = {
  activate,
  deactivate,
};
