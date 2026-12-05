'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createBackupSnapshotStore } = require('../lib/admin/backup-snapshot-store');

function fixture(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-snapshots-'));
  const store = createBackupSnapshotStore({
    dataDirectory: root,
    crypto,
    writeJson(fd, value, writeOptions) {
      fs.writeFileSync(fd, JSON.stringify(value, null, writeOptions.space));
    },
    validateJsonFile(file) {
      JSON.parse(fs.readFileSync(file, 'utf8'));
    },
    ...options
  });
  return { root, store, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('creates a private, validated database snapshot without sessions or transient private messages', () => {
  const f = fixture();
  try {
    const record = f.store.create({ users: { ali: { likes: 5 } }, sessions: { secret: 'x' }, privateMessages: [{ text: 'temporary' }] }, '1.2.3');
    assert.match(record.id, /^[a-f0-9-]{36}$/i);
    assert.equal(f.store.list().length, 1);
    const file = f.store.resolve(record.id);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.format, 'rimaz-database-backup');
    assert.deepEqual(saved.database.sessions, {});
    assert.deepEqual(saved.database.privateMessages, []);
    assert.deepEqual(saved.database.users, { ali: { likes: 5 } });
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  } finally { f.cleanup(); }
});

test('enforces a bounded snapshot count and rejects invalid identifiers', () => {
  const f = fixture({ maxSnapshots: 1 });
  try {
    const first = f.store.create({ users: {} });
    assert.throws(() => f.store.create({ users: {} }), error => error.code === 'SNAPSHOT_LIMIT');
    assert.equal(f.store.resolve('../outside'), null);
    assert.equal(f.store.remove('../outside'), false);
    assert.equal(f.store.remove(first.id), true);
    assert.equal(f.store.list().length, 0);
  } finally { f.cleanup(); }
});

test('does not list or resolve symlinked snapshot entries', () => {
  const f = fixture();
  try {
    const id = crypto.randomUUID();
    const target = path.join(f.root, 'outside.json');
    fs.writeFileSync(target, '{}');
    const directory = path.join(f.root, 'database-snapshots');
    fs.mkdirSync(directory, { recursive: true });
    fs.symlinkSync(target, path.join(directory, 'snapshot-' + id + '.json'));
    assert.equal(f.store.list().length, 0);
    assert.equal(f.store.resolve(id), null);
    assert.equal(f.store.remove(id), false);
  } finally { f.cleanup(); }
});

test('staged deletion can be rolled back when the audit commit fails', () => {
  const f = fixture();
  try {
    const record = f.store.create({ users: {} });
    const staged = f.store.stageRemove(record.id);
    assert.ok(staged);
    assert.equal(f.store.list().length, 0);
    assert.equal(f.store.rollbackRemove(staged), true);
    assert.equal(f.store.list().length, 1);
  } finally { f.cleanup(); }
});

test('recovers a snapshot left in staged-delete state after a process restart', () => {
  const f = fixture();
  try {
    const record = f.store.create({ users: {} });
    const staged = f.store.stageRemove(record.id);
    assert.ok(staged);
    const restarted = createBackupSnapshotStore({
      dataDirectory: f.root,
      crypto,
      writeJson(fd, value, writeOptions) { fs.writeFileSync(fd, JSON.stringify(value, null, writeOptions.space)); },
      validateJsonFile(file) { JSON.parse(fs.readFileSync(file, 'utf8')); }
    });
    assert.equal(restarted.list().length, 1);
    assert.ok(restarted.resolve(record.id));
  } finally { f.cleanup(); }
});

test('rejects snapshots that exceed the configured per-file storage bound', () => {
  const f = fixture({ maxSnapshotBytes: 1024 });
  try {
    assert.throws(() => f.store.create({ users: { member: { profileText: 'x'.repeat(4096) } } }), error => error.code === 'SNAPSHOT_SIZE_LIMIT');
    assert.equal(f.store.list().length, 0);
    assert.equal(fs.readdirSync(f.store.directory).some(name => name.endsWith('.tmp')), false);
  } finally { f.cleanup(); }
});
