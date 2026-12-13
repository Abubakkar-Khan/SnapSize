const { window, ViewColumn, commands } = require('vscode');
const fileSize = require('filesize');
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

function buildDashboardHtml(webview, summary) {
  const nonce = getNonce();
  const { projectAnalysis } = summary;
  const largestPkg = summary.largestPackages[0];
  const maxPkgSize = largestPkg ? largestPkg.size || 1 : 1;

  const packageBarsHtml =
    summary.largestPackages.length === 0
      ? '<p class="empty">Open a JS/TS file to measure imported package sizes.</p>'
      : summary.largestPackages
          .map(pkg => {
            const pct = Math.max(
              4,
              Math.round(((pkg.size || 0) / maxPkgSize) * 100),
            );
            return `
            <div class="bar-row">
              <div class="bar-label" title="${escapeHtml(pkg.name)}">${escapeHtml(pkg.name)}</div>
              <div class="bar-track">
                <div class="bar-fill" style="width: ${pct}%"></div>
              </div>
              <div class="bar-value">${fmt(pkg.size)} <span class="muted">(gzip: ${fmt(pkg.gzip)})</span></div>
            </div>`;
          })
          .join('');

  const optRowsHtml =
    summary.recommendations.length === 0
      ? '<tr><td colspan="4" class="empty">No optimization opportunities detected yet.</td></tr>'
      : summary.recommendations
          .slice(0, 15)
          .map(rec => {
            const savings = rec.comparison
              ? `~${fmt(rec.comparison.savingsBytes)} (${rec.comparison.savingsPercent}%)`
              : 'Code / Memory';
            return `
            <tr>
              <td><span class="badge badge-${escapeHtml(rec.category)}">${escapeHtml(rec.category)}</span></td>
              <td>${escapeHtml(rec.title)}</td>
              <td>${escapeHtml(savings)}</td>
              <td>
                <button class="btn-sm" data-action="inspect" data-id="${escapeHtml(rec.id)}">Inspect</button>
              </td>
            </tr>`;
          })
          .join('');

  const duplicatesHtml =
    (projectAnalysis.duplicates || []).length === 0
      ? '<p class="empty">No duplicate package versions detected in package-lock.json.</p>'
      : projectAnalysis.duplicates
          .slice(0, 12)
          .map(
            d => `
            <div class="dup-item">
              <strong>${escapeHtml(d.name)}</strong>
              <span class="badge badge-warn">${d.versionCount} versions</span>
              <span class="muted">${d.versions.map(v => `v${escapeHtml(v.version)}`).join(', ')}</span>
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

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SnapSize Resource Dashboard</title>
  <style>
    :root {
      --bg: var(--vscode-editor-background);
      --fg: var(--vscode-editor-foreground);
      --card: var(--vscode-editorWidget-background, rgba(127,127,127,0.08));
      --border: var(--vscode-panel-border, rgba(127,127,127,0.25));
      --accent: var(--vscode-textLink-foreground, #3794ff);
      --muted: var(--vscode-descriptionForeground, #888);
      --warn: #d97706;
      --danger: #d44e40;
      --ok: #7cc36e;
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
      margin-bottom: 20px;
      border-bottom: 1px solid var(--border);
      padding-bottom: 12px;
    }
    .header h1 { margin: 0; font-size: 20px; }
    .subtitle { color: var(--muted); font-size: 12px; }
    .actions { display: flex; gap: 8px; }
    button {
      background: var(--vscode-button-background, #0e639c);
      color: var(--vscode-button-foreground, #fff);
      border: none;
      padding: 6px 12px;
      border-radius: 4px;
      cursor: pointer;
      font-size: 12px;
    }
    button:hover { opacity: 0.9; }
    .btn-sm { padding: 3px 8px; font-size: 11px; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }
    .kpi-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 12px;
    }
    .kpi-label { font-size: 11px; color: var(--muted); text-transform: uppercase; }
    .kpi-value { font-size: 20px; font-weight: 600; margin-top: 4px; }
    .kpi-sub { font-size: 11px; color: var(--muted); margin-top: 2px; }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      margin-bottom: 20px;
    }
    @media (max-width: 850px) { .grid-2 { grid-template-columns: 1fr; } }
    .panel {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 14px;
      margin-bottom: 16px;
    }
    .panel h2 { margin: 0 0 12px 0; font-size: 14px; }
    .bar-row {
      display: grid;
      grid-template-columns: 140px 1fr 140px;
      align-items: center;
      gap: 10px;
      margin-bottom: 8px;
      font-size: 12px;
    }
    .bar-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bar-track {
      height: 10px;
      background: rgba(127,127,127,0.2);
      border-radius: 5px;
      overflow: hidden;
    }
    .bar-fill { height: 100%; background: var(--accent); border-radius: 5px; }
    .bar-value { text-align: right; font-variant-numeric: tabular-nums; }
    .muted { color: var(--muted); font-size: 11px; }
    .empty { color: var(--muted); font-style: italic; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 8px; border-bottom: 1px solid var(--border); }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 10px;
      background: rgba(55,148,255,0.2);
    }
    .badge-warn { background: rgba(217,119,6,0.25); color: #fbbf24; }
    .badge-unused-import { background: rgba(217,119,6,0.2); }
    .badge-memory-inefficiency { background: rgba(212,78,64,0.2); }
    .dup-item {
      display: flex;
      gap: 8px;
      align-items: center;
      padding: 6px 0;
      border-bottom: 1px solid var(--border);
      font-size: 12px;
    }
    #dep-toolbar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 10px;
    }
    .dep-controls {
      display: flex;
      gap: 6px;
      align-items: center;
    }
    .dep-controls input {
      background: var(--bg);
      color: var(--fg);
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 4px 8px;
      font-size: 12px;
      width: 170px;
    }
    .dep-legend {
      display: flex;
      gap: 12px;
      font-size: 11px;
      color: var(--muted);
      align-items: center;
    }
    .dot {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      margin-right: 4px;
    }
    #dep-graph-wrap {
      width: 100%;
      height: 440px;
      border: 1px solid var(--border);
      border-radius: 6px;
      overflow: hidden;
      position: relative;
      background: radial-gradient(circle at center, rgba(56,189,248,0.06), rgba(0,0,0,0.18));
      cursor: grab;
      user-select: none;
    }
    #dep-graph-wrap:active { cursor: grabbing; }
    #dep-node-info {
      margin-top: 10px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: rgba(0,0,0,0.12);
      font-size: 12px;
    }
    .node-card-title { font-weight: 600; font-size: 13px; margin-bottom: 4px; }
    .node-card-meta { color: var(--muted); font-size: 11px; margin-bottom: 6px; }
    .node-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
    .chip {
      background: rgba(55,148,255,0.16);
      border: 1px solid rgba(55,148,255,0.3);
      border-radius: 4px;
      padding: 1px 6px;
      font-size: 11px;
    }
    .disclaimer {
      font-size: 11px;
      color: var(--muted);
      border-top: 1px solid var(--border);
      padding-top: 10px;
      margin-top: 16px;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>SnapSize — Project Resource Dashboard</h1>
      <div class="subtitle">Project: ${escapeHtml(projectAnalysis.projectName)} · Last scanned: ${escapeHtml(projectAnalysis.lastScannedAt || 'not yet')}</div>
    </div>
    <div class="actions">
      <button id="btn-rescan">Rescan Project</button>
      <button id="btn-opt">Open Optimization Panel</button>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Total Analyzed Size</div>
      <div class="kpi-value">${fmt(summary.totalSize)}</div>
      <div class="kpi-sub">Measured (gzip: ${fmt(summary.totalGzip)})</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Largest Package</div>
      <div class="kpi-value">${largestPkg ? escapeHtml(largestPkg.name) : '—'}</div>
      <div class="kpi-sub">${largestPkg ? fmt(largestPkg.size) + ' measured' : 'No packages yet'}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Unused Imports</div>
      <div class="kpi-value">${summary.unusedImports.length}</div>
      <div class="kpi-sub">${(projectAnalysis.unusedDependencies || []).length} unused deps in package.json</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Duplicate Deps</div>
      <div class="kpi-value">${(projectAnalysis.duplicates || []).length}</div>
      <div class="kpi-sub">Multi-version packages in lockfile</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Memory Warnings</div>
      <div class="kpi-value">${summary.memoryWarnings.length}</div>
      <div class="kpi-sub">Static pattern warnings</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Est. Savings</div>
      <div class="kpi-value">~${fmt(summary.potentialSavingsBytes)}</div>
      <div class="kpi-sub">Across ${summary.recommendations.length} opportunities</div>
    </div>
  </div>

  <div class="grid-2">
    <div class="panel">
      <h2>Largest Imported Packages (Measured)</h2>
      ${packageBarsHtml}
    </div>
    <div class="panel">
      <h2>Duplicate Dependencies (package-lock.json)</h2>
      ${duplicatesHtml}
    </div>
  </div>

  <div class="panel">
    <h2>Interactive Dependency Tree <span class="muted">(drag to pan, scroll to zoom, click any node to inspect)</span></h2>
    <div id="dep-toolbar">
      <div class="dep-controls">
        <input id="dep-search" type="text" placeholder="Filter package..." />
        <button class="btn-sm" id="btn-toggle-trans">Hide Transitives</button>
        <button class="btn-sm" id="btn-zoom-in">+</button>
        <button class="btn-sm" id="btn-zoom-out">-</button>
        <button class="btn-sm" id="btn-zoom-reset">Reset</button>
      </div>
      <div class="dep-legend">
        <span><span class="dot" style="background:#38bdf8"></span>Root</span>
        <span><span class="dot" style="background:#34d399"></span>Direct</span>
        <span><span class="dot" style="background:#fbbf24"></span>Transitive</span>
      </div>
    </div>
    <div id="dep-graph-wrap">
      <svg id="dep-graph" width="100%" height="100%" viewBox="0 0 900 440">
        <g id="dep-viewport"></g>
      </svg>
    </div>
    <div id="dep-node-info">Showing ${cappedNodes.length} of ${treeData.nodes.length} resolved packages. Click any node to inspect its dependencies.</div>
  </div>

  <div class="panel">
    <h2>Optimization Opportunities</h2>
    <table>
      <thead>
        <tr><th>Category</th><th>Recommendation</th><th>Est. Savings</th><th>Action</th></tr>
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

    // Render interactive radial SVG dependency graph with pan, zoom, filter & highlight
    const tree = ${serializedTree};
    const svg = document.getElementById('dep-graph');
    const viewport = document.getElementById('dep-viewport');
    const wrap = document.getElementById('dep-graph-wrap');
    const infoEl = document.getElementById('dep-node-info');
    const searchInput = document.getElementById('dep-search');
    const toggleTransBtn = document.getElementById('btn-toggle-trans');

    let showTransitives = true;
    let selectedNodeId = null;
    let panX = 0, panY = 0, scale = 1;
    let isDragging = false, dragStartX = 0, dragStartY = 0;

    function updateTransform() {
      viewport.setAttribute('transform', 'translate(' + panX + ',' + panY + ') scale(' + scale + ')');
    }

    document.getElementById('btn-zoom-in').addEventListener('click', () => {
      scale = Math.min(3, scale * 1.2);
      updateTransform();
    });
    document.getElementById('btn-zoom-out').addEventListener('click', () => {
      scale = Math.max(0.4, scale / 1.2);
      updateTransform();
    });
    document.getElementById('btn-zoom-reset').addEventListener('click', () => {
      panX = 0; panY = 0; scale = 1; selectedNodeId = null;
      updateTransform();
      renderGraph();
    });

    wrap.addEventListener('wheel', e => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.88;
      scale = Math.max(0.4, Math.min(3, scale * factor));
      updateTransform();
    }, { passive: false });

    wrap.addEventListener('mousedown', e => {
      if (e.target.closest && e.target.closest('g[data-node]')) return;
      isDragging = true;
      dragStartX = e.clientX - panX;
      dragStartY = e.clientY - panY;
    });
    window.addEventListener('mousemove', e => {
      if (!isDragging) return;
      panX = e.clientX - dragStartX;
      panY = e.clientY - dragStartY;
      updateTransform();
    });
    window.addEventListener('mouseup', () => { isDragging = false; });

    toggleTransBtn.addEventListener('click', () => {
      showTransitives = !showTransitives;
      toggleTransBtn.textContent = showTransitives ? 'Hide Transitives' : 'Show Transitives';
      renderGraph();
    });
    searchInput.addEventListener('input', () => renderGraph());

    function renderGraph() {
      while (viewport.firstChild) viewport.removeChild(viewport.firstChild);
      if (tree.nodes.length === 0) return;

      const query = (searchInput.value || '').trim().toLowerCase();
      const visibleNodes = tree.nodes.filter(n => showTransitives || n.isRoot || n.isDirect);
      const visibleIds = new Set(visibleNodes.map(n => n.id));
      const visibleEdges = tree.edges.filter(e => visibleIds.has(e.from) && visibleIds.has(e.to));

      const cx = 450, cy = 220;
      const root = visibleNodes.find(n => n.isRoot) || visibleNodes[0];
      const directs = visibleNodes.filter(n => !n.isRoot && n.isDirect);
      const transitives = visibleNodes.filter(n => !n.isRoot && !n.isDirect);

      const positions = new Map();
      const nodeAngles = new Map();
      positions.set(root.id, { x: cx, y: cy });

      const directRadius = transitives.length > 0 ? 125 : 155;
      directs.forEach((n, idx) => {
        const angle = (idx / Math.max(1, directs.length)) * Math.PI * 2 - Math.PI / 2;
        nodeAngles.set(n.id, angle);
        positions.set(n.id, {
          x: cx + Math.cos(angle) * directRadius,
          y: cy + Math.sin(angle) * directRadius,
        });
      });

      // Group transitives near their parent angle or distribute evenly on outer ring
      const transBuckets = new Map();
      transitives.forEach(tNode => {
        const parentEdge = visibleEdges.find(e => e.to === tNode.id && nodeAngles.has(e.from));
        const key = parentEdge ? parentEdge.from : '__other__';
        if (!transBuckets.has(key)) transBuckets.set(key, []);
        transBuckets.get(key).push(tNode);
      });

      let fallbackIdx = 0;
      transBuckets.forEach((list, parentId) => {
        const baseAngle = nodeAngles.has(parentId)
          ? nodeAngles.get(parentId)
          : (fallbackIdx++ / Math.max(1, transitives.length)) * Math.PI * 2;
        const spread = Math.min(0.9, 0.22 * list.length);
        list.forEach((n, i) => {
          const offset = list.length === 1 ? 0 : ((i / (list.length - 1)) - 0.5) * spread;
          const angle = baseAngle + offset;
          const r = 205 + (i % 2) * 28;
          positions.set(n.id, {
            x: cx + Math.cos(angle) * r,
            y: cy + Math.sin(angle) * r,
          });
        });
      });

      const connectedToSelected = new Set();
      if (selectedNodeId) {
        connectedToSelected.add(selectedNodeId);
        visibleEdges.forEach(e => {
          if (e.from === selectedNodeId) connectedToSelected.add(e.to);
          if (e.to === selectedNodeId) connectedToSelected.add(e.from);
        });
      }

      const ns = 'http://www.w3.org/2000/svg';

      // Draw curved edges
      visibleEdges.forEach(e => {
        const p1 = positions.get(e.from);
        const p2 = positions.get(e.to);
        if (!p1 || !p2) return;
        const isHighlighted = selectedNodeId && (e.from === selectedNodeId || e.to === selectedNodeId);
        const isDimmed = selectedNodeId && !isHighlighted;

        const mx = (p1.x + p2.x) / 2 + (cy - (p1.y + p2.y) / 2) * 0.08;
        const my = (p1.y + p2.y) / 2 + ((p1.x + p2.x) / 2 - cx) * 0.08;

        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', 'M ' + p1.x + ' ' + p1.y + ' Q ' + mx + ' ' + my + ' ' + p2.x + ' ' + p2.y);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', isHighlighted ? '#38bdf8' : 'rgba(148,163,184,0.35)');
        path.setAttribute('stroke-width', isHighlighted ? '2' : '1');
        if (isDimmed) path.setAttribute('opacity', '0.18');
        viewport.appendChild(path);
      });

      // Draw nodes
      visibleNodes.forEach(n => {
        const pos = positions.get(n.id);
        if (!pos) return;
        const matchesQuery = !query || n.name.toLowerCase().includes(query);
        const isSelected = selectedNodeId === n.id;
        const isDimmed = (selectedNodeId && !connectedToSelected.has(n.id)) || (query && !matchesQuery);

        const g = document.createElementNS(ns, 'g');
        g.setAttribute('data-node', n.id);
        g.style.cursor = 'pointer';
        if (isDimmed) g.setAttribute('opacity', '0.22');

        const r = n.isRoot ? 18 : n.isDirect ? 11 : 7;
        const fill = n.isRoot ? '#38bdf8' : n.isDirect ? '#34d399' : '#fbbf24';

        if (isSelected) {
          const halo = document.createElementNS(ns, 'circle');
          halo.setAttribute('cx', pos.x);
          halo.setAttribute('cy', pos.y);
          halo.setAttribute('r', r + 6);
          halo.setAttribute('fill', 'none');
          halo.setAttribute('stroke', '#38bdf8');
          halo.setAttribute('stroke-width', '2');
          g.appendChild(halo);
        }

        const circle = document.createElementNS(ns, 'circle');
        circle.setAttribute('cx', pos.x);
        circle.setAttribute('cy', pos.y);
        circle.setAttribute('r', r);
        circle.setAttribute('fill', fill);
        circle.setAttribute('stroke', '#0f172a');
        circle.setAttribute('stroke-width', '2');
        g.appendChild(circle);

        if (n.isRoot || n.isDirect || isSelected || (query && matchesQuery) || visibleNodes.length <= 24) {
          const label = n.name.length > 16 ? n.name.slice(0, 14) + '..' : n.name;
          const text = document.createElementNS(ns, 'text');
          text.setAttribute('x', pos.x);
          text.setAttribute('y', pos.y + r + 13);
          text.setAttribute('text-anchor', 'middle');
          text.setAttribute('font-size', n.isRoot ? '12' : '10');
          text.setAttribute('font-weight', n.isRoot || n.isDirect ? '600' : '400');
          text.setAttribute('fill', 'currentColor');
          text.textContent = label;
          g.appendChild(text);
        }

        g.addEventListener('click', ev => {
          ev.stopPropagation();
          selectedNodeId = selectedNodeId === n.id ? null : n.id;
          renderGraph();

          const depsOut = tree.edges.filter(e => e.from === n.id).map(e => e.to);
          const depsIn = tree.edges.filter(e => e.to === n.id).map(e => e.from);
          const kindLabel = n.isRoot ? 'Project Root' : n.isDirect ? 'Direct Dependency' : 'Transitive Dependency';
          infoEl.innerHTML =
            '<div class="node-card-title">' + n.name + ' @ ' + n.version + '</div>' +
            '<div class="node-card-meta">' + kindLabel + ' · ' + depsOut.length + ' outgoing · ' + depsIn.length + ' incoming</div>' +
            (depsOut.length > 0 ? '<div><strong>Depends on:</strong><div class="node-chips">' + depsOut.slice(0, 12).map(id => '<span class="chip">' + id + '</span>').join('') + '</div></div>' : '') +
            (depsIn.length > 0 ? '<div style="margin-top:6px"><strong>Required by:</strong><div class="node-chips">' + depsIn.slice(0, 12).map(id => '<span class="chip">' + id + '</span>').join('') + '</div></div>' : '');
        });

        viewport.appendChild(g);
      });
    }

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

  const render = () => {
    if (currentPanel) {
      currentPanel.webview.html = buildDashboardHtml(
        currentPanel.webview,
        getSummary(),
      );
    }
  };

  render();
  const sub = onDidUpdate(render);

  currentPanel.webview.onDidReceiveMessage(msg => {
    if (msg.command === 'rescan') {
      commands.executeCommand('snapsize.rescanProject');
    } else if (msg.command === 'openOptimizationPanel') {
      commands.executeCommand('snapsize.openOptimizationPanel', msg.id);
    }
  });

  currentPanel.onDidDispose(() => {
    sub.dispose();
    currentPanel = null;
  });
}

module.exports = {
  openDashboardPanel,
};
