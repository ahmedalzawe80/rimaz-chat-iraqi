'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeRestoreJournal, recoverFullBackupRestoreJournal } = require('../lib/full-backup-restore-journal');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-restore-journal-'));
  const data = path.join(root, 'data');
  const stage = path.join(data, '.restore-tmp', 'preview');
  const stagedUploads = path.join(stage, 'uploads');
  const stagedDatabase = path.join(stage, 'database.json');
  const liveUploads = path.join(data, 'uploads');
  const liveDatabase = path.join(data, 'data.json');
  const journalPath = path.join(data, '.rimaz-full-restore-journal.json');
  const suffix = 'a'.repeat(24);
  const recoveryUploads = liveUploads + '.pre-full-restore-' + suffix;
  const recoveryDatabase = liveDatabase + '.pre-full-restore-' + suffix;
  fs.mkdirSync(stagedUploads, { recursive: true, mode: 0o700 });
  fs.mkdirSync(liveUploads, { recursive: true, mode: 0o700 });
  fs.writeFileSync(stagedDatabase, '{"version":"new"}', { mode: 0o600 });
  fs.writeFileSync(path.join(stagedUploads, 'new.png'), 'new-media');
  fs.writeFileSync(liveDatabase, '{"version":"old"}', { mode: 0o600 });
  fs.writeFileSync(path.join(liveUploads, 'old.png'), 'old-media');
  const journal = {
    databasePath: liveDatabase, uploadsPath: liveUploads,
    stagedDatabase, stagedUploads, recoveryDatabase, recoveryUploads,
    hadDatabase: true, hadUploads: true, phase: 'prepared'
  };
  return {
    root, data, stagedUploads, stagedDatabase, liveUploads, liveDatabase,
    journalPath, recoveryUploads, recoveryDatabase, journal,
    recover() { return recoverFullBackupRestoreJournal({ dataDirectory: data, databasePath: liveDatabase, uploadsPath: liveUploads, journalPath }); },
    cleanup() { fs.rmSync(root, { recursive: true, force: true }); }
  };
}

test('startup recovery rolls back after new uploads were installed but before database swap', () => {
  const f = fixture();
  try {
    fs.renameSync(f.liveUploads, f.recoveryUploads);
    fs.renameSync(f.stagedUploads, f.liveUploads);
    writeRestoreJournal(f.journalPath, { ...f.journal, phase: 'new-uploads-installed' });
    const result = f.recover();
    assert.equal(result.recovered, true);
    assert.equal(fs.readFileSync(f.liveDatabase, 'utf8'), '{"version":"old"}');
    assert.equal(fs.readFileSync(path.join(f.liveUploads, 'old.png'), 'utf8'), 'old-media');
    assert.equal(fs.existsSync(path.join(f.liveUploads, 'new.png')), false);
    assert.equal(fs.existsSync(f.journalPath), false);
  } finally { f.cleanup(); }
});

test('startup recovery rolls back after both new paths were installed', () => {
  const f = fixture();
  try {
    fs.renameSync(f.liveUploads, f.recoveryUploads);
    fs.renameSync(f.stagedUploads, f.liveUploads);
    fs.renameSync(f.liveDatabase, f.recoveryDatabase);
    fs.renameSync(f.stagedDatabase, f.liveDatabase);
    writeRestoreJournal(f.journalPath, { ...f.journal, phase: 'database-installed' });
    assert.equal(f.recover().recovered, true);
    assert.equal(fs.readFileSync(f.liveDatabase, 'utf8'), '{"version":"old"}');
    assert.equal(fs.readFileSync(path.join(f.liveUploads, 'old.png'), 'utf8'), 'old-media');
  } finally { f.cleanup(); }
});

test('startup cleanup of a committed journal preserves new live data and recovery copies', () => {
  const f = fixture();
  try {
    fs.renameSync(f.liveUploads, f.recoveryUploads);
    fs.renameSync(f.stagedUploads, f.liveUploads);
    fs.renameSync(f.liveDatabase, f.recoveryDatabase);
    fs.renameSync(f.stagedDatabase, f.liveDatabase);
    writeRestoreJournal(f.journalPath, { ...f.journal, phase: 'committed' });
    assert.deepEqual(f.recover(), { recovered: false, reason: 'committed-cleanup' });
    assert.equal(fs.readFileSync(f.liveDatabase, 'utf8'), '{"version":"new"}');
    assert.equal(fs.readFileSync(path.join(f.liveUploads, 'new.png'), 'utf8'), 'new-media');
    assert.equal(fs.readFileSync(f.recoveryDatabase, 'utf8'), '{"version":"old"}');
    assert.equal(fs.readFileSync(path.join(f.recoveryUploads, 'old.png'), 'utf8'), 'old-media');
  } finally { f.cleanup(); }
});

test('invalid journal fails closed without touching live data', () => {
  const f = fixture();
  try {
    fs.writeFileSync(f.journalPath, '{"version":99}', { mode: 0o600 });
    assert.throws(() => f.recover(), /journal is invalid/);
    assert.equal(fs.readFileSync(f.liveDatabase, 'utf8'), '{"version":"old"}');
    assert.equal(fs.readFileSync(path.join(f.liveUploads, 'old.png'), 'utf8'), 'old-media');
  } finally { f.cleanup(); }
});

test('symlinked journal is rejected without following it', () => {
  const f = fixture();
  const outside = path.join(f.root, 'outside.json');
  fs.writeFileSync(outside, '{}');
  try {
    fs.symlinkSync(outside, f.journalPath);
    assert.throws(() => f.recover(), /journal must be a regular file/);
    assert.equal(fs.readFileSync(f.liveDatabase, 'utf8'), '{"version":"old"}');
  } finally { f.cleanup(); }
});
