// SnapSize core — measurement cache.
// Copyright (c) 2026 Areeb Khan, Abu Bakar, Abdul Wase, and Umar Aftaab.
// All rights reserved. Proprietary software.
//
// Two jobs, one map each:
//   1. memoize   — a package never gets bundled twice in one session;
//   2. dedupe    — identical measurements requested at the same moment
//                  share a single in-flight job instead of racing.
//
// Failed measurements are deliberately NOT memoized: a transient failure
// (slow disk, spawned process hiccup) should succeed on the next try.

const settled = new Map();
const inflight = new Map();

async function memoize(key, task) {
  if (settled.has(key)) {
    return settled.get(key);
  }
  if (inflight.has(key)) {
    return inflight.get(key);
  }
  const job = (async () => task())();
  inflight.set(key, job);
  try {
    const value = await job;
    settled.set(key, value);
    return value;
  } finally {
    inflight.delete(key);
  }
}

function clearCache() {
  settled.clear();
  inflight.clear();
}

module.exports = { memoize, clearCache };
