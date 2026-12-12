const { expect } = require('chai');
const { workspace, window, extensions } = require('vscode');

function whenDone(emitter, pkg) {
  return new Promise(resolve => {
    emitter.onLog(log => {
      if (log.startsWith('Calculated: ')) {
        const calculated = JSON.parse(log.replace('Calculated: ', ''));
        if (calculated.name === pkg) resolve(calculated);
      }
    });
  });
}

async function analyzeDocument(content, language = 'javascript') {
  const doc = await workspace.openTextDocument({ content, language });
  await window.showTextDocument(doc);
  await extensions.getExtension('snapsize-team.snapsize').activate();
  return extensions.getExtension('snapsize-team.snapsize').exports.logger;
}

async function verify(
  fixture,
  pkg = 'chai',
  minSize = 10000,
  maxSize = 15000,
  gzipLowBound = 0.01,
  gzipHighBound = 0.8,
) {
  const { size, gzip } = await whenDone(await analyzeDocument(fixture), pkg);
  expect(size).to.be.within(minSize, maxSize);
  expect(gzip).to.be.within(size * gzipLowBound, size * gzipHighBound);
}

describe('SnapSize VSCode Extension', () => {
  it('Should report module bundle size', () =>
    verify('const fileSize = require("filesize");\n', 'filesize', 2000, 3000));
});
