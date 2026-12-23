// SnapSize core — source scanner.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.
//
// Walks a JS/TS (or Vue/Svelte script block) source file, collects every
// package-level import, and produces an ImportRecord per finding:
//
//   { file, name, line, probe }
//
// `name`  — the raw module specifier as written in the source.
// `line`  — 1-based source line where the import ends (for inline markers).
// `probe` — a runnable snippet that pulls the same bindings as the original
//           statement. Bundling the probe is what makes size measurement
//           respect tree-shaking: importing one function costs less than
//           importing a whole namespace. Local names are aliased to fixed
//           identifiers and named imports are sorted so equal statements
//           always hash to the same cache entry.

const { parse } = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const t = require('@babel/types');
const { Lang, isJsFamily, isTemplateFamily } = require('./langs.js');

// Local names inside generated probes — obscure enough to never collide
// with real bindings in user code.
const PROBE_DEFAULT = '__snapDefault';
const PROBE_NAMESPACE = '__snapNamespace';
const PROBE_NAMED = '__snapNamed';

// Babel syntax plugins enabled for plain JS (and Flow) sources.
const JS_SYNTAX = [
  'jsx',
  'flow',
  'classProperties',
  'classPrivateProperties',
  'classPrivateMethods',
  'objectRestSpread',
  'optionalChaining',
  'nullishCoalescingOperator',
  'dynamicImport',
  'topLevelAwait',
  ['decorators', { decoratorsBeforeExport: true }],
];

// TypeScript sources additionally get the TS plugin; JSX stays on so .tsx
// and Vue/Svelte script blocks parse cleanly.
const TS_SYNTAX = ['typescript', 'jsx', ...JS_SYNTAX.filter(p => p !== 'flow')];

function parseScript(source, language) {
  const cleanSource =
    typeof source === 'string' && source.charCodeAt(0) === 0xfeff
      ? source.slice(1)
      : source;
  return parse(cleanSource, {
    sourceType: 'module',
    plugins: language === Lang.TYPESCRIPT ? TS_SYNTAX : JS_SYNTAX,
  });
}

// Pulls script blocks out of a Vue/Svelte component and reports line offsets
// so record lines map back onto the real file. Includes both <script> and
// <script setup> blocks when present.
function extractScriptBlocks(source) {
  const blocks = [];
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(source))) {
    const lineOffset = source.slice(0, match.index).split('\n').length - 1;
    blocks.push({ body: match[1] || '', lineOffset });
  }
  if (blocks.length === 0) {
    return [{ body: '', lineOffset: 0 }];
  }
  return blocks;
}

function specifierSource(node) {
  const arg = node.arguments[0];
  if (!arg) {
    return null;
  }
  if (t.isTemplateLiteral(arg)) {
    return arg.quasis[0] ? arg.quasis[0].value.raw : null;
  }
  return typeof arg.value === 'string' ? arg.value : null;
}

// Builds the runnable probe for one `import` declaration.
//
// ES modules allow these shapes (and no others), which the builder maps
// one-to-one:
//   import 'pkg'                                  -> side-effect only
//   import D from 'pkg'                           -> default
//   import * as NS from 'pkg'                     -> namespace
//   import { a, b as c } from 'pkg'               -> named
//   import D, { a } from 'pkg'                    -> default + named
//   import D, * as NS from 'pkg'                  -> default + namespace
function buildProbe({ source, hasDefault, namespace, named }) {
  const bindings = [];
  const refs = [];
  if (hasDefault) {
    bindings.push(PROBE_DEFAULT);
    refs.push(PROBE_DEFAULT);
  }
  if (namespace) {
    bindings.push(`* as ${PROBE_NAMESPACE}`);
    refs.push(PROBE_NAMESPACE);
  }
  const sorted = [...named].sort((a, b) =>
    a.imported < b.imported ? -1 : a.imported > b.imported ? 1 : 0,
  );
  if (sorted.length > 0) {
    const entries = sorted.map(s => `${s.imported} as ${PROBE_NAMED}${s.slot}`);
    bindings.push(`{ ${entries.join(', ')} }`);
    sorted.forEach(s => refs.push(`${PROBE_NAMED}${s.slot}`));
  }
  if (bindings.length === 0) {
    // Bare side-effect import: bundle the whole module namespace so the
    // full cost shows up in the measurement.
    bindings.push(`* as ${PROBE_NAMESPACE}`);
    refs.push(PROBE_NAMESPACE);
  }
  return `import ${bindings.join(
    ', ',
  )} from '${source}';\nconsole.log(${refs.join(', ')});`;
}

function probeForDeclaration(node) {
  const shape = {
    source: node.source.value,
    hasDefault: false,
    namespace: false,
    named: [],
  };
  node.specifiers.forEach((spec, slot) => {
    if (
      t.isImportSpecifier(spec) &&
      (spec.importKind === 'type' || spec.importKind === 'typeof')
    ) {
      return;
    }
    if (t.isImportDefaultSpecifier(spec)) {
      shape.hasDefault = true;
    } else if (t.isImportNamespaceSpecifier(spec)) {
      shape.namespace = true;
    } else if (t.isImportSpecifier(spec)) {
      shape.named.push({
        imported:
          spec.imported.name !== undefined
            ? spec.imported.name
            : spec.imported.value,
        slot,
      });
    }
  });
  return buildProbe(shape);
}

function probeForExportAll(node) {
  // export * from 'pkg' / export * as ns from 'pkg'
  if (node.exported && node.exported.name) {
    return `import * as ${PROBE_NAMESPACE} from '${node.source.value}';\nexport { ${PROBE_NAMESPACE} as ${node.exported.name} };\nconsole.log(${PROBE_NAMESPACE});`;
  }
  return `import * as ${PROBE_NAMESPACE} from '${node.source.value}';\nconsole.log(${PROBE_NAMESPACE});`;
}

function probeForExportNamed(node) {
  // export { a, b as c } from 'pkg'
  const named = (node.specifiers || []).map((spec, slot) => {
    const imported =
      spec.local.name !== undefined ? spec.local.name : spec.local.value;
    return { imported, slot };
  });
  return buildProbe({
    source: node.source.value,
    hasDefault: false,
    namespace: false,
    named,
  });
}

function scanScript(fileName, source, language, lineOffset) {
  const records = [];
  const add = (name, node, probe) => {
    if (!name || typeof name !== 'string') return;
    const loc = node && node.loc && node.loc.end ? node.loc.end.line : 1;
    records.push({
      file: fileName,
      name,
      line: loc + lineOffset,
      probe,
    });
  };

  let ast;
  try {
    ast = parseScript(source, language);
  } catch (_e) {
    return records;
  }

  traverse(ast, {
    ImportDeclaration({ node }) {
      if (node.importKind === 'type') {
        return; // type-only imports vanish at runtime
      }
      add(node.source.value, node, probeForDeclaration(node));
    },
    ExportNamedDeclaration({ node }) {
      if (!node.source || node.exportKind === 'type') return;
      add(node.source.value, node, probeForExportNamed(node));
    },
    ExportAllDeclaration({ node }) {
      if (!node.source || node.exportKind === 'type') return;
      add(node.source.value, node, probeForExportAll(node));
    },
    CallExpression({ node }) {
      if (t.isIdentifier(node.callee, { name: 'require' })) {
        const name = specifierSource(node);
        if (name !== null) {
          add(name, node, `require('${name}');`);
        }
      } else if (node.callee.type === 'Import') {
        const name = specifierSource(node);
        if (name !== null) {
          add(name, node, `import('${name}').then(m => console.log(m));`);
        }
      }
    },
  });
  return records;
}

// Entry point used by the measurement pipeline.
function scanImports(fileName, source, language) {
  if (isTemplateFamily(language)) {
    const blocks = extractScriptBlocks(source);
    return blocks.flatMap(({ body, lineOffset }) =>
      scanScript(fileName, body, Lang.TYPESCRIPT, lineOffset),
    );
  }
  if (isJsFamily(language)) {
    return scanScript(fileName, source, language, 0);
  }
  return [];
}

module.exports = {
  scanImports,
  parseScript,
  extractScriptBlock: source =>
    extractScriptBlocks(source)[0] || { body: '', lineOffset: 0 },
};
