const traverse = require('@babel/traverse').default;
const t = require('@babel/types');
const { parseSource } = require('./parser.js');
const { Lang } = require('./langs.js');
const { analyzePythonSource } = require('./python-ast-bridge.js');

/**
 * Collects identifier names referenced in TypeScript type nodes or JSX elements,
 * since Babel's scope tracker does not always count TS type references as bindings.
 */
function collectExtraReferences(ast) {
  const referencedNames = new Set();
  let hasJSX = false;

  traverse(ast, {
    JSXElement() {
      hasJSX = true;
    },
    JSXFragment() {
      hasJSX = true;
    },
    JSXOpeningElement({ node }) {
      hasJSX = true;
      if (t.isJSXIdentifier(node.name)) {
        referencedNames.add(node.name.name);
      } else if (t.isJSXMemberExpression(node.name)) {
        let obj = node.name.object;
        while (t.isJSXMemberExpression(obj)) {
          obj = obj.object;
        }
        if (t.isJSXIdentifier(obj)) {
          referencedNames.add(obj.name);
        }
      }
    },
    TSTypeReference({ node }) {
      if (t.isIdentifier(node.typeName)) {
        referencedNames.add(node.typeName.name);
      } else if (t.isTSQualifiedName(node.typeName)) {
        let left = node.typeName.left;
        while (t.isTSQualifiedName(left)) {
          left = left.left;
        }
        if (t.isIdentifier(left)) {
          referencedNames.add(left.name);
        }
      }
    },
    TSTypeQuery({ node }) {
      if (t.isIdentifier(node.exprName)) {
        referencedNames.add(node.exprName.name);
      } else if (t.isTSQualifiedName(node.exprName)) {
        let left = node.exprName.left;
        while (t.isTSQualifiedName(left)) {
          left = left.left;
        }
        if (t.isIdentifier(left)) {
          referencedNames.add(left.name);
        }
      }
    },
    TSExpressionWithTypeArguments({ node }) {
      if (t.isIdentifier(node.expression)) {
        referencedNames.add(node.expression.name);
      }
    },
    ExportSpecifier({ node }) {
      if (t.isIdentifier(node.local)) {
        referencedNames.add(node.local.name);
      }
    },
    ExportDefaultDeclaration({ node }) {
      if (t.isIdentifier(node.declaration)) {
        referencedNames.add(node.declaration.name);
      }
    },
  });

  return { referencedNames, hasJSX };
}

function isBindingUsed(path, localName, extraRefs) {
  const binding = path.scope.getBinding(localName);
  if (binding && binding.referenced) {
    return true;
  }
  if (extraRefs.referencedNames.has(localName)) {
    return true;
  }
  if (extraRefs.hasJSX && localName === 'React') {
    return true;
  }
  return false;
}

/**
 * Detect unused ES module imports and CommonJS require bindings in JS/TS/Vue/Svelte source.
 */
function detectUnusedImports(fileName, source, language) {
  if (!source) {
    return [];
  }
  if (language === Lang.PYTHON) {
    return analyzePythonSource(fileName, source).unusedImports;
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
  const extraRefs = collectExtraReferences(ast);
  const unused = [];

  traverse(ast, {
    ImportDeclaration(path) {
      const { node } = path;
      if (!node.specifiers || node.specifiers.length === 0) {
        return; // Side-effect import, e.g. import './styles.css'
      }

      const packageName = node.source.value;
      const totalSpecifiers = node.specifiers.length;

      node.specifiers.forEach(specifier => {
        const localName = specifier.local && specifier.local.name;
        if (!localName) {
          return;
        }
        if (isBindingUsed(path, localName, extraRefs)) {
          return;
        }

        let specifierType = 'named';
        let importedName = localName;
        if (t.isImportDefaultSpecifier(specifier)) {
          specifierType = 'default';
        } else if (t.isImportNamespaceSpecifier(specifier)) {
          specifierType = 'namespace';
        } else if (t.isImportSpecifier(specifier) && specifier.imported) {
          importedName = specifier.imported.name || specifier.imported.value;
        }

        const loc = specifier.loc || node.loc;
        unused.push({
          fileName,
          packageName,
          localName,
          importedName,
          specifierType,
          totalSpecifiers,
          line: loc.start.line + lineOffset,
          column: loc.start.column,
          endLine: loc.end.line + lineOffset,
          endColumn: loc.end.column,
          start: specifier.start,
          end: specifier.end,
          importStart: node.start,
          importEnd: node.end,
          importLine: node.loc.start.line + lineOffset,
          importEndLine: node.loc.end.line + lineOffset,
          message: `Unused import '${localName}' from '${packageName}'`,
        });
      });
    },

    VariableDeclarator(path) {
      const { node } = path;
      if (
        !node.init ||
        !t.isCallExpression(node.init) ||
        node.init.callee.name !== 'require' ||
        !node.init.arguments ||
        node.init.arguments.length === 0
      ) {
        return;
      }
      const arg = node.init.arguments[0];
      const packageName = t.isStringLiteral(arg)
        ? arg.value
        : t.isTemplateLiteral(arg) && arg.quasis.length === 1
          ? arg.quasis[0].value.raw
          : null;
      if (!packageName) {
        return;
      }

      const declStmt = path.parentPath && path.parentPath.node;
      const stmtStart = declStmt ? declStmt.start : node.start;
      const stmtEnd = declStmt ? declStmt.end : node.end;
      const stmtLine = (declStmt ? declStmt.loc : node.loc).start.line;
      const stmtEndLine = (declStmt ? declStmt.loc : node.loc).end.line;

      if (t.isIdentifier(node.id)) {
        const localName = node.id.name;
        if (!isBindingUsed(path, localName, extraRefs)) {
          unused.push({
            fileName,
            packageName,
            localName,
            importedName: localName,
            specifierType: 'require',
            totalSpecifiers: 1,
            line: node.id.loc.start.line + lineOffset,
            column: node.id.loc.start.column,
            endLine: node.id.loc.end.line + lineOffset,
            endColumn: node.id.loc.end.column,
            start: node.id.start,
            end: node.id.end,
            importStart: stmtStart,
            importEnd: stmtEnd,
            importLine: stmtLine + lineOffset,
            importEndLine: stmtEndLine + lineOffset,
            message: `Unused require '${localName}' from '${packageName}'`,
          });
        }
      } else if (t.isObjectPattern(node.id)) {
        const props = node.id.properties.filter(p => t.isObjectProperty(p));
        props.forEach(prop => {
          const localName = t.isIdentifier(prop.value) ? prop.value.name : null;
          if (!localName || isBindingUsed(path, localName, extraRefs)) {
            return;
          }
          unused.push({
            fileName,
            packageName,
            localName,
            importedName: t.isIdentifier(prop.key) ? prop.key.name : localName,
            specifierType: 'require-destructured',
            totalSpecifiers: props.length,
            line: prop.loc.start.line + lineOffset,
            column: prop.loc.start.column,
            endLine: prop.loc.end.line + lineOffset,
            endColumn: prop.loc.end.column,
            start: prop.start,
            end: prop.end,
            importStart: stmtStart,
            importEnd: stmtEnd,
            importLine: stmtLine + lineOffset,
            importEndLine: stmtEndLine + lineOffset,
            message: `Unused require '${localName}' from '${packageName}'`,
          });
        });
      }
    },
  });

  return unused;
}

module.exports = {
  detectUnusedImports,
};
