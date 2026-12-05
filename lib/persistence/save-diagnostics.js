'use strict';

function createDatabaseSaveDiagnostics({ now = Date.now } = {}) {
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  const databaseSaveDiagnostics = {
    count: 0,
    failures: 0,
    lastDurationMs: 0,
    maxDurationMs: 0,
    lastBytes: 0,
    lastPhasesMs: {},
    lastError: ''
  };

  function recordDatabaseSaveDiagnostic(startedAt, phases, bytes, error) {
    const duration = Math.max(0, now() - startedAt);
    databaseSaveDiagnostics.count++;
    if (error) databaseSaveDiagnostics.failures++;
    databaseSaveDiagnostics.lastDurationMs = duration;
    databaseSaveDiagnostics.maxDurationMs = Math.max(databaseSaveDiagnostics.maxDurationMs, duration);
    databaseSaveDiagnostics.lastBytes = bytes;
    databaseSaveDiagnostics.lastPhasesMs = { ...phases };
    databaseSaveDiagnostics.lastError = error ? String(error.message || error).slice(0, 240) : '';
  }

  return { databaseSaveDiagnostics, recordDatabaseSaveDiagnostic };
}

module.exports = { createDatabaseSaveDiagnostics };
