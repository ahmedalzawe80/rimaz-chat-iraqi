'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { writeJsonAsync } = require('../lib/json-writer');
const { validateJsonFileAsync } = require('../lib/json-reader');
const { cloneDatabaseSnapshot } = require('../lib/persistence/database-snapshot');
const { createDatabaseAsyncSaver, createCommittedSave } = require('../lib/persistence/database-async-saver');

function fixture(overrides = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-async-save-'));
  const databaseFile = path.join(directory, 'data.json');
  fs.writeFileSync(databaseFile, '{"previous":true}', { mode: 0o600 });
  let generation = 0;
  let database = { users: { member: { name: 'Member' } }, privateMessages: [{ secret: true }] };
  const diagnostics = [];
  const options = {
    fsImpl: fs,
    cryptoImpl: crypto,
    getDataDirectory: () => directory,
    getDatabaseFile: () => databaseFile,
    getSyncGeneration: () => generation,
    getDatabase: () => database,
    cloneDatabaseSnapshot,
    writeJsonAsync,
    validateJsonFileAsync,
    refreshLastKnownGoodDatabaseAsync: async () => {},
    recordDatabaseSaveDiagnostic: (...args) => diagnostics.push(args),
    logger: { error() {} },
    ...overrides
  };
  const saver = createDatabaseAsyncSaver(options);
  return {
    saver, directory, databaseFile, diagnostics,
    setGeneration(value) { generation = value; },
    setDatabase(value) { database = value; },
    cleanup() { fs.rmSync(directory, { recursive: true, force: true }); }
  };
}

test('writes a validated atomic snapshot and excludes memory-only private messages', async t => {
  const state = fixture();
  t.after(state.cleanup);
  assert.equal(await state.saver.saveAsync(), true);
  const saved = JSON.parse(fs.readFileSync(state.databaseFile, 'utf8'));
  assert.deepEqual(saved, { users: { member: { name: 'Member' } }, privateMessages: [] });
  assert.equal(state.diagnostics.length, 1);
  assert.equal(state.diagnostics[0][2] > 0, true);
  assert.deepEqual(fs.readdirSync(state.directory), ['data.json']);
});

test('discards a snapshot if a newer synchronous commit advances the generation', async t => {
  const state = fixture({
    refreshLastKnownGoodDatabaseAsync: async () => { state.setGeneration(1); }
  });
  t.after(state.cleanup);
  assert.equal(await state.saver.saveAsync(), false);
  assert.equal(fs.readFileSync(state.databaseFile, 'utf8'), '{"previous":true}');
  assert.deepEqual(fs.readdirSync(state.directory), ['data.json']);
  assert.equal(state.diagnostics.length, 1);
});

test('cleans temporary files after write errors and keeps the queue usable', async t => {
  let fail = true;
  const state = fixture({
    writeJsonAsync: async (...args) => {
      if (fail) throw new Error('simulated disk failure');
      return writeJsonAsync(...args);
    }
  });
  t.after(state.cleanup);
  await assert.rejects(state.saver.saveAsync(), /simulated disk failure/);
  assert.deepEqual(fs.readdirSync(state.directory), ['data.json']);
  fail = false;
  assert.equal(await state.saver.saveAsync(), true);
  assert.equal(state.diagnostics.length, 2);
  assert.deepEqual(fs.readdirSync(state.directory), ['data.json']);
});

test('skips queued work superseded by a synchronous save generation', async t => {
  const state = fixture();
  t.after(state.cleanup);
  const pending = state.saver.saveAsync();
  state.setGeneration(1);
  assert.equal(await pending, false);
  assert.equal(fs.readFileSync(state.databaseFile, 'utf8'), '{"previous":true}');
  assert.equal(state.diagnostics.length, 1);
});

test('rejects missing persistence collaborators', () => {
  assert.throws(() => createDatabaseAsyncSaver(), /fsImpl/);
});


test('committed-save adapter rejects superseded snapshots and preserves saver errors', async () => {
  const committed = createCommittedSave(async () => true);
  assert.equal(await committed(), true);

  const superseded = createCommittedSave(async () => false);
  await assert.rejects(superseded(), /superseded before durable commit/);

  const failed = createCommittedSave(async () => { throw new Error('disk unavailable'); });
  await assert.rejects(failed(), /disk unavailable/);
  assert.throws(() => createCommittedSave(null), /saveAsync must be a function/);
});
