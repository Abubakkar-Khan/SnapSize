// SnapSize — output channel logger.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.
//
// Buffers nothing: messages go straight to the 'SnapSize' output channel
// when debug logging is on, and to any registered listener regardless.

const { window, workspace } = require('vscode');
const { EventEmitter } = require('events');

class Logger {
  constructor() {
    this.channel = null;
    this.emitter = new EventEmitter();
  }

  log(text) {
    if (workspace.getConfiguration('snapsize').debug && !this.channel) {
      this.channel = window.createOutputChannel('SnapSize');
    }
    this.channel?.appendLine(text);
    this.emitter.emit('entry', text);
  }

  onLog(listener) {
    this.emitter.on('entry', listener);
  }

  dispose() {
    this.channel?.dispose();
    this.channel = null;
  }
}

module.exports = new Logger();
