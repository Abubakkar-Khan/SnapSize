const traverse = require('@babel/traverse').default;
const t = require('@babel/types');
const { parseSource } = require('./parser.js');
const { Lang } = require('./langs.js');
const { analyzePythonSource } = require('./python-ast-bridge.js');

const LOOP_TYPES = new Set([
  'ForStatement',
  'WhileStatement',
  'DoWhileStatement',
  'ForInStatement',
  'ForOfStatement',
]);

const ITERATION_METHODS = new Set(['forEach', 'map', 'filter', 'reduce']);

function isInsideLoop(path) {
  let curr = path.parentPath;
  while (curr) {
    if (LOOP_TYPES.has(curr.node.type)) {
      return true;
    }
    if (
      (t.isFunctionExpression(curr.node) ||
        t.isArrowFunctionExpression(curr.node)) &&
      curr.parentPath &&
      t.isCallExpression(curr.parentPath.node) &&
      t.isMemberExpression(curr.parentPath.node.callee) &&
      t.isIdentifier(curr.parentPath.node.callee.property) &&
      ITERATION_METHODS.has(curr.parentPath.node.callee.property.name)
    ) {
      return curr.parentPath.node.callee.property.name;
    }
    // Stop at function boundaries that are not iteration callbacks
    if (
      t.isFunctionDeclaration(curr.node) ||
      t.isFunctionExpression(curr.node) ||
      t.isArrowFunctionExpression(curr.node)
    ) {
      return false;
    }
    curr = curr.parentPath;
  }
  return false;
}

function getReduceAccumulatorName(path) {
  let curr = path.parentPath;
  while (curr) {
    if (
      (t.isFunctionExpression(curr.node) ||
        t.isArrowFunctionExpression(curr.node)) &&
      curr.parentPath &&
      t.isCallExpression(curr.parentPath.node) &&
      t.isMemberExpression(curr.parentPath.node.callee) &&
      t.isIdentifier(curr.parentPath.node.callee.property, {
        name: 'reduce',
      }) &&
      curr.node.params.length > 0 &&
      t.isIdentifier(curr.node.params[0])
    ) {
      return curr.node.params[0].name;
    }
    if (
      t.isFunctionDeclaration(curr.node) ||
      t.isFunctionExpression(curr.node) ||
      t.isArrowFunctionExpression(curr.node)
    ) {
      return null;
    }
    curr = curr.parentPath;
  }
  return null;
}

function makeWarning(
  node,
  lineOffset,
  fileName,
  { ruleId, title, message, whyItMatters, suggestion },
) {
  return {
    id: `${ruleId}:${fileName}:${node.loc.start.line + lineOffset}:${node.loc.start.column}`,
    ruleId,
    title,
    message,
    whyItMatters,
    suggestion,
    severity: 'warning',
    isApproximate: true,
    fileName,
    line: node.loc.start.line + lineOffset,
    column: node.loc.start.column,
    endLine: node.loc.end.line + lineOffset,
    endColumn: node.loc.end.column,
  };
}

/**
 * Detect potentially inefficient memory-allocation patterns in JS/TS/Vue/Svelte source.
 * These are static heuristic warnings, not exact runtime memory measurements.
 */
function detectMemoryInefficiencies(fileName, source, language) {
  if (!source) {
    return [];
  }
  if (language === Lang.PYTHON) {
    return analyzePythonSource(fileName, source).memoryWarnings;
  }

  let parsed;
  try {
    parsed = parseSource(source, language);
  } catch (e) {
    return [];
  }
  if (!parsed || !parsed.ast) {
    return [];
  }

  const { ast, lineOffset } = parsed;
  const warnings = [];
  const reportedLocations = new Set();

  function addWarning(node, details) {
    if (!node.loc) {
      return;
    }
    const key = `${details.ruleId}:${node.loc.start.line}:${node.loc.start.column}`;
    if (reportedLocations.has(key)) {
      return;
    }
    reportedLocations.add(key);
    warnings.push(makeWarning(node, lineOffset, fileName, details));
  }

  traverse(ast, {
    ArrayExpression(path) {
      const { node } = path;
      // Check spread-in-reduce first: [...acc, item]
      const accName = getReduceAccumulatorName(path);
      if (
        accName &&
        node.elements.some(
          el =>
            t.isSpreadElement(el) &&
            t.isIdentifier(el.argument, { name: accName }),
        )
      ) {
        addWarning(node, {
          ruleId: 'spread-in-reduce',
          title: 'Spread on accumulator inside .reduce()',
          message: `Potential O(n²) array copy: spreading accumulator '${accName}' inside .reduce().`,
          whyItMatters:
            'Spreading the accumulator creates a brand-new array and copies all previous elements on every iteration, leading to O(n²) allocations and extra GC pressure on large arrays.',
          suggestion: `Mutate the local accumulator with '${accName}.push(...)' and return '${accName}', or use '.map()' / '.filter()' instead.`,
        });
        return;
      }

      // Check array copy via spread [...arr] inside loop
      const loopCtx = isInsideLoop(path);
      if (
        loopCtx &&
        node.elements.some(el => t.isSpreadElement(el)) &&
        loopCtx !== 'map'
      ) {
        addWarning(node, {
          ruleId: 'repeated-array-copy',
          title: 'Repeated array copy inside loop',
          message:
            'Potential repeated array copying via spread syntax inside a loop.',
          whyItMatters:
            'Copying an array on every loop iteration allocates temporary arrays proportional to the array size × iteration count.',
          suggestion:
            'Hoist invariant array copies outside the loop or reuse a pre-allocated array.',
        });
        return;
      }

      // Check redundant spread of literal: [...[1, 2]]
      if (
        node.elements.length === 1 &&
        t.isSpreadElement(node.elements[0]) &&
        t.isArrayExpression(node.elements[0].argument)
      ) {
        addWarning(node, {
          ruleId: 'unnecessary-spread',
          title: 'Unnecessary array spread',
          message: 'Unnecessary spread of an inline array literal.',
          whyItMatters:
            'Wrapping an array literal in [...[...]] creates an extra intermediate array allocation.',
          suggestion: 'Use the inner array literal directly.',
        });
        return;
      }

      // Check repeated array literal creation inside imperative loop / forEach
      if (loopCtx === true || loopCtx === 'forEach') {
        // Skip empty destructuring or for-of target
        if (t.isForOfStatement(path.parent) || t.isForInStatement(path.parent)) {
          return;
        }
        addWarning(node, {
          ruleId: 'array-in-loop',
          title: 'Array allocation inside loop',
          message:
            'Potential repeated array allocation inside a loop or .forEach() callback.',
          whyItMatters:
            'Creating new arrays on every iteration increases heap allocations and garbage collection pauses in hot loops.',
          suggestion:
            'If the array contents are constant or reusable, hoist the array outside the loop or clear and reuse a single array.',
        });
      }
    },

    ObjectExpression(path) {
      const { node } = path;
      const accName = getReduceAccumulatorName(path);
      if (
        accName &&
        node.properties.some(
          prop =>
            t.isSpreadElement(prop) &&
            t.isIdentifier(prop.argument, { name: accName }),
        )
      ) {
        addWarning(node, {
          ruleId: 'spread-in-reduce',
          title: 'Object spread on accumulator inside .reduce()',
          message: `Potential O(n²) object copy: spreading accumulator '${accName}' inside .reduce().`,
          whyItMatters:
            'Copying all properties of the accumulator object on every iteration scales quadratically with the number of keys.',
          suggestion: `Assign properties directly onto '${accName}' inside .reduce() and return '${accName}'.`,
        });
        return;
      }

      if (
        node.properties.length === 1 &&
        t.isSpreadElement(node.properties[0]) &&
        t.isObjectExpression(node.properties[0].argument)
      ) {
        addWarning(node, {
          ruleId: 'unnecessary-spread',
          title: 'Unnecessary object spread',
          message: 'Unnecessary spread of an inline object literal.',
          whyItMatters:
            'Spreading a freshly created object literal allocates an extra intermediate object.',
          suggestion: 'Use the object literal directly.',
        });
        return;
      }

      const loopCtx = isInsideLoop(path);
      if (loopCtx === true || loopCtx === 'forEach') {
        addWarning(node, {
          ruleId: 'object-in-loop',
          title: 'Object allocation inside loop',
          message:
            'Potential repeated object allocation inside a loop or .forEach() callback.',
          whyItMatters:
            'Allocating temporary objects on every iteration can create unnecessary GC pressure in performance-sensitive loops.',
          suggestion:
            'If the object is constant or used as temporary scratch state, hoist or reuse it outside the loop.',
        });
      }
    },

    NewExpression(path) {
      const { node } = path;
      const loopCtx = isInsideLoop(path);
      if (loopCtx !== true && loopCtx !== 'forEach') {
        return;
      }
      if (!t.isIdentifier(node.callee)) {
        return;
      }
      const ctor = node.callee.name;
      if (ctor === 'Array') {
        addWarning(node, {
          ruleId: 'array-in-loop',
          title: 'new Array() inside loop',
          message: 'Repeated `new Array()` allocation inside a loop.',
          whyItMatters:
            'Allocating a new Array instance every iteration increases memory churn.',
          suggestion:
            'Allocate the array once outside the loop and reuse or reset it.',
        });
      } else if (ctor === 'Object' || ctor === 'Map' || ctor === 'Set') {
        addWarning(node, {
          ruleId: 'object-in-loop',
          title: `new ${ctor}() inside loop`,
          message: `Repeated \`new ${ctor}()\` allocation inside a loop.`,
          whyItMatters: `Constructing a new ${ctor} on every iteration increases heap allocations.`,
          suggestion: `Consider hoisting \`new ${ctor}()\` outside the loop and calling \`.clear()\` if it is temporary.`,
        });
      }
    },

    CallExpression(path) {
      const { node } = path;
      const loopCtx = isInsideLoop(path);
      if (loopCtx !== true && loopCtx !== 'forEach') {
        return;
      }
      if (
        t.isMemberExpression(node.callee) &&
        t.isIdentifier(node.callee.property) &&
        (node.callee.property.name === 'slice' ||
          node.callee.property.name === 'concat')
      ) {
        addWarning(node, {
          ruleId: 'repeated-array-copy',
          title: `Repeated .${node.callee.property.name}() inside loop`,
          message: `Potential repeated array copy via .${node.callee.property.name}() inside a loop.`,
          whyItMatters:
            'Calling .slice() or .concat() inside a loop allocates a new array copy on every iteration.',
          suggestion:
            'Move invariant array copies outside the loop or mutate a single pre-allocated array.',
        });
      }
    },
  });

  return warnings;
}

module.exports = {
  detectMemoryInefficiencies,
};
