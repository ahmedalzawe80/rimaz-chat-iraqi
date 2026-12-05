'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabaseSaveDiagnostics } = require('../lib/persistence/save-diagnostics');

test('records successful save duration, byte count, and independent phase timings', () => {
  let time = 100;
  const { databaseSaveDiagnostics: state, recordDatabaseSaveDiagnostic: record } =
    createDatabaseSaveDiagnostics({ now: () => time });
  time = 145;
  const phases = { serializeAndWriteMs: 12, fileSyncMs: 8 };
  record(100, phases, 4096, null);
  phases.fileSyncMs = 99;
  assert.deepEqual(state, {
    count: 1, failures: 0, lastDurationMs: 45, maxDurationMs: 45,
    lastBytes: 4096, lastPhasesMs: { serializeAndWriteMs: 12, fileSyncMs: 8 }, lastError: ''
  });
});

test('counts failures and bounds the exposed error message', () => {
  const { databaseSaveDiagnostics: state, recordDatabaseSaveDiagnostic: record } =
    createDatabaseSaveDiagnostics({ now: () => 50 });
  record(40, {}, 0, new Error('x'.repeat(400)));
  assert.equal(state.count, 1);
  assert.equal(state.failures, 1);
  assert.equal(state.lastDurationMs, 10);
  assert.equal(state.lastError.length, 240);
});

test('duration cannot become negative when the clock moves backwards', () => {
  const { databaseSaveDiagnostics: state, recordDatabaseSaveDiagnostic: record } =
    createDatabaseSaveDiagnostics({ now: () => 5 });
  record(10, {}, 12, null);
  assert.equal(state.lastDurationMs, 0);
  assert.equal(state.maxDurationMs, 0);
});

test('rejects an invalid clock dependency', () => {
  assert.throws(() => createDatabaseSaveDiagnostics({ now: 1 }), /now must be a function/);
});
