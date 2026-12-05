'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { commitFullBackupRestore, rollbackFullBackupRestore } = require('../lib/full-backup-restore');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-full-restore-'));
  const data = path.join(root, 'data');
  const staging = path.join(data, '.restore-tmp', 'preview');
  const stagedUploads = path.join(staging, 'uploads');
  const stagedDatabase = path.join(staging, 'database.json');
  const liveUploads = path.join(data, 'uploads');
  const liveDatabase = path.join(data, 'data.json');
  fs.mkdirSync(stagedUploads, { recursive: true, mode: 0o700 });
  fs.mkdirSync(liveUploads, { recursive: true, mode: 0o700 });
  fs.writeFileSync(stagedDatabase, '{"database":"new"}', { mode: 0o600 });
  fs.writeFileSync(path.join(stagedUploads, 'new.png'), 'new-media');
  fs.writeFileSync(liveDatabase, '{"database":"old"}', { mode: 0o600 });
  fs.writeFileSync(path.join(liveUploads, 'old.png'), 'old-media');
  return { root, data, stagedUploads, stagedDatabase, liveUploads, liveDatabase,
    cleanup() { fs.rmSync(root, { recursive: true, force: true }); } };
}

test('commits database and uploads together while retaining both recovery copies', () => {
  const f = fixture();
  try {
    const result = commitFullBackupRestore({
      databaseFile: f.stagedDatabase, uploadsDirectory: f.stagedUploads,
      databasePath: f.liveDatabase, uploadsPath: f.liveUploads
    });
    assert.equal(fs.readFileSync(f.liveDatabase, 'utf8'), '{"database":"new"}');
    assert.equal(fs.readFileSync(path.join(f.liveUploads, 'new.png'), 'utf8'), 'new-media');
    assert.equal(fs.existsSync(path.join(f.liveUploads, 'old.png')), false);
    assert.equal(fs.readFileSync(result.databaseRecoveryPath, 'utf8'), '{"database":"old"}');
    assert.equal(fs.readFileSync(path.join(result.uploadsRecoveryPath, 'old.png'), 'utf8'), 'old-media');
  } finally { f.cleanup(); }
});

test('rejects symlinked staged files and directories without touching live data', () => {
  const f = fixture();
  try {
    fs.rmSync(f.stagedUploads, { recursive: true });
    fs.symlinkSync(f.liveUploads, f.stagedUploads, 'dir');
    assert.throws(() => commitFullBackupRestore({
      databaseFile: f.stagedDatabase, uploadsDirectory: f.stagedUploads,
      databasePath: f.liveDatabase, uploadsPath: f.liveUploads
    }), /must be a real directory/);
    assert.equal(fs.readFileSync(f.liveDatabase, 'utf8'), '{"database":"old"}');
    assert.equal(fs.readFileSync(path.join(f.liveUploads, 'old.png'), 'utf8'), 'old-media');
  } finally { f.cleanup(); }
});

test('rejects staged paths outside the persistent data directory', () => {
  const f = fixture();
  const outside = path.join(f.root, 'outside');
  fs.mkdirSync(outside);
  const foreign = path.join(outside, 'database.json');
  fs.writeFileSync(foreign, '{}');
  try {
    assert.throws(() => commitFullBackupRestore({
      databaseFile: foreign, uploadsDirectory: f.stagedUploads,
      databasePath: f.liveDatabase, uploadsPath: f.liveUploads
    }), /inside the persistent data directory/);
    assert.equal(fs.readFileSync(f.liveDatabase, 'utf8'), '{"database":"old"}');
  } finally { f.cleanup(); }
});

test('rolls back the database and uploads when a later filesystem swap fails', () => {
  const f = fixture();
  let renameCount = 0;
  try {
    assert.throws(() => commitFullBackupRestore({
      databaseFile: f.stagedDatabase, uploadsDirectory: f.stagedUploads,
      databasePath: f.liveDatabase, uploadsPath: f.liveUploads,
      renameSync(from, to) {
        renameCount++;
        if (renameCount === 4) throw new Error('simulated database install failure');
        fs.renameSync(from, to);
      }
    }), /simulated database install failure/);
    assert.equal(fs.readFileSync(f.liveDatabase, 'utf8'), '{"database":"old"}');
    assert.equal(fs.readFileSync(path.join(f.liveUploads, 'old.png'), 'utf8'), 'old-media');
    assert.equal(fs.existsSync(path.join(f.liveUploads, 'new.png')), false);
  } finally { f.cleanup(); }
});

test('can explicitly roll back a committed full restore from retained recovery copies', () => {
  const f = fixture();
  try {
    const result = commitFullBackupRestore({
      databaseFile: f.stagedDatabase, uploadsDirectory: f.stagedUploads,
      databasePath: f.liveDatabase, uploadsPath: f.liveUploads
    });
    assert.equal(rollbackFullBackupRestore(result), true);
    assert.equal(fs.readFileSync(f.liveDatabase, 'utf8'), '{"database":"old"}');
    assert.equal(fs.readFileSync(path.join(f.liveUploads, 'old.png'), 'utf8'), 'old-media');
    assert.equal(fs.existsSync(path.join(f.liveUploads, 'new.png')), false);
  } finally { f.cleanup(); }
});
