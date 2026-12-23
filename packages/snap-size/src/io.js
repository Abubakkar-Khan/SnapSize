// SnapSize core — filesystem primitives.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.
//
// Small promise-based wrappers around Node's fs so the rest of the engine
// never touches callback APIs directly.

const fsp = require('fs').promises;

async function pathExists(target) {
  try {
    await fsp.stat(target);
    return true;
  } catch {
    return false;
  }
}

async function isDirectory(target) {
  try {
    return (await fsp.stat(target)).isDirectory();
  } catch {
    return false;
  }
}

function stripBom(text) {
  return typeof text === 'string' && text.charCodeAt(0) === 0xfeff
    ? text.slice(1)
    : text;
}

async function readJsonFile(target) {
  const text = await fsp.readFile(target, 'utf8');
  return JSON.parse(stripBom(text));
}

async function readTextFile(target) {
  return stripBom(await fsp.readFile(target, 'utf8'));
}

module.exports = {
  pathExists,
  isDirectory,
  readJsonFile,
  readTextFile,
  stripBom,
};
