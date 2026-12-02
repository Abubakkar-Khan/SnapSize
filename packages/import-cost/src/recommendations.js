const { normalizePackageName } = require('./dependency-analyzer.js');

/**
 * Curated database of heavy packages and lighter alternatives.
 * Sizes are in bytes (approximate minified / gzipped baselines for comparison).
 */
const PACKAGE_ALTERNATIVES = {
  moment: {
    alternative: 'dayjs',
    alternativeLabel: 'Day.js (or date-fns)',
    estimatedBeforeSize: 290000,
    estimatedBeforeGzip: 72000,
    estimatedAfterSize: 6500,
    estimatedAfterGzip: 2900,
    whyItMatters:
      'Moment.js is a large legacy library (~290 KB minified) that bundles all locales by default and is not tree-shakeable.',
    solution:
      "Replace 'moment' with 'dayjs' (nearly identical API, ~2.9 KB gzipped) or 'date-fns' for tree-shakeable date utilities.",
    exampleBefore: "import moment from 'moment';\nmoment().format('YYYY-MM-DD');",
    exampleAfter: "import dayjs from 'dayjs';\ndayjs().format('YYYY-MM-DD');",
    quickFixAvailable: false,
  },
  lodash: {
    alternative: 'lodash/<fn> or lodash-es',
    alternativeLabel: 'Cherry-picked lodash/<fn> or lodash-es',
    estimatedBeforeSize: 72000,
    estimatedBeforeGzip: 25000,
    estimatedAfterSize: 4000,
    estimatedAfterGzip: 1500,
    whyItMatters:
      "Importing from the main 'lodash' CommonJS entry point often pulls in the entire utility library (~70 KB minified) when bundlers cannot tree-shake it.",
    solution:
      "Use cherry-picked imports like `import debounce from 'lodash/debounce'`, or switch to 'lodash-es' / native ES6+ methods.",
    exampleBefore: "import { debounce } from 'lodash';",
    exampleAfter: "import debounce from 'lodash/debounce';",
    quickFixAvailable: true,
    fixType: 'cherry-pick-lodash',
  },
  axios: {
    alternative: 'fetch / ky',
    alternativeLabel: 'Native fetch() or ky',
    estimatedBeforeSize: 32000,
    estimatedBeforeGzip: 12000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Axios adds ~12 KB gzipped to your bundle for HTTP requests that modern browsers and Node.js 18+ support natively via fetch().',
    solution:
      'Use the built-in `fetch()` API (0 KB bundle cost), or `ky` (~3 KB gzipped) if you need retries and JSON helpers.',
    exampleBefore: "import axios from 'axios';\nconst { data } = await axios.get('/api/items');",
    exampleAfter: "const res = await fetch('/api/items');\nconst data = await res.json();",
    quickFixAvailable: false,
  },
  jquery: {
    alternative: 'Native DOM APIs',
    alternativeLabel: 'Native DOM APIs (querySelector / fetch)',
    estimatedBeforeSize: 88000,
    estimatedBeforeGzip: 30000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'jQuery adds ~30 KB gzipped for DOM manipulation and AJAX features that are now standard in all modern browsers.',
    solution:
      'Use `document.querySelector()`, `classList`, `addEventListener()`, and `fetch()` directly.',
    exampleBefore: "import $ from 'jquery';\n$('.btn').on('click', handler);",
    exampleAfter: "document.querySelectorAll('.btn').forEach(el => el.addEventListener('click', handler));",
    quickFixAvailable: false,
  },
  underscore: {
    alternative: 'Native ES6+ / lodash-es',
    alternativeLabel: 'Native ES6+ methods',
    estimatedBeforeSize: 20000,
    estimatedBeforeGzip: 7000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Most Underscore utilities (map, filter, find, uniq, assign) are now built into standard JavaScript.',
    solution:
      'Replace Underscore helpers with native Array/Object/Set methods (0 KB).',
    exampleBefore: "import _ from 'underscore';\n_.uniq(items);",
    exampleAfter: '[...new Set(items)];',
    quickFixAvailable: false,
  },
  uuid: {
    alternative: 'crypto.randomUUID()',
    alternativeLabel: 'Native crypto.randomUUID()',
    estimatedBeforeSize: 11000,
    estimatedBeforeGzip: 4200,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Modern browsers and Node.js (v14.17+) provide `crypto.randomUUID()` natively with zero bundle overhead.',
    solution: 'Replace `uuidv4()` with `crypto.randomUUID()`.',
    exampleBefore: "import { v4 as uuidv4 } from 'uuid';\nconst id = uuidv4();",
    exampleAfter: 'const id = crypto.randomUUID();',
    quickFixAvailable: false,
  },
  classnames: {
    alternative: 'clsx',
    alternativeLabel: 'clsx',
    estimatedBeforeSize: 1500,
    estimatedBeforeGzip: 750,
    estimatedAfterSize: 500,
    estimatedAfterGzip: 300,
    whyItMatters:
      '`clsx` is a drop-in replacement for `classnames` that is smaller and faster.',
    solution: "Replace 'classnames' with 'clsx'.",
    exampleBefore: "import classNames from 'classnames';",
    exampleAfter: "import clsx from 'clsx';",
    quickFixAvailable: false,
  },
  chalk: {
    alternative: 'picocolors',
    alternativeLabel: 'picocolors',
    estimatedBeforeSize: 14000,
    estimatedBeforeGzip: 5000,
    estimatedAfterSize: 2600,
    estimatedAfterGzip: 1100,
    whyItMatters:
      '`picocolors` is ~4x smaller than `chalk` with zero dependencies and faster startup.',
    solution: "Replace 'chalk' with 'picocolors' for basic terminal colors.",
    exampleBefore: "import chalk from 'chalk';\nconsole.log(chalk.green('Done'));",
    exampleAfter: "import pc from 'picocolors';\nconsole.log(pc.green('Done'));",
    quickFixAvailable: false,
  },
  'node-fetch': {
    alternative: 'Native fetch()',
    alternativeLabel: 'Built-in fetch() (Node 18+)',
    estimatedBeforeSize: 25000,
    estimatedBeforeGzip: 9000,
    estimatedAfterSize: 0,
    estimatedAfterGzip: 0,
    whyItMatters:
      'Node.js 18+ includes global `fetch()` natively, making `node-fetch` unnecessary.',
    solution: 'Remove `node-fetch` and use the global `fetch()` API.',
    exampleBefore: "import fetch from 'node-fetch';",
    exampleAfter: '// Use global fetch() directly',
    quickFixAvailable: false,
  },
};

function computeBeforeAfter(beforeSize, beforeGzip, afterSize, afterGzip, isBeforeMeasured) {
  const safeBeforeSize = Math.max(0, beforeSize || 0);
  const safeBeforeGzip = Math.max(0, beforeGzip || 0);
  const safeAfterSize = Math.min(safeBeforeSize, Math.max(0, afterSize || 0));
  const safeAfterGzip = Math.min(safeBeforeGzip, Math.max(0, afterGzip || 0));
  const savingsBytes = Math.max(0, safeBeforeSize - safeAfterSize);
  const savingsGzip = Math.max(0, safeBeforeGzip - safeAfterGzip);
  const savingsPercent =
    safeBeforeSize > 0 ? Math.round((savingsBytes / safeBeforeSize) * 100) : 0;

  return {
    beforeSize: safeBeforeSize,
    beforeGzip: safeBeforeGzip,
    afterSize: safeAfterSize,
    afterGzip: safeAfterGzip,
    savingsBytes,
    savingsGzip,
    savingsPercent,
    isBeforeMeasured,
    isAfterEstimated: true,
  };
}

/**
 * Build optimization recommendations from analyzed package sizes, unused imports, and memory warnings.
 */
function getOptimizationRecommendations({
  analyzedPackages = [],
  unusedImports = [],
  memoryWarnings = [],
} = {}) {
  const recommendations = [];

  // 1. Package alternative recommendations
  analyzedPackages.forEach(pkg => {
    const rawName = pkg.name || '';
    const rootName = normalizePackageName(rawName);
    if (!rootName) {
      return;
    }
    // If already cherry-picked (e.g. 'lodash/debounce'), don't recommend cherry-picking again
    if (rootName === 'lodash' && rawName !== 'lodash') {
      return;
    }

    const rule = PACKAGE_ALTERNATIVES[rootName];
    if (!rule) {
      return;
    }

    const isBeforeMeasured = typeof pkg.size === 'number' && pkg.size > 0;
    const beforeSize = isBeforeMeasured ? pkg.size : rule.estimatedBeforeSize;
    const beforeGzip = isBeforeMeasured ? pkg.gzip : rule.estimatedBeforeGzip;

    const comparison = computeBeforeAfter(
      beforeSize,
      beforeGzip,
      rule.estimatedAfterSize,
      rule.estimatedAfterGzip,
      isBeforeMeasured,
    );

    recommendations.push({
      id: `alt:${pkg.fileName || ''}:${pkg.line || 0}:${rawName}`,
      category: 'alternative-package',
      packageName: rawName,
      rootPackageName: rootName,
      alternative: rule.alternativeLabel,
      title: `Replace '${rawName}' with ${rule.alternativeLabel}`,
      problem: `'${rawName}' is a heavy dependency in this file.`,
      whyItMatters: rule.whyItMatters,
      solution: rule.solution,
      exampleBefore: rule.exampleBefore,
      exampleAfter: rule.exampleAfter,
      fileName: pkg.fileName,
      line: pkg.line,
      comparison,
      quickFixAvailable: Boolean(rule.quickFixAvailable),
      fixType: rule.fixType || null,
    });
  });

  // 2. Unused import recommendations
  unusedImports.forEach(unused => {
    const matchedPkg = analyzedPackages.find(
      p => p.fileName === unused.fileName && p.line === unused.importLine,
    );
    const isFullRemoval = unused.totalSpecifiers <= 1;
    const isBeforeMeasured =
      isFullRemoval &&
      matchedPkg &&
      typeof matchedPkg.size === 'number' &&
      matchedPkg.size > 0;

    const comparison = isBeforeMeasured
      ? computeBeforeAfter(matchedPkg.size, matchedPkg.gzip, 0, 0, true)
      : null;

    recommendations.push({
      id: `unused:${unused.fileName || ''}:${unused.line}:${unused.localName}`,
      category: 'unused-import',
      packageName: unused.packageName,
      title: `Remove unused import '${unused.localName}'`,
      problem: unused.message,
      whyItMatters:
        'Unused imports clutter code, slow down TypeScript/bundler parsing, and can prevent dead-code elimination if the module has side effects.',
      solution: `Remove '${unused.localName}' from '${unused.packageName}'.`,
      exampleBefore: `import { ${unused.localName} } from '${unused.packageName}';`,
      exampleAfter: '// Import removed',
      fileName: unused.fileName,
      line: unused.line,
      unusedInfo: unused,
      comparison,
      quickFixAvailable: true,
      fixType: 'remove-unused-import',
    });
  });

  // 3. Memory inefficiency recommendations
  memoryWarnings.forEach(warn => {
    recommendations.push({
      id: warn.id,
      category: 'memory-inefficiency',
      title: warn.title,
      problem: warn.message,
      whyItMatters: warn.whyItMatters,
      solution: warn.suggestion,
      fileName: warn.fileName,
      line: warn.line,
      comparison: null,
      isApproximate: true,
      quickFixAvailable: false,
    });
  });

  return recommendations;
}

module.exports = {
  PACKAGE_ALTERNATIVES,
  getOptimizationRecommendations,
};
