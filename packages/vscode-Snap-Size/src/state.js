const { EventEmitter } = require('vscode');
const {
  getOptimizationRecommendations,
  sumPotentialSavings,
} = require('snap-size');

const onDidUpdateEmitter = new EventEmitter();

const state = {
  packagesByFile: new Map(), // fileName -> Array<packageInfo>
  unusedImportsByFile: new Map(), // fileName -> Array<unusedImport>
  memoryWarningsByFile: new Map(), // fileName -> Array<memoryWarning>
  projectAnalysis: {
    projectName: 'project',
    dependencies: [],
    devDependencies: [],
    unusedDependencies: [],
    duplicates: [],
    dependencyTree: { nodes: [], edges: [] },
    totalInstalled: 0,
    lastScannedAt: null,
  },
  recommendations: [],
};

function recomputeRecommendations() {
  const analyzedPackages = [];
  state.packagesByFile.forEach(list => analyzedPackages.push(...list));

  const unusedImports = [];
  state.unusedImportsByFile.forEach(list => unusedImports.push(...list));

  const memoryWarnings = [];
  state.memoryWarningsByFile.forEach(list => memoryWarnings.push(...list));

  state.recommendations = getOptimizationRecommendations({
    analyzedPackages,
    unusedImports,
    memoryWarnings,
  });
}

function updateFilePackages(fileName, packages) {
  state.packagesByFile.set(fileName, packages || []);
  recomputeRecommendations();
  onDidUpdateEmitter.fire();
}

// Merge one finished measurement into a file's package list so the dashboard
// can update live as each package finishes instead of waiting for the whole
// file to complete.
function updateFilePackage(fileName, packageInfo) {
  if (!packageInfo) {
    return;
  }
  const current = state.packagesByFile.get(fileName) || [];
  let replaced = false;
  const next = current.map(pkg => {
    if (
      pkg.line === packageInfo.line &&
      pkg.name === packageInfo.name &&
      pkg.string === packageInfo.string
    ) {
      replaced = true;
      return packageInfo;
    }
    return pkg;
  });
  if (!replaced) {
    next.push(packageInfo);
  }
  state.packagesByFile.set(fileName, next);
  recomputeRecommendations();
  onDidUpdateEmitter.fire();
}

function updateFileStaticAnalysis(fileName, unusedImports, memoryWarnings) {
  state.unusedImportsByFile.set(fileName, unusedImports || []);
  state.memoryWarningsByFile.set(fileName, memoryWarnings || []);
  recomputeRecommendations();
  onDidUpdateEmitter.fire();
}

function updateProjectAnalysis(projectAnalysis) {
  state.projectAnalysis = {
    ...state.projectAnalysis,
    ...projectAnalysis,
    lastScannedAt: new Date().toISOString(),
  };
  onDidUpdateEmitter.fire();
}

function getSummary() {
  const allPackages = [];
  state.packagesByFile.forEach(list => allPackages.push(...list));

  // Deduplicate by package name+version for total size calculation
  const uniquePackages = new Map();
  allPackages.forEach(pkg => {
    const key = pkg.name;
    const existing = uniquePackages.get(key);
    if (!existing || (pkg.size || 0) > (existing.size || 0)) {
      uniquePackages.set(key, pkg);
    }
  });

  const sortedPackages = Array.from(uniquePackages.values()).sort(
    (a, b) => (b.size || 0) - (a.size || 0),
  );

  const totalSize = sortedPackages.reduce(
    (sum, p) => sum + (typeof p.size === 'number' ? p.size : 0),
    0,
  );
  const totalGzip = sortedPackages.reduce(
    (sum, p) => sum + (typeof p.gzip === 'number' ? p.gzip : 0),
    0,
  );

  const unusedImports = [];
  state.unusedImportsByFile.forEach(list => unusedImports.push(...list));

  const memoryWarnings = [];
  state.memoryWarningsByFile.forEach(list => memoryWarnings.push(...list));

  const potentialSavingsBytes = sumPotentialSavings(
    state.recommendations,
    totalSize,
  );

  return {
    totalSize,
    totalGzip,
    analyzedPackageCount: sortedPackages.length,
    largestPackages: sortedPackages.slice(0, 10),
    allPackages: sortedPackages,
    unusedImports,
    memoryWarnings,
    projectAnalysis: state.projectAnalysis,
    recommendations: state.recommendations,
    potentialSavingsBytes,
  };
}

module.exports = {
  state,
  onDidUpdate: onDidUpdateEmitter.event,
  updateFilePackages,
  updateFilePackage,
  updateFileStaticAnalysis,
  updateProjectAnalysis,
  getSummary,
};
