const { window, ViewColumn, commands } = require('vscode');
const fileSize = require('filesize');
const { version: EXTENSION_VERSION } = require('../package.json');
const { getSummary, onDidUpdate } = require('./state');

let currentPanel = null;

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

function getBarColor(bytes) {
  const kb = (bytes || 0) / 1024;
  if (kb >= 100) {
    return '#ef4444';
  }
  if (kb >= 50) {
    return '#d97706';
  }
  return '#10b981';
}

function describeMeasurementError(error) {
  const msg = String((error && error.message) || error || 'unavailable');
  if (/Package not installed|not installed/i.test(msg)) return 'not installed';
  if (/Standard library module/i.test(msg)) return 'stdlib';
  if (/Python runtime not found|python not found/i.test(msg))
    return 'python not found';
  if (/exceeded .* and was abandoned|timeout|timed out/i.test(msg))
    return 'timeout';
  if (/Can't resolve|Module not found/i.test(msg)) return 'resolve failed';
  if (/webpack could not bundle/i.test(msg)) return 'bundle failed';
  return msg.length > 36 ? msg.slice(0, 33) + '...' : msg;
}

function buildDashboardHtml(webview, summary) {
  const nonce = getNonce();
  const { projectAnalysis } = summary;
  const largestPkg = summary.largestPackages[0];
  const maxPkgSize = largestPkg ? largestPkg.size || 1 : 1;

  const packageBarsHtml =
    summary.largestPackages.length === 0
      ? '<div class="empty-state">Open a JS, TS, Vue, or Svelte file to measure imported package sizes.</div>'
      : summary.largestPackages
          .map(pkg => {
            const pending = typeof pkg.size !== 'number';
            const failed =
              !pending && Boolean(pkg.error) && !(Number(pkg.size) > 0);
            const pct =
              pending || failed
                ? 0
                : Math.max(5, Math.round(((pkg.size || 0) / maxPkgSize) * 100));
            const barBg = getBarColor(pkg.size);
            const valueHtml = pending
              ? '<span class="muted">analyzing...</span>'
              : failed
              ? `<span class="pill-size" style="color:#fca5a5" title="${escapeHtml(
                  String((pkg.error && pkg.error.message) || pkg.error),
                )}">${escapeHtml(describeMeasurementError(pkg.error))}</span>`
              : `<span class="pill-size">${fmt(pkg.size)}</span>
                <span class="muted">gzip ${fmt(pkg.gzip)}</span>`;
            return `
            <div class="bar-row">
              <div class="bar-label" title="${escapeHtml(
                pkg.name,
              )}">${escapeHtml(pkg.name)}</div>
              <div class="bar-track">
                <div class="bar-fill" style="width: ${pct}%; background: ${barBg};"></div>
              </div>
              <div class="bar-value">${valueHtml}</div>
            </div>`;
          })
          .join('');

  const optRowsHtml =
    summary.recommendations.length === 0
      ? '<tr><td colspan="4" class="empty-state">No optimization opportunities detected yet.</td></tr>'
      : summary.recommendations
          .slice(0, 15)
          .map(rec => {
            const savings = rec.comparison
              ? `<span class="savings-pill">~${fmt(
                  rec.comparison.savingsBytes,
                )} (${rec.comparison.savingsPercent}%)</span>`
              : '<span class="muted">Code / Memory</span>';
            return `
            <tr>
              <td><span class="badge badge-${escapeHtml(
                rec.category,
              )}">${escapeHtml(rec.category)}</span></td>
              <td class="td-title">${escapeHtml(rec.title)}</td>
              <td>${savings}</td>
              <td style="text-align:right;">
                <button class="btn-ghost" data-action="inspect" data-id="${escapeHtml(
                  rec.id,
                )}">Inspect →</button>
              </td>
            </tr>`;
          })
          .join('');

  const duplicatesHtml =
    (projectAnalysis.duplicates || []).length === 0
      ? '<div class="empty-state">No duplicate package versions detected in package-lock.json.</div>'
      : projectAnalysis.duplicates
          .slice(0, 12)
          .map(
            d => `
            <div class="dup-item">
              <div class="dup-left">
                <span class="dup-name">${escapeHtml(d.name)}</span>
                <span class="badge badge-warn">${d.versionCount} versions</span>
              </div>
              <div class="dup-versions">${d.versions
                .map(
                  v =>
                    `<span class="ver-pill">v${escapeHtml(v.version)}</span>`,
                )
                .join('')}</div>
            </div>`,
          )
          .join('');

  // Prioritize root + direct dependencies first, then transitive dependencies up to 60 nodes
  const treeData = projectAnalysis.dependencyTree || { nodes: [], edges: [] };
  const rootNodes = treeData.nodes.filter(n => n.isRoot);
  const directNodes = treeData.nodes.filter(n => !n.isRoot && n.isDirect);
  const transitiveNodes = treeData.nodes.filter(n => !n.isRoot && !n.isDirect);
  const cappedNodes = [...rootNodes, ...directNodes, ...transitiveNodes].slice(
    0,
    60,
  );
  const nodeIdSet = new Set(cappedNodes.map(n => n.id));
  const cappedEdges = treeData.edges.filter(
    e => nodeIdSet.has(e.from) && nodeIdSet.has(e.to),
  );
  const serializedTree = JSON.stringify({
    nodes: cappedNodes,
    edges: cappedEdges,
    totalNodes: treeData.nodes.length,
  }).replace(/</g, '\\u003c');

  const formattedDate = projectAnalysis.lastScannedAt
    ? new Date(projectAnalysis.lastScannedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'Pending';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SnapSize Resource Dashboard</title>
  <style>
    :root {
      --bg: var(--vscode-editor-background, #0b1120);
      --fg: var(--vscode-editor-foreground, #e2e8f0);
      --surface: var(--vscode-editorWidget-background, rgba(30, 41, 59, 0.55));
      --surface-hover: rgba(148, 163, 184, 0.08);
      --border: var(--vscode-panel-border, rgba(148, 163, 184, 0.18));
      --accent: #38bdf8;
      --accent-2: #a855f7;
      --muted: var(--vscode-descriptionForeground, #94a3b8);
      --ok: #34d399;
      --warn: #fbbf24;
      --danger: #f87171;
      --radius: 10px;
    }
    * { box-sizing: border-box; }
    body {
      font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
      color: var(--fg);
      background: var(--bg);
      padding: 24px 28px;
      margin: 0;
      line-height: 1.5;
    }

    /* Header */
    .hero {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 16px;
      padding: 16px 20px;
      border-radius: var(--radius);
      background: var(--surface);
      border: 1px solid var(--border);
      margin-bottom: 20px;
    }
    .hero-left { display: flex; align-items: center; gap: 14px; }
    .logo-badge {
      width: 38px;
      height: 38px;
      border-radius: 8px;
      background: var(--bg);
      border: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
    }
    .hero h1 { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.01em; }
    .meta-row { display: flex; gap: 8px; align-items: center; margin-top: 4px; font-size: 12px; color: var(--muted); }
    .meta-pill {
      padding: 1px 8px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.12);
      border: 1px solid var(--border);
      font-size: 11px;
      color: var(--fg);
    }
    .actions { display: flex; gap: 8px; }

    button {
      font-family: inherit;
      border: 1px solid transparent;
      padding: 7px 14px;
      border-radius: 7px;
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      transition: all 0.15s ease;
    }
    .btn-primary {
      background: var(--vscode-button-background, #0284c7);
      color: var(--vscode-button-foreground, #fff);
    }
    .btn-primary:hover { filter: brightness(1.1); }
    .btn-secondary {
      background: var(--surface);
      color: var(--fg);
      border-color: var(--border);
    }
    .btn-secondary:hover { background: var(--surface-hover); }
    .btn-ghost {
      background: transparent;
      color: var(--accent);
      border-color: rgba(56, 189, 248, 0.3);
      padding: 4px 10px;
      font-size: 11px;
    }
    .btn-ghost:hover { background: rgba(56, 189, 248, 0.12); }
    .btn-icon {
      background: var(--surface);
      color: var(--fg);
      border: 1px solid var(--border);
      padding: 4px 10px;
      font-size: 12px;
      border-radius: 6px;
    }
    .btn-icon:hover { border-color: var(--accent); color: var(--accent); }

    /* KPI Grid */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
      gap: 12px;
      margin-bottom: 22px;
    }
    .kpi-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-top: 2px solid var(--accent);
      border-radius: var(--radius);
      padding: 14px 16px;
      transition: transform 0.15s ease, border-color 0.15s ease;
    }
    .kpi-card:hover { transform: translateY(-2px); border-color: rgba(56, 189, 248, 0.5); }
    .kpi-card.kpi-ok { border-top-color: var(--ok); }
    .kpi-card.kpi-warn { border-top-color: var(--warn); }
    .kpi-card.kpi-purple { border-top-color: var(--accent-2); }
    .kpi-label { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; font-weight: 600; }
    .kpi-value { font-size: 22px; font-weight: 700; margin-top: 6px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .kpi-sub { font-size: 11px; color: var(--muted); margin-top: 3px; }

    /* Layout Panels */
    .grid-2 {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 16px;
      margin-bottom: 18px;
    }
    @media (max-width: 900px) { .grid-2 { grid-template-columns: 1fr; } }
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 18px 20px;
      margin-bottom: 18px;
    }
    .panel-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 14px;
      gap: 10px;
      flex-wrap: wrap;
    }
    .panel h2 { margin: 0; font-size: 14px; font-weight: 600; letter-spacing: -0.01em; }

    /* Bar Chart */
    .bar-row {
      display: grid;
      grid-template-columns: 130px 1fr 135px;
      align-items: center;
      gap: 12px;
      margin-bottom: 10px;
      font-size: 12px;
    }
    .bar-label { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bar-track {
      height: 9px;
      background: rgba(148, 163, 184, 0.14);
      border-radius: 999px;
      overflow: hidden;
    }
    .bar-fill { height: 100%; border-radius: 999px; transition: width 0.3s ease; }
    .bar-value { text-align: right; font-variant-numeric: tabular-nums; display: flex; justify-content: flex-end; gap: 6px; align-items: baseline; }
    .pill-size { font-weight: 600; }

    /* Duplicates */
    .dup-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      padding: 8px 0;
      border-bottom: 1px solid var(--border);
      font-size: 12px;
    }
    .dup-item:last-child { border-bottom: none; }
    .dup-left { display: flex; align-items: center; gap: 8px; }
    .dup-name { font-weight: 600; }
    .dup-versions { display: flex; gap: 4px; flex-wrap: wrap; }
    .ver-pill {
      padding: 1px 6px;
      border-radius: 4px;
      background: rgba(148, 163, 184, 0.14);
      font-size: 11px;
      color: var(--muted);
    }

    /* Interactive Dependency Graph */
    #dep-toolbar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 12px;
    }
    .dep-controls { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .dep-controls input {
      background: var(--bg);
      color: var(--fg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 12px;
      width: 185px;
      outline: none;
    }
    .dep-controls input:focus { border-color: var(--accent); }
    .dep-legend { display: flex; gap: 14px; font-size: 11px; color: var(--muted); align-items: center; }
    .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 5px; }

    #dep-graph-wrap {
      width: 100%;
      height: 470px;
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow: hidden;
      position: relative;
      background: rgba(15, 23, 42, 0.22);
      cursor: grab;
      user-select: none;
    }
    #dep-graph-wrap:active { cursor: grabbing; }
    .graph-hint {
      position: absolute;
      bottom: 10px;
      right: 12px;
      font-size: 11px;
      color: var(--muted);
      background: rgba(15, 23, 42, 0.78);
      padding: 3px 10px;
      border-radius: 999px;
      border: 1px solid var(--border);
      pointer-events: none;
    }
    #dep-hover-tip {
      position: absolute;
      display: none;
      pointer-events: none;
      z-index: 20;
      padding: 7px 11px;
      border-radius: 8px;
      background: rgba(15, 23, 42, 0.94);
      border: 1px solid rgba(56, 189, 248, 0.45);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      color: #f8fafc;
      font-size: 11px;
      line-height: 1.4;
      white-space: nowrap;
      backdrop-filter: blur(6px);
    }
    .tip-title { font-weight: 700; font-size: 12px; color: #38bdf8; }
    .tip-sub { color: #cbd5e1; font-size: 10px; margin-top: 1px; }

    #dep-node-info {
      margin-top: 12px;
      padding: 12px 14px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: rgba(15, 23, 42, 0.25);
      font-size: 12px;
    }
    .node-card-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
    .node-card-title { font-weight: 700; font-size: 14px; }
    .node-card-meta { color: var(--muted); font-size: 11px; margin-top: 2px; margin-bottom: 8px; }
    .node-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 5px; }
    .chip {
      background: rgba(56, 189, 248, 0.12);
      border: 1px solid rgba(56, 189, 248, 0.3);
      color: var(--fg);
      border-radius: 5px;
      padding: 2px 8px;
      font-size: 11px;
      cursor: pointer;
    }
    .chip:hover { background: rgba(56, 189, 248, 0.25); }

    /* Table */
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { text-align: left; padding: 8px 10px; color: var(--muted); font-weight: 600; font-size: 11px; text-transform: uppercase; border-bottom: 1px solid var(--border); }
    td { padding: 10px; border-bottom: 1px solid var(--border); }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background: var(--surface-hover); }
    .td-title { font-weight: 500; }

    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 600;
      background: rgba(56, 189, 248, 0.18);
      color: #7dd3fc;
    }
    .badge-warn { background: rgba(251, 191, 36, 0.18); color: #fcd34d; }
    .badge-unused-import { background: rgba(251, 191, 36, 0.18); color: #fcd34d; }
    .badge-memory-inefficiency { background: rgba(248, 113, 113, 0.18); color: #fca5a5; }
    .savings-pill { color: var(--ok); font-weight: 600; }
    .muted { color: var(--muted); font-size: 11px; }
    .empty-state { color: var(--muted); font-style: italic; font-size: 12px; padding: 12px 0; }
    .disclaimer {
      font-size: 11px;
      color: var(--muted);
      border-top: 1px solid var(--border);
      padding-top: 12px;
      margin-top: 8px;
    }
  </style>
</head>
<body>
  <div class="hero">
    <div class="hero-left">
      <div class="logo-badge">⚡</div>
      <div>
        <h1>SnapSize — Project Resource Dashboard</h1>
        <div class="meta-row">
          <span class="meta-pill">${escapeHtml(
            projectAnalysis.projectName,
          )}</span>
          <span class="meta-pill">v${escapeHtml(EXTENSION_VERSION)}</span>
          <span>Last scanned: ${escapeHtml(formattedDate)}</span>
        </div>
      </div>
    </div>
    <div class="actions">
      <button class="btn-secondary" id="btn-rescan">↻ Rescan Project</button>
      <button class="btn-primary" id="btn-opt">Optimization Panel</button>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Total Analyzed Size</div>
      <div class="kpi-value">${fmt(summary.totalSize)}</div>
      <div class="kpi-sub">Measured · gzip ${fmt(summary.totalGzip)}</div>
    </div>
    <div class="kpi-card kpi-purple">
      <div class="kpi-label">Largest Package</div>
      <div class="kpi-value" title="${
        largestPkg ? escapeHtml(largestPkg.name) : ''
      }">${largestPkg ? escapeHtml(largestPkg.name) : '—'}</div>
      <div class="kpi-sub">${
        largestPkg ? fmt(largestPkg.size) + ' measured' : 'No packages yet'
      }</div>
    </div>
    <div class="kpi-card kpi-warn">
      <div class="kpi-label">Unused Imports</div>
      <div class="kpi-value">${summary.unusedImports.length}</div>
      <div class="kpi-sub">${
        (projectAnalysis.unusedDependencies || []).length
      } unused deps in package.json</div>
    </div>
    <div class="kpi-card kpi-warn">
      <div class="kpi-label">Duplicate Deps</div>
      <div class="kpi-value">${(projectAnalysis.duplicates || []).length}</div>
      <div class="kpi-sub">Multi-version packages</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Memory Warnings</div>
      <div class="kpi-value">${summary.memoryWarnings.length}</div>
      <div class="kpi-sub">Static AST heuristics</div>
    </div>
    <div class="kpi-card kpi-ok">
      <div class="kpi-label">Est. Potential Savings</div>
      <div class="kpi-value">~${fmt(summary.potentialSavingsBytes)}</div>
      <div class="kpi-sub">${
        summary.recommendations.length
      } optimization(s) · measured only</div>
    </div>
  </div>

  <div class="grid-2">
    <div class="panel">
      <div class="panel-head">
        <h2>Largest Imported Packages <span class="muted">(Measured)</span></h2>
      </div>
      ${packageBarsHtml}
    </div>
    <div class="panel">
      <div class="panel-head">
        <h2>Duplicate Dependencies <span class="muted">(package-lock.json)</span></h2>
      </div>
      ${duplicatesHtml}
    </div>
  </div>

  <div class="panel">
    <div class="panel-head">
      <h2>Interactive Dependency Graph</h2>
      <div class="dep-legend">
        <span><span class="dot" style="background:#38bdf8"></span>Root</span>
        <span><span class="dot" style="background:#34d399"></span>Direct</span>
        <span><span class="dot" style="background:#fbbf24"></span>Transitive</span>
      </div>
    </div>
    <div id="dep-toolbar">
      <div class="dep-controls">
        <input id="dep-search" type="text" placeholder="Search package..." />
        <button class="btn-icon" id="btn-toggle-trans">Hide Transitives</button>
        <button class="btn-icon" id="btn-relayout">Auto-Layout</button>
        <button class="btn-icon" id="btn-zoom-in">+</button>
        <button class="btn-icon" id="btn-zoom-out">−</button>
        <button class="btn-icon" id="btn-zoom-reset">Reset View</button>
      </div>
      <span class="muted">Showing ${cappedNodes.length} of ${
    treeData.nodes.length
  } packages</span>
    </div>
    <div id="dep-graph-wrap">
      <svg id="dep-graph" width="100%" height="100%" viewBox="0 0 920 470">
        <defs>
          <filter id="node-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g id="dep-viewport"></g>
      </svg>
      <div id="dep-hover-tip"></div>
      <div class="graph-hint">Drag nodes to move · Drag background to pan · Scroll to zoom</div>
    </div>
    <div id="dep-node-info">Click or drag any node to inspect its dependencies.</div>
  </div>

  <div class="panel">
    <div class="panel-head">
      <h2>Optimization Opportunities</h2>
    </div>
    <table>
      <thead>
        <tr><th>Category</th><th>Recommendation</th><th>Est. Savings</th><th style="text-align:right;">Action</th></tr>
      </thead>
      <tbody>
        ${optRowsHtml}
      </tbody>
    </table>
  </div>

  <div class="disclaimer">
    <strong>Measurement Note:</strong> Bundle sizes shown for imported packages are <em>measured</em> using SnapSize's Webpack bundler. Potential savings and memory inefficiency warnings are <em>static estimates/heuristics</em>, not exact runtime memory measurements.
  </div>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const savedScroll = (vscode.getState() || {}).scrollY || 0;
    if (savedScroll) {
      requestAnimationFrame(() => window.scrollTo(0, savedScroll));
    }
    window.addEventListener('scroll', () => {
      const state = vscode.getState() || {};
      state.scrollY = window.scrollY;
      vscode.setState(state);
    }, { passive: true });
    document.getElementById('btn-rescan').addEventListener('click', () => {
      vscode.postMessage({ command: 'rescan' });
    });
    document.getElementById('btn-opt').addEventListener('click', () => {
      vscode.postMessage({ command: 'openOptimizationPanel' });
    });
    document.querySelectorAll('button[data-action="inspect"]').forEach(btn => {
      btn.addEventListener('click', () => {
        vscode.postMessage({ command: 'openOptimizationPanel', id: btn.getAttribute('data-id') });
      });
    });

    function esc(s) {
      return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    const tree = ${serializedTree};
    const svg = document.getElementById('dep-graph');
    const viewport = document.getElementById('dep-viewport');
    const wrap = document.getElementById('dep-graph-wrap');
    const tipEl = document.getElementById('dep-hover-tip');
    const infoEl = document.getElementById('dep-node-info');
    const searchInput = document.getElementById('dep-search');
    const toggleTransBtn = document.getElementById('btn-toggle-trans');

    let showTransitives = true;
    let selectedNodeId = null;
    let hoveredNodeId = null;
    let panX = 0, panY = 0, scale = 1;
    let isPanning = false, panStartX = 0, panStartY = 0;
    let draggingNodeId = null, dragMoved = false;

    const positions = new Map();
    const edgeElements = [];
    const nodeElements = new Map();

    function computeInitialPositions() {
      positions.clear();
      if (tree.nodes.length === 0) return;

      const cx = 460, cy = 235;
      const root = tree.nodes.find(n => n.isRoot) || tree.nodes[0];
      const directs = tree.nodes.filter(n => !n.isRoot && n.isDirect);
      const transitives = tree.nodes.filter(n => !n.isRoot && !n.isDirect);

      positions.set(root.id, { x: cx, y: cy });
      const nodeAngles = new Map();
      const directRadius = transitives.length > 0 ? 135 : 165;

      directs.forEach((n, idx) => {
        const angle = (idx / Math.max(1, directs.length)) * Math.PI * 2 - Math.PI / 2;
        nodeAngles.set(n.id, angle);
        positions.set(n.id, {
          x: cx + Math.cos(angle) * directRadius,
          y: cy + Math.sin(angle) * directRadius,
        });
      });

      const transBuckets = new Map();
      transitives.forEach(tNode => {
        const parentEdge = tree.edges.find(e => e.to === tNode.id && nodeAngles.has(e.from));
        const key = parentEdge ? parentEdge.from : '__other__';
        if (!transBuckets.has(key)) transBuckets.set(key, []);
        transBuckets.get(key).push(tNode);
      });

      let fallbackIdx = 0;
      transBuckets.forEach((list, parentId) => {
        const baseAngle = nodeAngles.has(parentId)
          ? nodeAngles.get(parentId)
          : (fallbackIdx++ / Math.max(1, transitives.length)) * Math.PI * 2;
        const spread = Math.min(0.95, 0.24 * list.length);
        list.forEach((n, i) => {
          const offset = list.length === 1 ? 0 : ((i / (list.length - 1)) - 0.5) * spread;
          const angle = baseAngle + offset;
          const r = 215 + (i % 2) * 32;
          positions.set(n.id, {
            x: cx + Math.cos(angle) * r,
            y: cy + Math.sin(angle) * r,
          });
        });
      });
    }

    function clientToSvg(clientX, clientY) {
      const rect = svg.getBoundingClientRect();
      const viewBoxW = 920, viewBoxH = 470;
      const sx = ((clientX - rect.left) / rect.width) * viewBoxW;
      const sy = ((clientY - rect.top) / rect.height) * viewBoxH;
      return {
        x: (sx - panX) / scale,
        y: (sy - panY) / scale,
      };
    }

    function updateTransform() {
      viewport.setAttribute('transform', 'translate(' + panX + ',' + panY + ') scale(' + scale + ')');
    }

    function computeCurveD(p1, p2) {
      const cx = 460, cy = 235;
      const mx = (p1.x + p2.x) / 2 + (cy - (p1.y + p2.y) / 2) * 0.08;
      const my = (p1.y + p2.y) / 2 + ((p1.x + p2.x) / 2 - cx) * 0.08;
      return 'M ' + p1.x + ' ' + p1.y + ' Q ' + mx + ' ' + my + ' ' + p2.x + ' ' + p2.y;
    }

    function updateConnectedEdges(nodeId) {
      edgeElements.forEach(item => {
        if (item.from === nodeId || item.to === nodeId) {
          const p1 = positions.get(item.from);
          const p2 = positions.get(item.to);
          if (p1 && p2) {
            item.el.setAttribute('d', computeCurveD(p1, p2));
          }
        }
      });
    }

    function selectNode(nodeId) {
      selectedNodeId = nodeId;
      renderGraph();
      const n = tree.nodes.find(x => x.id === nodeId);
      if (!n) {
        infoEl.textContent = 'Click or drag any node to inspect its dependencies.';
        return;
      }
      const depsOut = tree.edges.filter(e => e.from === n.id).map(e => e.to);
      const depsIn = tree.edges.filter(e => e.to === n.id).map(e => e.from);
      const kindLabel = n.isRoot ? 'Project Root' : n.isDirect ? 'Direct Dependency' : 'Transitive Dependency';
      infoEl.innerHTML =
        '<div class="node-card-header">' +
          '<div class="node-card-title">' + esc(n.name) + ' <span class="ver-pill">v' + esc(n.version) + '</span></div>' +
          '<span class="badge">' + kindLabel + '</span>' +
        '</div>' +
        '<div class="node-card-meta">' + depsOut.length + ' outgoing dependency(ies) · ' + depsIn.length + ' incoming dependent(s)</div>' +
        (depsOut.length > 0
          ? '<div><strong>Depends on:</strong><div class="node-chips">' +
            depsOut.slice(0, 14).map(id => '<span class="chip" data-jump="' + esc(id) + '">' + esc(id) + '</span>').join('') +
            '</div></div>'
          : '') +
        (depsIn.length > 0
          ? '<div style="margin-top:8px;"><strong>Required by:</strong><div class="node-chips">' +
            depsIn.slice(0, 14).map(id => '<span class="chip" data-jump="' + esc(id) + '">' + esc(id) + '</span>').join('') +
            '</div></div>'
          : '');

      infoEl.querySelectorAll('.chip[data-jump]').forEach(chip => {
        chip.addEventListener('click', () => {
          selectNode(chip.getAttribute('data-jump'));
        });
      });
    }

    function renderGraph() {
      while (viewport.firstChild) viewport.removeChild(viewport.firstChild);
      edgeElements.length = 0;
      nodeElements.clear();
      if (tree.nodes.length === 0) return;

      const query = (searchInput.value || '').trim().toLowerCase();
      const visibleNodes = tree.nodes.filter(n => showTransitives || n.isRoot || n.isDirect);
      const visibleIds = new Set(visibleNodes.map(n => n.id));
      const visibleEdges = tree.edges.filter(e => visibleIds.has(e.from) && visibleIds.has(e.to));

      const focusId = hoveredNodeId || selectedNodeId;
      const connectedToFocus = new Set();
      if (focusId) {
        connectedToFocus.add(focusId);
        visibleEdges.forEach(e => {
          if (e.from === focusId) connectedToFocus.add(e.to);
          if (e.to === focusId) connectedToFocus.add(e.from);
        });
      }

      const ns = 'http://www.w3.org/2000/svg';

      // Subtle concentric radial guide rings
      [135, 215].forEach(radius => {
        const ring = document.createElementNS(ns, 'circle');
        ring.setAttribute('cx', 460);
        ring.setAttribute('cy', 235);
        ring.setAttribute('r', radius);
        ring.setAttribute('fill', 'none');
        ring.setAttribute('stroke', 'rgba(148, 163, 184, 0.10)');
        ring.setAttribute('stroke-dasharray', '4 5');
        ring.setAttribute('stroke-width', '1');
        viewport.appendChild(ring);
      });

      // Edges layer
      visibleEdges.forEach(e => {
        const p1 = positions.get(e.from);
        const p2 = positions.get(e.to);
        if (!p1 || !p2) return;
        const isHighlighted = focusId && (e.from === focusId || e.to === focusId);
        const isDimmed = focusId && !isHighlighted;

        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', computeCurveD(p1, p2));
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', isHighlighted ? '#38bdf8' : 'rgba(148,163,184,0.32)');
        path.setAttribute('stroke-width', isHighlighted ? '2.2' : '1.1');
        if (isDimmed) path.setAttribute('opacity', '0.14');
        viewport.appendChild(path);
        edgeElements.push({ from: e.from, to: e.to, el: path });
      });

      // Nodes layer
      visibleNodes.forEach(n => {
        const pos = positions.get(n.id);
        if (!pos) return;
        const matchesQuery = !query || n.name.toLowerCase().includes(query);
        const isSelected = selectedNodeId === n.id;
        const isDimmed = (focusId && !connectedToFocus.has(n.id)) || (query && !matchesQuery);

        const g = document.createElementNS(ns, 'g');
        g.setAttribute('data-node', n.id);
        g.setAttribute('transform', 'translate(' + pos.x + ',' + pos.y + ')');
        g.style.cursor = 'grab';
        if (isDimmed) g.setAttribute('opacity', '0.20');

        const r = n.isRoot ? 19 : n.isDirect ? 12 : 8;
        const fill = n.isRoot ? '#38bdf8' : n.isDirect ? '#34d399' : '#fbbf24';

        if (n.isRoot || isSelected) {
          const halo = document.createElementNS(ns, 'circle');
          halo.setAttribute('r', r + 6);
          halo.setAttribute('fill', 'none');
          halo.setAttribute('stroke', isSelected ? '#38bdf8' : 'rgba(56,189,248,0.45)');
          halo.setAttribute('stroke-width', '2');
          g.appendChild(halo);
        }

        const circle = document.createElementNS(ns, 'circle');
        circle.setAttribute('r', r);
        circle.setAttribute('fill', fill);
        circle.setAttribute('stroke', '#0f172a');
        circle.setAttribute('stroke-width', '2.2');
        if (n.isRoot || isSelected) circle.setAttribute('filter', 'url(#node-glow)');
        g.appendChild(circle);

        if (n.isRoot || n.isDirect || isSelected || hoveredNodeId === n.id || (query && matchesQuery) || visibleNodes.length <= 24) {
          const label = n.name.length > 16 ? n.name.slice(0, 14) + '..' : n.name;
          const labelW = label.length * 6.2 + 12;
          const pill = document.createElementNS(ns, 'rect');
          pill.setAttribute('x', -labelW / 2);
          pill.setAttribute('y', r + 5);
          pill.setAttribute('width', labelW);
          pill.setAttribute('height', 16);
          pill.setAttribute('rx', 4);
          pill.setAttribute('fill', 'rgba(15, 23, 42, 0.82)');
          pill.setAttribute('stroke', 'rgba(148, 163, 184, 0.25)');
          pill.setAttribute('stroke-width', '0.8');
          g.appendChild(pill);

          const text = document.createElementNS(ns, 'text');
          text.setAttribute('y', r + 16);
          text.setAttribute('text-anchor', 'middle');
          text.setAttribute('font-size', n.isRoot ? '11' : '10');
          text.setAttribute('font-weight', n.isRoot || n.isDirect ? '600' : '400');
          text.setAttribute('fill', '#f1f5f9');
          text.textContent = label;
          g.appendChild(text);
        }

        g.addEventListener('mousedown', ev => {
          ev.stopPropagation();
          draggingNodeId = n.id;
          dragMoved = false;
          g.style.cursor = 'grabbing';
        });

        g.addEventListener('mouseenter', ev => {
          hoveredNodeId = n.id;
          const outC = tree.edges.filter(e => e.from === n.id).length;
          const inC = tree.edges.filter(e => e.to === n.id).length;
          const kind = n.isRoot ? 'Project Root' : n.isDirect ? 'Direct Dependency' : 'Transitive Dependency';
          tipEl.innerHTML =
            '<div class="tip-title">' + esc(n.name) + ' <span style="color:#94a3b8;font-weight:400;">v' + esc(n.version) + '</span></div>' +
            '<div class="tip-sub">' + kind + ' · ' + outC + ' deps · ' + inC + ' parents</div>';
          tipEl.style.display = 'block';
          const rect = wrap.getBoundingClientRect();
          tipEl.style.left = Math.min(rect.width - 180, Math.max(8, ev.clientX - rect.left + 14)) + 'px';
          tipEl.style.top = Math.min(rect.height - 54, Math.max(8, ev.clientY - rect.top - 12)) + 'px';
          if (!draggingNodeId) {
            edgeElements.forEach(item => {
              const hi = item.from === n.id || item.to === n.id;
              item.el.setAttribute('stroke', hi ? '#38bdf8' : 'rgba(148,163,184,0.32)');
              item.el.setAttribute('stroke-width', hi ? '2.2' : '1.1');
              item.el.setAttribute('opacity', hi ? '1' : '0.16');
            });
          }
        });
        g.addEventListener('mousemove', ev => {
          if (tipEl.style.display === 'block') {
            const rect = wrap.getBoundingClientRect();
            tipEl.style.left = Math.min(rect.width - 180, Math.max(8, ev.clientX - rect.left + 14)) + 'px';
            tipEl.style.top = Math.min(rect.height - 54, Math.max(8, ev.clientY - rect.top - 12)) + 'px';
          }
        });
        g.addEventListener('mouseleave', () => {
          if (hoveredNodeId === n.id) {
            hoveredNodeId = null;
          }
          tipEl.style.display = 'none';
          if (!draggingNodeId) {
            const fId = selectedNodeId;
            edgeElements.forEach(item => {
              const hi = fId && (item.from === fId || item.to === fId);
              item.el.setAttribute('stroke', hi ? '#38bdf8' : 'rgba(148,163,184,0.32)');
              item.el.setAttribute('stroke-width', hi ? '2.2' : '1.1');
              item.el.setAttribute('opacity', fId && !hi ? '0.14' : '1');
            });
          }
        });

        g.addEventListener('click', ev => {
          ev.stopPropagation();
          if (dragMoved) return;
          selectNode(selectedNodeId === n.id ? null : n.id);
        });

        viewport.appendChild(g);
        nodeElements.set(n.id, g);
      });
    }

    // Global drag (node move OR canvas pan)
    window.addEventListener('mousemove', ev => {
      if (draggingNodeId) {
        dragMoved = true;
        const pt = clientToSvg(ev.clientX, ev.clientY);
        positions.set(draggingNodeId, pt);
        const gEl = nodeElements.get(draggingNodeId);
        if (gEl) {
          gEl.setAttribute('transform', 'translate(' + pt.x + ',' + pt.y + ')');
        }
        updateConnectedEdges(draggingNodeId);
        return;
      }
      if (isPanning) {
        panX = ev.clientX - panStartX;
        panY = ev.clientY - panStartY;
        updateTransform();
      }
    });

    window.addEventListener('mouseup', () => {
      if (draggingNodeId) {
        const gEl = nodeElements.get(draggingNodeId);
        if (gEl) gEl.style.cursor = 'grab';
        draggingNodeId = null;
      }
      isPanning = false;
    });

    wrap.addEventListener('mousedown', ev => {
      if (ev.target.closest && ev.target.closest('g[data-node]')) return;
      isPanning = true;
      panStartX = ev.clientX - panX;
      panStartY = ev.clientY - panY;
    });

    wrap.addEventListener('wheel', ev => {
      ev.preventDefault();
      const factor = ev.deltaY < 0 ? 1.12 : 0.88;
      scale = Math.max(0.35, Math.min(3.5, scale * factor));
      updateTransform();
    }, { passive: false });

    document.getElementById('btn-zoom-in').addEventListener('click', () => {
      scale = Math.min(3.5, scale * 1.2);
      updateTransform();
    });
    document.getElementById('btn-zoom-out').addEventListener('click', () => {
      scale = Math.max(0.35, scale / 1.2);
      updateTransform();
    });
    document.getElementById('btn-zoom-reset').addEventListener('click', () => {
      panX = 0; panY = 0; scale = 1; selectedNodeId = null; hoveredNodeId = null;
      updateTransform();
      renderGraph();
      infoEl.textContent = 'Click or drag any node to inspect its dependencies.';
    });
    document.getElementById('btn-relayout').addEventListener('click', () => {
      computeInitialPositions();
      renderGraph();
    });
    toggleTransBtn.addEventListener('click', () => {
      showTransitives = !showTransitives;
      toggleTransBtn.textContent = showTransitives ? 'Hide Transitives' : 'Show Transitives';
      renderGraph();
    });
    searchInput.addEventListener('input', () => renderGraph());

    computeInitialPositions();
    renderGraph();
  </script>
</body>
</html>`;
}

function openDashboardPanel() {
  if (currentPanel) {
    currentPanel.reveal(ViewColumn.One);
    currentPanel.webview.html = buildDashboardHtml(
      currentPanel.webview,
      getSummary(),
    );
    return;
  }

  currentPanel = window.createWebviewPanel(
    'snapsizeDashboard',
    'SnapSize: Resource Dashboard',
    ViewColumn.One,
    { enableScripts: true },
  );

  let renderTimer = null;
  const renderNow = () => {
    renderTimer = null;
    if (currentPanel) {
      currentPanel.webview.html = buildDashboardHtml(
        currentPanel.webview,
        getSummary(),
      );
    }
  };
  const render = () => {
    if (renderTimer) {
      return;
    }
    renderTimer = setTimeout(renderNow, 150);
  };

  renderNow();
  const sub = onDidUpdate(render);

  currentPanel.webview.onDidReceiveMessage(msg => {
    if (msg.command === 'rescan') {
      commands.executeCommand('snapsize.rescanProject');
    } else if (msg.command === 'openOptimizationPanel') {
      commands.executeCommand('snapsize.openOptimizationPanel', msg.id);
    }
  });

  currentPanel.onDidDispose(() => {
    if (renderTimer) {
      clearTimeout(renderTimer);
      renderTimer = null;
    }
    sub.dispose();
    currentPanel = null;
  });
}

module.exports = {
  openDashboardPanel,
};
