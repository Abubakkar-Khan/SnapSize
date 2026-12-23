let childProcess = null;
try {
  childProcess = require('child_process');
} catch (e) {
  childProcess = null;
}

const PYTHON_AST_SCRIPT = `
import ast
import json
import sys

source = sys.stdin.read()
file_name = sys.argv[1] if len(sys.argv) > 1 else "file.py"

try:
    tree = ast.parse(source, filename=file_name)
except SyntaxError:
    print(json.dumps({"imports": [], "unusedImports": [], "memoryWarnings": []}))
    sys.exit(0)

class Scope:
    def __init__(self, kind):
        self.kind = kind
        self.imports = []      # list of dicts
        self.locals = set()    # locally assigned/bound names (non-import)
        self.refs = set()      # names referenced in this or child scopes
        self.exports = set()   # __all__ names at module level

class Analyzer(ast.NodeVisitor):
    def __init__(self):
        self.scopes = [Scope("module")]
        self.loop_depth = 0
        self.all_imports = []
        self.unused_imports = []
        self.memory_warnings = []
        self.seen_warnings = set()

    def current_scope(self):
        return self.scopes[-1]

    def push_scope(self, kind):
        self.scopes.append(Scope(kind))

    def pop_scope(self):
        scope = self.scopes.pop()
        imported_names = {imp["localName"] for imp in scope.imports}
        all_used = scope.refs | scope.exports

        for imp in scope.imports:
            if imp["localName"] not in all_used:
                self.unused_imports.append({
                    "fileName": file_name,
                    "packageName": imp["packageName"],
                    "localName": imp["localName"],
                    "importedName": imp["importedName"],
                    "specifierType": imp["specifierType"],
                    "totalSpecifiers": imp["totalSpecifiers"],
                    "line": imp["line"],
                    "column": imp["column"],
                    "endLine": imp["endLine"],
                    "endColumn": imp["endColumn"],
                    "importLine": imp["importLine"],
                    "importEndLine": imp["importEndLine"],
                    "message": f"Unused import '{imp['localName']}' from '{imp['packageName']}'" if imp["specifierType"] == "from" else f"Unused import '{imp['localName']}'"
                })

        # Propagate unresolved references to parent scope
        if self.scopes:
            parent = self.scopes[-1]
            for name in scope.refs:
                if name not in scope.locals and name not in imported_names:
                    parent.refs.add(name)

    def add_warning(self, node, rule_id, title, message, why, suggestion):
        line = getattr(node, "lineno", 1)
        col = getattr(node, "col_offset", 0)
        key = (rule_id, line, col)
        if key in self.seen_warnings:
            return
        self.seen_warnings.add(key)
        self.memory_warnings.append({
            "id": f"{rule_id}:{file_name}:{line}:{col}",
            "ruleId": rule_id,
            "title": title,
            "message": message,
            "whyItMatters": why,
            "suggestion": suggestion,
            "severity": "warning",
            "isApproximate": True,
            "fileName": file_name,
            "line": line,
            "column": col,
            "endLine": getattr(node, "end_lineno", line),
            "endColumn": getattr(node, "end_col_offset", col + 1),
        })

    def visit_Import(self, node):
        total = len(node.names)
        for alias in node.names:
            top_pkg = alias.name.split(".")[0]
            local_name = alias.asname if alias.asname else top_pkg
            self.all_imports.append({
                "fileName": file_name,
                "name": top_pkg,
                "line": getattr(node, "end_lineno", node.lineno),
            })
            self.current_scope().imports.append({
                "packageName": alias.name,
                "localName": local_name,
                "importedName": alias.name,
                "specifierType": "import",
                "totalSpecifiers": total,
                "line": node.lineno,
                "column": node.col_offset,
                "endLine": getattr(node, "end_lineno", node.lineno),
                "endColumn": getattr(node, "end_col_offset", node.col_offset + 1),
                "importLine": node.lineno,
                "importEndLine": getattr(node, "end_lineno", node.lineno),
            })

    def visit_ImportFrom(self, node):
        if node.module == "__future__":
            return
        pkg_name = node.module or "."
        top_pkg = pkg_name.split(".")[0] if node.level == 0 and node.module else pkg_name
        if node.level == 0 and node.module:
            self.all_imports.append({
                "fileName": file_name,
                "name": top_pkg,
                "line": getattr(node, "end_lineno", node.lineno),
            })
        total = len(node.names)
        for alias in node.names:
            if alias.name == "*":
                continue
            local_name = alias.asname if alias.asname else alias.name
            self.current_scope().imports.append({
                "packageName": pkg_name,
                "localName": local_name,
                "importedName": alias.name,
                "specifierType": "from",
                "totalSpecifiers": total,
                "line": node.lineno,
                "column": node.col_offset,
                "endLine": getattr(node, "end_lineno", node.lineno),
                "endColumn": getattr(node, "end_col_offset", node.col_offset + 1),
                "importLine": node.lineno,
                "importEndLine": getattr(node, "end_lineno", node.lineno),
            })

    def visit_Name(self, node):
        if isinstance(node.ctx, (ast.Load, ast.Del)):
            self.current_scope().refs.add(node.id)
        elif isinstance(node.ctx, ast.Store):
            self.current_scope().locals.add(node.id)

    def visit_Assign(self, node):
        # Detect __all__ = ["foo", "bar"] at module scope
        if len(self.scopes) == 1:
            for target in node.targets:
                if isinstance(target, ast.Name) and target.id == "__all__":
                    if isinstance(node.value, (ast.List, ast.Tuple)):
                        for elt in node.value.elts:
                            if isinstance(elt, ast.Constant) and isinstance(elt.value, str):
                                self.current_scope().exports.add(elt.value)
        self.generic_visit(node)

    def visit_FunctionDef(self, node):
        self.current_scope().locals.add(node.name)
        for dec in node.decorator_list:
            self.visit(dec)
        for d in node.args.defaults + [x for x in node.args.kw_defaults if x is not None]:
            self.visit(d)
        if node.returns:
            self.visit(node.returns)
        self.push_scope("function")
        for arg in node.args.posonlyargs + node.args.args + node.args.kwonlyargs:
            self.current_scope().locals.add(arg.arg)
            if arg.annotation:
                self.visit(arg.annotation)
        if node.args.vararg:
            self.current_scope().locals.add(node.args.vararg.arg)
        if node.args.kwarg:
            self.current_scope().locals.add(node.args.kwarg.arg)
        for stmt in node.body:
            self.visit(stmt)
        self.pop_scope()

    def visit_AsyncFunctionDef(self, node):
        self.visit_FunctionDef(node)

    def visit_ClassDef(self, node):
        self.current_scope().locals.add(node.name)
        for dec in node.decorator_list:
            self.visit(dec)
        for base in node.bases:
            self.visit(base)
        for kw in node.keywords:
            self.visit(kw)
        self.push_scope("class")
        for stmt in node.body:
            self.visit(stmt)
        self.pop_scope()

    def visit_Lambda(self, node):
        self.push_scope("lambda")
        for arg in node.args.posonlyargs + node.args.args + node.args.kwonlyargs:
            self.current_scope().locals.add(arg.arg)
        if node.args.vararg:
            self.current_scope().locals.add(node.args.vararg.arg)
        if node.args.kwarg:
            self.current_scope().locals.add(node.args.kwarg.arg)
        self.visit(node.body)
        self.pop_scope()

    def visit_For(self, node):
        self.visit(node.iter)
        self.visit(node.target)
        self.loop_depth += 1
        for stmt in node.body:
            self.visit(stmt)
        self.loop_depth -= 1
        for stmt in node.orelse:
            self.visit(stmt)

    def visit_AsyncFor(self, node):
        self.visit_For(node)

    def visit_While(self, node):
        self.visit(node.test)
        self.loop_depth += 1
        for stmt in node.body:
            self.visit(stmt)
        self.loop_depth -= 1
        for stmt in node.orelse:
            self.visit(stmt)

    def visit_List(self, node):
        if self.loop_depth > 0 and not isinstance(node.ctx, ast.Store):
            if any(isinstance(e, ast.Starred) for e in node.elts):
                self.add_warning(
                    node,
                    "repeated-array-copy",
                    "Repeated list copy inside loop",
                    "Potential repeated list copy via unpacking [*...] inside a loop.",
                    "Unpacking a list on every loop iteration allocates a new list and copies all elements each time.",
                    "Hoist invariant list copies outside the loop or mutate a pre-allocated list."
                )
            else:
                self.add_warning(
                    node,
                    "array-in-loop",
                    "List allocation inside loop",
                    "Potential repeated list allocation inside a loop.",
                    "Creating new list literals on every iteration increases heap allocations and GC pressure.",
                    "Hoist constant lists outside the loop or clear and reuse a single list."
                )
        self.generic_visit(node)

    def visit_Dict(self, node):
        if self.loop_depth > 0:
            self.add_warning(
                node,
                "object-in-loop",
                "Dict allocation inside loop",
                "Potential repeated dict allocation inside a loop.",
                "Allocating temporary dicts on every iteration increases memory churn in hot loops.",
                "If the dict is constant or scratch state, hoist it outside the loop or call .clear()."
            )
        self.generic_visit(node)

    def visit_Set(self, node):
        if self.loop_depth > 0:
            self.add_warning(
                node,
                "object-in-loop",
                "Set allocation inside loop",
                "Potential repeated set allocation inside a loop.",
                "Allocating temporary sets on every iteration increases heap allocations.",
                "Hoist constant sets outside the loop or reuse a single set with .clear()."
            )
        self.generic_visit(node)

    def visit_Call(self, node):
        # Detect sum([...]), any([...]), all([...]), max([...]), min([...])
        if (
            isinstance(node.func, ast.Name)
            and node.func.id in ("sum", "any", "all", "max", "min")
            and len(node.args) == 1
            and isinstance(node.args[0], ast.ListComp)
        ):
            self.add_warning(
                node.args[0],
                "unnecessary-list-comprehension",
                f"List comprehension inside {node.func.id}()",
                f"Unnecessary list comprehension passed to {node.func.id}(); use a generator expression.",
                f"{node.func.id}([...]) builds the entire list in memory before aggregating, whereas {node.func.id}(...) streams items lazily in O(1) memory.",
                f"Remove the square brackets: {node.func.id}(... for ... in ...)."
            )
        # Detect list.copy() / dict.copy() inside loops
        if (
            self.loop_depth > 0
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "copy"
            and len(node.args) == 0
        ):
            self.add_warning(
                node,
                "repeated-array-copy",
                "Repeated .copy() inside loop",
                "Potential repeated collection copy via .copy() inside a loop.",
                "Calling .copy() inside a loop allocates a fresh copy on every iteration.",
                "Hoist invariant copies outside the loop."
            )
        self.generic_visit(node)

analyzer = Analyzer()
analyzer.visit(tree)
analyzer.pop_scope()

print(json.dumps({
    "imports": analyzer.all_imports,
    "unusedImports": analyzer.unused_imports,
    "memoryWarnings": analyzer.memory_warnings,
}))
`;

let resolvedPythonBin = null;

function findPythonBinary() {
  if (resolvedPythonBin) {
    return resolvedPythonBin;
  }
  if (!childProcess || typeof childProcess.spawnSync !== 'function') {
    return null;
  }
  const candidates =
    process.platform === 'win32'
      ? ['python', 'py', 'python3']
      : ['python3', 'python'];
  for (const bin of candidates) {
    try {
      const res = childProcess.spawnSync(bin, ['--version'], {
        encoding: 'utf8',
        timeout: 2000,
      });
      if (res.status === 0) {
        resolvedPythonBin = bin;
        return bin;
      }
    } catch (e) {
      // Try next candidate
    }
  }
  return null;
}

/**
 * Analyze Python source code using Python's built-in `ast` module.
 * Returns { imports, unusedImports, memoryWarnings }.
 */
function analyzePythonSource(fileName, source) {
  const empty = { imports: [], unusedImports: [], memoryWarnings: [] };
  if (
    !source ||
    !childProcess ||
    typeof childProcess.spawnSync !== 'function'
  ) {
    return empty;
  }
  // Python's ast.parse rejects a leading UTF-8 BOM ("invalid non-printable
  // character U+FEFF"). Strip it before handing source to the Python process.
  const cleanSource =
    typeof source === 'string' && source.charCodeAt(0) === 0xfeff
      ? source.slice(1)
      : source;

  const pythonBin = findPythonBinary();
  if (!pythonBin) {
    return empty;
  }

  try {
    const res = childProcess.spawnSync(
      pythonBin,
      ['-c', PYTHON_AST_SCRIPT, fileName || 'file.py'],
      {
        input: cleanSource,
        encoding: 'utf8',
        timeout: 5000,
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    if (res.status !== 0 || !res.stdout) {
      return empty;
    }
    const parsed = JSON.parse(res.stdout);
    return {
      imports: parsed.imports || [],
      unusedImports: parsed.unusedImports || [],
      memoryWarnings: parsed.memoryWarnings || [],
    };
  } catch (e) {
    return empty;
  }
}

module.exports = {
  analyzePythonSource,
  findPythonBinary,
};
