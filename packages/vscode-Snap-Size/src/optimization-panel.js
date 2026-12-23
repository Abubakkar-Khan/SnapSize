const {
  window,
  ViewColumn,
  Uri,
  Range,
  Position,
  commands,
} = require('vscode');
const fileSize = require('filesize');
const { getSummary, onDidUpdate } = require('./state');
const { applyFixForRecommendation } = require('./code-actions');
const logger = require('./logger');

let currentPanel = null;
let currentFilter = null;

function getNonce() {
  const chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let text = '';
  for (let i = 0; i < 32; i++) {
    text += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return text;
}

function fmt(bytes) {
  if (typeof bytes !== 'number' || bytes <= 0) {
    return '0 B';
  }
  return fileSize(bytes, { unix: true });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderComparison(comp) {
  if (!comp) {
    return '';
  }
  const afterPct =
    comp.beforeSize > 0
      ? Math.round((comp.afterSize / comp.beforeSize) * 100)
      : 0;

  return `
    <div class="compare-box">
      <div class="compare-title">Before vs. After Bundle Size Comparison</div>
      <div class="compare-row">
        <span>Before (${
          comp.isBeforeMeasured ? 'measured' : 'estimated'
        })</span>
        <div class="bar-track"><div class="bar-fill before" style="width: 100%"></div></div>
        <span>${fmt(comp.beforeSize)} <span class="muted">(gzip: ${fmt(
    comp.beforeGzip,
  )})</span></span>
      </div>
      <div class="compare-row">
        <span>After (estimated)</span>
        <div class="bar-track"><div class="bar-fill after" style="width: ${Math.max(
          2,
          afterPct,
        )}%"></div></div>
        <span>${fmt(comp.afterSize)} <span class="muted">(gzip: ${fmt(
    comp.afterGzip,
  )})</span></span>
      </div>
      <div class="savings">Estimated Reduction: <strong>~${fmt(
        comp.savingsBytes,
      )} (${comp.savingsPercent}%)</strong></div>
    </div>
  `;
}

function buildOptimizationHtml(recommendations, filter) {
  const nonce = getNonce();
  let items = recommendations;
  if (filter) {
    const exact = recommendations.filter(r => r.id === filter);
    if (exact.length > 0) {
      items = exact;
    } else {
      const byCat = recommendations.filter(r => r.category === filter);
      if (byCat.length > 0) {
        items = byCat;
      }
    }
  }

  const cardsHtml =
    items.length === 0
      ? '<div class="empty">No optimization issues found for the current selection.</div>'
      : items
          .map(
            rec => `
        <div class="card">
          <div class="card-header">
            <div>
              <span class="badge">${escapeHtml(rec.category)}</span>
              ${
                rec.isApproximate
                  ? '<span class="badge badge-warn">static heuristic</span>'
                  : ''
              }
              <h3>${escapeHtml(rec.title)}</h3>
            </div>
            <div class="card-actions">
              ${
                rec.fileName
                  ? `<button class="btn-secondary" data-action="goto" data-id="${escapeHtml(
                      rec.id,
                    )}">Go to Line ${rec.line || 1}</button>`
                  : ''
              }
              ${
                rec.quickFixAvailable
                  ? `<button class="btn-primary" data-action="fix" data-id="${escapeHtml(
                      rec.id,
                    )}">Apply Safe Fix</button>`
                  : ''
              }
            </div>
          </div>

          <div class="section">
            <strong>Problem:</strong> ${escapeHtml(rec.problem)}
          </div>
          <div class="section">
            <strong>Why It Matters:</strong> ${escapeHtml(rec.whyItMatters)}
          </div>
          <div class="section">
            <strong>Suggested Solution:</strong> ${escapeHtml(rec.solution)}
          </div>

          ${
            rec.exampleBefore && rec.exampleAfter
              ? `<div class="code-grid">
                  <div><div class="code-label">Before</div><pre>${escapeHtml(
                    rec.exampleBefore,
                  )}</pre></div>
                  <div><div class="code-label">After</div><pre>${escapeHtml(
                    rec.exampleAfter,
                  )}</pre></div>
                </div>`
              : ''
          }

          ${renderComparison(rec.comparison)}
        </div>
      `,
          )
          .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SnapSize Optimization Panel</title>
  <style>
    :root {
      --bg: var(--vscode-editor-background);
      --fg: var(--vscode-editor-foreground);
      --card: var(--vscode-editorWidget-background, rgba(127,127,127,0.08));
      --border: var(--vscode-panel-border, rgba(127,127,127,0.25));
      --muted: var(--vscode-descriptionForeground, #888);
    }
    body {
      font-family: var(--vscode-font-family, system-ui, sans-serif);
      color: var(--fg);
      background: var(--bg);
      padding: 20px;
      margin: 0;
      line-height: 1.5;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid var(--border);
      padding-bottom: 12px;
      margin-bottom: 18px;
    }
    .header h1 { margin: 0; font-size: 18px; }
    button {
      border: none;
      padding: 6px 12px;
      border-radius: 4px;
      cursor: pointer;
      font-size: 12px;
    }
    .btn-primary {
      background: var(--vscode-button-background, #0e639c);
      color: var(--vscode-button-foreground, #fff);
    }
    .btn-secondary {
      background: rgba(127,127,127,0.2);
      color: var(--fg);
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 16px;
      margin-bottom: 16px;
    }
    .card-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 10px;
    }
    .card-header h3 { margin: 6px 0 0 0; font-size: 15px; }
    .card-actions { display: flex; gap: 8px; flex-shrink: 0; }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 10px;
      background: rgba(55,148,255,0.2);
    }
    .badge-warn { background: rgba(217,119,6,0.25); color: #fbbf24; margin-left: 4px; }
    .section { margin-bottom: 8px; font-size: 13px; }
    .code-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin: 10px 0;
    }
    .code-label { font-size: 11px; color: var(--muted); margin-bottom: 4px; }
    pre {
      margin: 0;
      padding: 8px;
      background: rgba(0,0,0,0.2);
      border-radius: 4px;
      font-size: 11px;
      overflow-x: auto;
    }
    .compare-box {
      margin-top: 12px;
      padding: 10px;
      border: 1px solid var(--border);
      border-radius: 4px;
      font-size: 12px;
    }
    .compare-title { font-weight: 600; margin-bottom: 8px; }
    .compare-row {
      display: grid;
      grid-template-columns: 150px 1fr 140px;
      align-items: center;
      gap: 10px;
      margin-bottom: 6px;
    }
    .bar-track {
      height: 10px;
      background: rgba(127,127,127,0.2);
      border-radius: 5px;
      overflow: hidden;
    }
    .bar-fill.before { height: 100%; background: #d44e40; }
    .bar-fill.after { height: 100%; background: #7cc36e; }
    .savings { margin-top: 6px; color: #7cc36e; }
    .muted { color: var(--muted); font-size: 11px; }
    .empty { color: var(--muted); font-style: italic; }
  </style>
</head>
<body>
  <div class="header">
    <h1>SnapSize — Optimization Panel</h1>
    <div>
      ${
        filter
          ? '<button class="btn-secondary" id="btn-show-all">Show All (' +
            recommendations.length +
            ')</button>'
          : ''
      }
    </div>
  </div>
  ${cardsHtml}
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const showAllBtn = document.getElementById('btn-show-all');
    if (showAllBtn) {
      showAllBtn.addEventListener('click', () => vscode.postMessage({ command: 'showAll' }));
    }
    document.querySelectorAll('button[data-action="fix"]').forEach(btn => {
      btn.addEventListener('click', () => {
        vscode.postMessage({ command: 'applyFix', id: btn.getAttribute('data-id') });
      });
    });
    document.querySelectorAll('button[data-action="goto"]').forEach(btn => {
      btn.addEventListener('click', () => {
        vscode.postMessage({ command: 'goto', id: btn.getAttribute('data-id') });
      });
    });
  </script>
</body>
</html>`;
}

function openOptimizationPanel(filter = null) {
  currentFilter = filter;
  if (currentPanel) {
    currentPanel.reveal(ViewColumn.Beside);
    currentPanel.webview.html = buildOptimizationHtml(
      getSummary().recommendations,
      currentFilter,
    );
    return;
  }

  currentPanel = window.createWebviewPanel(
    'snapsizeOptimization',
    'SnapSize: Optimization Panel',
    ViewColumn.Beside,
    { enableScripts: true },
  );

  const render = () => {
    if (currentPanel) {
      currentPanel.webview.html = buildOptimizationHtml(
        getSummary().recommendations,
        currentFilter,
      );
    }
  };

  render();
  const sub = onDidUpdate(render);

  currentPanel.webview.onDidReceiveMessage(async msg => {
    const recs = getSummary().recommendations;
    if (msg.command === 'showAll') {
      currentFilter = null;
      render();
    } else if (msg.command === 'applyFix') {
      const rec = recs.find(r => r.id === msg.id);
      if (rec) {
        const ok = await applyFixForRecommendation(rec);
        if (ok) {
          logger.log(`Applied fix: ${rec.title}`);
          commands.executeCommand('snapsize.rescanProject');
        } else {
          logger.log('Could not automatically apply this fix.');
        }
      }
    } else if (msg.command === 'goto') {
      const rec = recs.find(r => r.id === msg.id);
      if (rec && rec.fileName) {
        const line = Math.max(0, (rec.line || 1) - 1);
        commands.executeCommand('vscode.open', Uri.file(rec.fileName), {
          selection: new Range(new Position(line, 0), new Position(line, 0)),
        });
      }
    }
  });

  currentPanel.onDidDispose(() => {
    sub.dispose();
    currentPanel = null;
  });
}

module.exports = {
  openOptimizationPanel,
};
