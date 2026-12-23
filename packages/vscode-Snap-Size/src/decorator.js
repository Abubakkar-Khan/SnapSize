// SnapSize - inline size decorations.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.
//
// Keeps one pending size entry per (file, line) and repaints the visible
// editors after a short settle delay, so bursts of measurements only cause
// one repaint.

const { workspace, window, Range, Position } = require('vscode');
const fileSize = require('filesize');
const logger = require('./logger');

// fileName -> Map<line, packageInfo>
const linesByFile = new Map();
const decorationType = window.createTextEditorDecorationType({});
const repaintDelayMs = 10;
const pendingRepaints = new Set();
let repaintTimer;

function setDecorations(fileName, packages) {
  const byLine = new Map();
  (packages || []).forEach(packageInfo =>
    byLine.set(packageInfo.line, packageInfo),
  );
  linesByFile.set(fileName, byLine);
  scheduleRepaint(fileName);
}

function measured(fileName, packageInfo) {
  if (packageInfo.error) {
    logger.log(
      `measurement problem on ${fileName}:${packageInfo.line} (${packageInfo.name}): ` +
        describeError(packageInfo.error),
    );
  } else {
    logger.log(
      `measured ${fileName}:${packageInfo.line} -> ${JSON.stringify(
        packageInfo,
      )}`,
    );
  }
  const byLine = linesByFile.get(fileName) || new Map();
  byLine.set(packageInfo.line, packageInfo);
  linesByFile.set(fileName, byLine);
  scheduleRepaint(fileName);
}

function describeError(error) {
  if (Array.isArray(error)) {
    return error.map(err => err?.message || JSON.stringify(err)).join('; ');
  }
  return String(error?.message || error);
}

function shortErrorReason(error) {
  const msg = String((error && error.message) || error || 'unknown error');
  if (/Package not installed|not installed/i.test(msg))
    return 'not installed (run npm/pip install)';
  if (/Standard library module/i.test(msg)) return 'stdlib (no bundle size)';
  if (/Python runtime not found/i.test(msg)) return 'python not found';
  if (/exceeded .* and was abandoned|timed?\s*out|timeout/i.test(msg))
    return 'timeout';
  if (/Can't resolve|Module not found/i.test(msg)) return 'resolve failed';
  if (/webpack could not bundle/i.test(msg)) return 'bundle failed';
  return msg.length > 70 ? msg.slice(0, 67) + '...' : msg;
}

function markerText(configuration, packageInfo) {
  const marker = value => ({
    after: {
      contentText: value,
      margin: `0 0 0 ${configuration.margin}rem`,
      fontStyle: configuration.fontStyle,
    },
  });
  if (!packageInfo || packageInfo.size === undefined) {
    return marker('SnapSize: analyzing...');
  }
  if (packageInfo.error && !(Number(packageInfo.size) > 0)) {
    return marker(`SnapSize: ${shortErrorReason(packageInfo.error)}`);
  }
  const size = fileSize(packageInfo.size || 0, { unix: true });
  const gzip = fileSize(packageInfo.gzip || 0, { unix: true });
  const mode = configuration.bundleSizeDecoration;
  if (mode === 'minified') {
    return marker(`SnapSize: ${size}`);
  }
  if (mode === 'gzipped' || mode === 'compressed') {
    return marker(`SnapSize: ${gzip}`);
  }
  return marker(`SnapSize: ${size} (gzip: ${gzip})`);
}

function markerColor(configuration, packageInfo) {
  const pick = (shared, dark, light) => ({
    dark: { after: { color: shared || dark } },
    light: { after: { color: shared || light } },
  });
  const basis =
    (configuration.bundleSizeColoring === 'minified'
      ? packageInfo?.size
      : packageInfo?.gzip) || 0;
  if (packageInfo?.error && !(Number(packageInfo?.size) > 0)) {
    return pick(
      configuration.largePackageColor,
      configuration.largePackageDarkColor,
      configuration.largePackageLightColor,
    );
  }
  const sizeInKB = basis / 1024;
  if (sizeInKB < configuration.smallPackageSize) {
    return pick(
      configuration.smallPackageColor,
      configuration.smallPackageDarkColor,
      configuration.smallPackageLightColor,
    );
  }
  if (sizeInKB < configuration.mediumPackageSize) {
    return pick(
      configuration.mediumPackageColor,
      configuration.mediumPackageDarkColor,
      configuration.mediumPackageLightColor,
    );
  }
  return pick(
    configuration.largePackageColor,
    configuration.largePackageDarkColor,
    configuration.largePackageLightColor,
  );
}

function buildMarker(line, packageInfo) {
  return {
    renderOptions: {
      ...markerColor(workspace.getConfiguration('snapsize'), packageInfo),
      ...markerText(workspace.getConfiguration('snapsize'), packageInfo),
    },
    range: new Range(
      new Position(line - 1, 1024),
      new Position(line - 1, 1024),
    ),
  };
}

function scheduleRepaint(fileName) {
  pendingRepaints.add(fileName);
  clearTimeout(repaintTimer);
  repaintTimer = setTimeout(() => {
    const files = [...pendingRepaints];
    pendingRepaints.clear();
    files.forEach(repaint);
  }, repaintDelayMs);
}

function repaint(fileName) {
  const byLine = linesByFile.get(fileName);
  if (!byLine) {
    return;
  }
  const configuration = workspace.getConfiguration('snapsize');
  const markers = [];
  byLine.forEach((packageInfo, line) => {
    if (packageInfo.size === undefined) {
      if (configuration.showCalculatingDecoration) {
        markers.push(buildMarker(line, packageInfo));
      }
    } else if (packageInfo.size > 0 || packageInfo.error) {
      markers.push(buildMarker(line, packageInfo));
    }
  });

  window.visibleTextEditors
    .filter(editor => editor.document.fileName === fileName)
    .forEach(editor => {
      editor.setDecorations(decorationType, markers);
    });
}

function clearDecorations() {
  window.visibleTextEditors.forEach(editor => {
    editor.setDecorations(decorationType, []);
  });
}

module.exports = {
  setDecorations,
  measured,
  clearDecorations,
};
