// SnapSize core — analysis facade.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.
//
// Thin, stable entry point shared by the static analyzers (unused-import
// detection, memory warnings) and the measurement pipeline. Python files
// are routed to the Python analyzer, which talks to Python's own `ast`
// module instead of Babel.

const { analyzePythonSource } = require('./python-ast-bridge.js');
const {
  scanImports,
  parseScript,
  extractScriptBlock,
} = require('./scanner.js');
const { Lang, isJsFamily, isTemplateFamily } = require('./langs.js');

function getPackages(fileName, source, language) {
  if (language === Lang.PYTHON) {
    return analyzePythonSource(fileName, source).imports;
  }
  return scanImports(fileName, source, language);
}

// Returns { ast, lineOffset } for the JS family and component templates,
// or null for languages the Babel-based analyzers cannot read.
function parseSource(source, language) {
  if (isTemplateFamily(language)) {
    // Prefer the script block that actually contains import/export code.
    const blocks =
      typeof extractScriptBlock === 'function'
        ? [extractScriptBlock(source)] // compat (wrapper returns first block)
        : [];
    // Try to detect script setup/second block via regex when wrapper only returns first.
    const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    const all = [];
    while ((match = re.exec(source))) {
      const lineOffset = source.slice(0, match.index).split('\n').length - 1;
      all.push({ body: match[1] || '', lineOffset });
    }
    const candidates = all.length > 0 ? all : blocks;
    const picked = candidates.find(b =>
      /\b(import|require|export)\b/.test(b.body),
    ) ||
      candidates[0] || { body: '', lineOffset: 0 };
    return {
      ast: parseScript(picked.body, Lang.TYPESCRIPT),
      lineOffset: picked.lineOffset,
    };
  }
  if (isJsFamily(language)) {
    return { ast: parseScript(source, language), lineOffset: 0 };
  }
  return null;
}

module.exports = { getPackages, parseSource };
