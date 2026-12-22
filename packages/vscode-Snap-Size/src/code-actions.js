const {
  CodeAction,
  CodeActionKind,
  WorkspaceEdit,
  Range,
  Position,
  Uri,
  workspace,
} = require('vscode');

function buildRemoveUnusedEdit(document, unused) {
  const edit = new WorkspaceEdit();
  if (!unused) {
    return null;
  }

  if (unused.totalSpecifiers <= 1) {
    const startLine = Math.max(0, (unused.importLine || unused.line || 1) - 1);
    const endLine = Math.max(
      startLine,
      (unused.importEndLine || unused.importLine || unused.line || 1) - 1,
    );
    const lineCount = document.lineCount;
    const range =
      endLine + 1 < lineCount
        ? new Range(new Position(startLine, 0), new Position(endLine + 1, 0))
        : new Range(
            new Position(startLine, 0),
            document.lineAt(endLine).range.end,
          );
    edit.delete(document.uri, range);
    return edit;
  }

  // Multiple specifiers: remove the specific identifier and surrounding comma
  if (typeof unused.start === 'number' && typeof unused.end === 'number') {
    const text = document.getText();
    let startOffset = unused.start;
    let endOffset = unused.end;

    // Expand to consume trailing comma + whitespace, or leading comma + whitespace
    const after = text.slice(endOffset);
    const trailingMatch = after.match(/^\s*,/);
    if (trailingMatch) {
      endOffset += trailingMatch[0].length;
    } else {
      const before = text.slice(0, startOffset);
      const leadingMatch = before.match(/,\s*$/);
      if (leadingMatch) {
        startOffset -= leadingMatch[0].length;
      }
    }

    const range = new Range(
      document.positionAt(startOffset),
      document.positionAt(endOffset),
    );
    edit.delete(document.uri, range);
    return edit;
  }

  // Fallback for multi-specifier lines without byte offsets (e.g. Python `from x import a, b`)
  const zeroLine = Math.max(0, (unused.line || 1) - 1);
  if (zeroLine < document.lineCount && unused.localName) {
    const line = document.lineAt(zeroLine);
    const nameEsc = unused.localName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const updated = line.text
      .replace(new RegExp(`\\b${nameEsc}\\s*,\\s*`), '')
      .replace(new RegExp(`,\\s*\\b${nameEsc}\\b`), '');
    if (updated !== line.text) {
      edit.replace(document.uri, line.range, updated);
      return edit;
    }
  }

  return null;
}

function buildLodashCherryPickEdit(document, lineNumber) {
  const zeroLine = Math.max(0, (lineNumber || 1) - 1);
  if (zeroLine >= document.lineCount) {
    return null;
  }
  const line = document.lineAt(zeroLine);
  const match = line.text.match(
    /^\s*import\s+\{([^}]+)\}\s+from\s+['"]lodash['"]\s*;?/,
  );
  if (!match) {
    return null;
  }
  const specifiers = match[1]
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  if (specifiers.length === 0) {
    return null;
  }

  const replacement = specifiers
    .map(spec => {
      const asMatch = spec.match(/^(\w+)\s+as\s+(\w+)$/);
      const imported = asMatch ? asMatch[1] : spec;
      const local = asMatch ? asMatch[2] : spec;
      return `import ${local} from 'lodash/${imported}';`;
    })
    .join('\n');

  const edit = new WorkspaceEdit();
  edit.replace(document.uri, line.range, replacement);
  return edit;
}

class SnapSizeCodeActionProvider {
  provideCodeActions(document, _range, context) {
    const actions = [];

    const snapsizeDiags = context.diagnostics.filter(
      d => d.source === 'SnapSize',
    );
    if (snapsizeDiags.length === 0) {
      return actions;
    }

    snapsizeDiags.forEach(diag => {
      const data = diag._snapsizeData;
      if (diag.code === 'snapsize-unused-import' && data && data.data) {
        const edit = buildRemoveUnusedEdit(document, data.data);
        if (edit) {
          const action = new CodeAction(
            `SnapSize: Remove unused '${data.data.localName}'`,
            CodeActionKind.QuickFix,
          );
          action.edit = edit;
          action.diagnostics = [diag];
          action.isPreferred = true;
          actions.push(action);
        }
      }

      if (
        diag.code === 'snapsize-heavy-package' &&
        data &&
        data.data &&
        data.data.name === 'lodash'
      ) {
        const edit = buildLodashCherryPickEdit(document, data.data.line);
        if (edit) {
          const action = new CodeAction(
            'SnapSize: Convert to cherry-picked lodash/<fn> imports',
            CodeActionKind.QuickFix,
          );
          action.edit = edit;
          action.diagnostics = [diag];
          action.isPreferred = true;
          actions.push(action);
        }
      }

      const inspectAction = new CodeAction(
        'SnapSize: Open Optimization Panel',
        CodeActionKind.QuickFix,
      );
      inspectAction.command = {
        command: 'snapsize.openOptimizationPanel',
        title: 'Open SnapSize Optimization Panel',
        arguments: [data ? data.kind : null],
      };
      inspectAction.diagnostics = [diag];
      actions.push(inspectAction);
    });

    return actions;
  }
}

async function applyFixForRecommendation(rec) {
  if (!rec || !rec.fileName) {
    return false;
  }
  const uri = Uri.file(rec.fileName);
  const document = await workspace.openTextDocument(uri);
  let edit = null;

  if (rec.fixType === 'remove-unused-import' && rec.unusedInfo) {
    edit = buildRemoveUnusedEdit(document, rec.unusedInfo);
  } else if (rec.fixType === 'cherry-pick-lodash' && rec.line) {
    edit = buildLodashCherryPickEdit(document, rec.line);
  }

  if (!edit) {
    return false;
  }
  const applied = await workspace.applyEdit(edit);
  if (applied) {
    await document.save();
  }
  return applied;
}

module.exports = {
  SnapSizeCodeActionProvider,
  applyFixForRecommendation,
};
