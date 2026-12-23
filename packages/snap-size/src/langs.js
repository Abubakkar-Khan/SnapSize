// SnapSize core — language registry.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.
//
// Every language the engine can analyze, grouped into families so the
// scanner can decide how to preprocess a source file before parsing it.

const Lang = Object.freeze({
  JAVASCRIPT: 'javascript',
  TYPESCRIPT: 'typescript',
  VUE: 'vue',
  SVELTE: 'svelte',
  PYTHON: 'python',
});

// Languages parsed directly by the JS scanner.
const JS_FAMILY = Object.freeze([Lang.JAVASCRIPT, Lang.TYPESCRIPT]);

// Component formats whose logic lives inside a <script> block.
const TEMPLATE_FAMILY = Object.freeze([Lang.VUE, Lang.SVELTE]);

function isJsFamily(language) {
  return JS_FAMILY.includes(language);
}

function isTemplateFamily(language) {
  return TEMPLATE_FAMILY.includes(language);
}

module.exports = {
  Lang,
  JS_FAMILY,
  TEMPLATE_FAMILY,
  isJsFamily,
  isTemplateFamily,
};
