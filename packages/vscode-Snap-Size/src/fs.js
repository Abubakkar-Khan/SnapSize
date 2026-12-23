// SnapSize — browser IO shim.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.
//
// Web-extension builds alias Node's `fs` to this module, which forwards
// reads through the VS Code workspace filesystem API. Only the small
// surface the SnapSize engine needs is implemented.

const { workspace } = require('vscode');
const { Buffer } = require('buffer');

function scopedUri(uri) {
  const scheme = workspace.workspaceFolders?.[0]?.uri.scheme || 'file';
  return uri.with({ scheme });
}

module.exports = {
  promises: {
    readFile: async uri =>
      Buffer.from(await workspace.fs.readFile(scopedUri(uri))),
    stat: async uri => {
      const info = await workspace.fs.stat(scopedUri(uri));
      return {
        size: info.size,
        ctimeMs: info.ctime,
        mtimeMs: info.mtime,
        isFile: () => info.type === 1,
        isDirectory: () => info.type === 2,
      };
    },
  },
};
