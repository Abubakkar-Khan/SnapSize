const {
  EventEmitter,
  TreeItem,
  TreeItemCollapsibleState,
  ThemeIcon,
  Uri,
  Range,
  Position,
} = require('vscode');
const fileSize = require('filesize');
const { version: EXTENSION_VERSION } = require('../package.json');
const { getSummary, onDidUpdate } = require('./state');

function formatBytes(bytes) {
  if (typeof bytes !== 'number' || bytes <= 0) {
    return '0 B';
  }
  return fileSize(bytes, { unix: true });
}

class SnapSizeTreeItem extends TreeItem {
  constructor(label, collapsibleState, options = {}) {
    super(label, collapsibleState);
    if (options.description) {
      this.description = options.description;
    }
    if (options.tooltip) {
      this.tooltip = options.tooltip;
    }
    if (options.icon) {
      this.iconPath = new ThemeIcon(options.icon);
    }
    if (options.command) {
      this.command = options.command;
    }
    if (options.contextValue) {
      this.contextValue = options.contextValue;
    }
    this.children = options.children || null;
  }
}

class ResourceExplorerProvider {
  constructor() {
    this._onDidChangeTreeData = new EventEmitter();
    this.onDidChangeTreeData = this._onDidChangeTreeData.event;
    onDidUpdate(() => this.refresh());
  }

  refresh() {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element) {
    return element;
  }

  getChildren(element) {
    if (element && element.children) {
      return element.children;
    }
    if (element) {
      return [];
    }

    const summary = getSummary();
    const { projectAnalysis } = summary;

    // 1. Summary section
    const summaryChildren = [
      new SnapSizeTreeItem(
        `SnapSize v${EXTENSION_VERSION}`,
        TreeItemCollapsibleState.None,
        { icon: 'info' },
      ),
      new SnapSizeTreeItem(
        `Total Analyzed Size: ${formatBytes(summary.totalSize)}`,
        TreeItemCollapsibleState.None,
        {
          description: `gzip: ${formatBytes(summary.totalGzip)}`,
          icon: 'package',
        },
      ),
      new SnapSizeTreeItem(
        `Analyzed Packages: ${summary.analyzedPackageCount}`,
        TreeItemCollapsibleState.None,
        { icon: 'library' },
      ),
      new SnapSizeTreeItem(
        `Potential Savings: ~${formatBytes(summary.potentialSavingsBytes)}`,
        TreeItemCollapsibleState.None,
        {
          description: 'estimated',
          icon: 'sparkle',
        },
      ),
      new SnapSizeTreeItem(
        'Open Resource Dashboard',
        TreeItemCollapsibleState.None,
        {
          icon: 'graph',
          command: {
            command: 'snapsize.openDashboard',
            title: 'Open Resource Dashboard',
          },
        },
      ),
      new SnapSizeTreeItem(
        'Open Optimization Panel',
        TreeItemCollapsibleState.None,
        {
          icon: 'lightbulb',
          command: {
            command: 'snapsize.openOptimizationPanel',
            title: 'Open Optimization Panel',
          },
        },
      ),
    ];

    // 2. Analyzed Packages
    const packageChildren = summary.allPackages.map(
      pkg =>
        new SnapSizeTreeItem(pkg.name, TreeItemCollapsibleState.None, {
          description: `${formatBytes(pkg.size)} (gzip: ${formatBytes(
            pkg.gzip,
          )})`,
          tooltip: `${pkg.name}@${pkg.version || '?'} — Minified: ${formatBytes(
            pkg.size,
          )}, Gzipped: ${formatBytes(pkg.gzip)}`,
          icon: 'symbol-package',
          command: pkg.fileName
            ? {
                command: 'vscode.open',
                title: 'Open File',
                arguments: [
                  Uri.file(pkg.fileName),
                  {
                    selection: new Range(
                      new Position(Math.max(0, (pkg.line || 1) - 1), 0),
                      new Position(Math.max(0, (pkg.line || 1) - 1), 0),
                    ),
                  },
                ],
              }
            : undefined,
        }),
    );

    // 3. Unused Imports
    const unusedImportChildren = summary.unusedImports.map(
      u =>
        new SnapSizeTreeItem(u.localName, TreeItemCollapsibleState.None, {
          description: `from '${u.packageName}' (line ${u.line})`,
          tooltip: u.message,
          icon: 'warning',
          command: {
            command: 'vscode.open',
            title: 'Go to Unused Import',
            arguments: [
              Uri.file(u.fileName),
              {
                selection: new Range(
                  new Position(Math.max(0, u.line - 1), u.column || 0),
                  new Position(Math.max(0, u.line - 1), u.column || 0),
                ),
              },
            ],
          },
        }),
    );

    // 4. Unused Dependencies
    const unusedDepChildren = (projectAnalysis.unusedDependencies || []).map(
      d =>
        new SnapSizeTreeItem(d.name, TreeItemCollapsibleState.None, {
          description: d.versionRange,
          tooltip: `Declared in package.json (${d.versionRange}) but not imported in scanned source files.`,
          icon: 'trash',
        }),
    );

    // 5. Duplicate Dependencies
    const duplicateChildren = (projectAnalysis.duplicates || []).map(dup => {
      const versionNodes = dup.versions.map(
        v =>
          new SnapSizeTreeItem(`v${v.version}`, TreeItemCollapsibleState.None, {
            description: `${v.paths.length} location(s)`,
            tooltip: v.paths.join('\n'),
            icon: 'versions',
          }),
      );
      return new SnapSizeTreeItem(
        dup.name,
        TreeItemCollapsibleState.Collapsed,
        {
          description: `${dup.versionCount} versions`,
          icon: 'files',
          children: versionNodes,
        },
      );
    });

    // 6. Memory Warnings
    const memoryChildren = summary.memoryWarnings.map(
      w =>
        new SnapSizeTreeItem(w.title, TreeItemCollapsibleState.None, {
          description: `line ${w.line} (static warning)`,
          tooltip: `${w.message}\n\nWhy: ${w.whyItMatters}`,
          icon: 'pulse',
          command: {
            command: 'vscode.open',
            title: 'Go to Memory Warning',
            arguments: [
              Uri.file(w.fileName),
              {
                selection: new Range(
                  new Position(Math.max(0, w.line - 1), w.column || 0),
                  new Position(Math.max(0, w.line - 1), w.column || 0),
                ),
              },
            ],
          },
        }),
    );

    // 7. Optimization Opportunities
    const optChildren = summary.recommendations.map(
      rec =>
        new SnapSizeTreeItem(rec.title, TreeItemCollapsibleState.None, {
          description: rec.comparison
            ? `save ~${formatBytes(rec.comparison.savingsBytes)} (${
                rec.comparison.savingsPercent
              }%)`
            : rec.category,
          tooltip: `${rec.problem}\n${rec.solution}`,
          icon: rec.quickFixAvailable ? 'wrench' : 'lightbulb',
          command: {
            command: 'snapsize.openOptimizationPanel',
            title: 'Inspect Optimization',
            arguments: [rec.id],
          },
        }),
    );

    return [
      new SnapSizeTreeItem(
        'Project Summary',
        TreeItemCollapsibleState.Expanded,
        { icon: 'dashboard', children: summaryChildren },
      ),
      new SnapSizeTreeItem(
        `Analyzed Packages (${packageChildren.length})`,
        packageChildren.length > 0
          ? TreeItemCollapsibleState.Expanded
          : TreeItemCollapsibleState.Collapsed,
        { icon: 'package', children: packageChildren },
      ),
      new SnapSizeTreeItem(
        `Unused Imports (${unusedImportChildren.length})`,
        TreeItemCollapsibleState.Collapsed,
        { icon: 'eye-closed', children: unusedImportChildren },
      ),
      new SnapSizeTreeItem(
        `Unused Dependencies (${unusedDepChildren.length})`,
        TreeItemCollapsibleState.Collapsed,
        { icon: 'trash', children: unusedDepChildren },
      ),
      new SnapSizeTreeItem(
        `Duplicate Dependencies (${duplicateChildren.length})`,
        TreeItemCollapsibleState.Collapsed,
        { icon: 'versions', children: duplicateChildren },
      ),
      new SnapSizeTreeItem(
        `Memory Warnings (${memoryChildren.length})`,
        TreeItemCollapsibleState.Collapsed,
        { icon: 'pulse', children: memoryChildren },
      ),
      new SnapSizeTreeItem(
        `Optimization Opportunities (${optChildren.length})`,
        TreeItemCollapsibleState.Collapsed,
        { icon: 'sparkle', children: optChildren },
      ),
    ];
  }
}

module.exports = {
  ResourceExplorerProvider,
};
