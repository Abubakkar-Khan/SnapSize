const {
  languages,
  Diagnostic,
  DiagnosticSeverity,
  DiagnosticTag,
  Range,
  Position,
  Uri,
} = require('vscode');
const { normalizePackageName, PACKAGE_ALTERNATIVES } = require('snap-size');

const diagnosticCollection = languages.createDiagnosticCollection('snapsize');

function updateDiagnosticsForFile(
  documentOrFileName,
  unusedImports = [],
  memoryWarnings = [],
  analyzedPackages = [],
) {
  const uri =
    typeof documentOrFileName === 'string'
      ? Uri.file(documentOrFileName)
      : documentOrFileName.uri;

  const diagnostics = [];

  unusedImports.forEach(unused => {
    const startLine = Math.max(0, (unused.line || 1) - 1);
    const startCol = Math.max(0, unused.column || 0);
    const endLine = Math.max(
      startLine,
      (unused.endLine || unused.line || 1) - 1,
    );
    const endCol = Math.max(startCol + 1, unused.endColumn || startCol + 10);

    const diag = new Diagnostic(
      new Range(
        new Position(startLine, startCol),
        new Position(endLine, endCol),
      ),
      `SnapSize: ${unused.message}`,
      DiagnosticSeverity.Warning,
    );
    diag.source = 'SnapSize';
    diag.code = 'snapsize-unused-import';
    diag.tags = [DiagnosticTag.Unnecessary];
    diag._snapsizeData = { kind: 'unused-import', data: unused };
    diagnostics.push(diag);
  });

  memoryWarnings.forEach(warn => {
    const startLine = Math.max(0, (warn.line || 1) - 1);
    const startCol = Math.max(0, warn.column || 0);
    const endLine = Math.max(startLine, (warn.endLine || warn.line || 1) - 1);
    const endCol = Math.max(startCol + 1, warn.endColumn || startCol + 10);

    const diag = new Diagnostic(
      new Range(
        new Position(startLine, startCol),
        new Position(endLine, endCol),
      ),
      `SnapSize (Memory): ${warn.message}`,
      DiagnosticSeverity.Warning,
    );
    diag.source = 'SnapSize';
    diag.code = 'snapsize-memory-warning';
    diag._snapsizeData = { kind: 'memory-warning', data: warn };
    diagnostics.push(diag);
  });

  analyzedPackages.forEach(pkg => {
    const rootName = normalizePackageName(pkg.name);
    if (!rootName || (rootName === 'lodash' && pkg.name !== 'lodash')) {
      return;
    }
    const rule = PACKAGE_ALTERNATIVES[rootName];
    if (!rule) {
      return;
    }
    const line = Math.max(0, (pkg.line || 1) - 1);
    const diag = new Diagnostic(
      new Range(new Position(line, 0), new Position(line, 120)),
      `SnapSize: '${pkg.name}' can be optimized — consider ${rule.alternativeLabel}.`,
      DiagnosticSeverity.Information,
    );
    diag.source = 'SnapSize';
    diag.code = 'snapsize-heavy-package';
    diag._snapsizeData = { kind: 'alternative-package', data: pkg, rule };
    diagnostics.push(diag);
  });

  diagnosticCollection.set(uri, diagnostics);
}

function clearAllDiagnostics() {
  diagnosticCollection.clear();
}

function disposeDiagnostics() {
  diagnosticCollection.dispose();
}

module.exports = {
  updateDiagnosticsForFile,
  clearAllDiagnostics,
  disposeDiagnostics,
};
