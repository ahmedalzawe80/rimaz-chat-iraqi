'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function syncDirectory(directory) {
  const fd = fs.openSync(directory, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative !== '' && !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative);
}

function writeRestoreJournal(journalPath, record) {
  const target = path.resolve(journalPath);
  const directory = path.dirname(target);
  const temporary = target + '.' + crypto.randomBytes(12).toString('hex') + '.tmp';
  let fd;
  try {
    fd = fs.openSync(temporary, 'wx', 0o600);
    const payload = Buffer.from(JSON.stringify({ version: 1, ...record }));
    let offset = 0;
    while (offset < payload.length) offset += fs.writeSync(fd, payload, offset, payload.length - offset);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temporary, target);
    fs.chmodSync(target, 0o600);
    syncDirectory(directory);
  } catch (error) {
    if (fd !== undefined) try { fs.closeSync(fd); } catch (_) {}
    try { fs.unlinkSync(temporary); } catch (_) {}
    throw error;
  }
}

function removeJournal(journalPath) {
  try {
    fs.unlinkSync(journalPath);
    syncDirectory(path.dirname(journalPath));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function assertJournalPath(root, candidate, label) {
  const resolved = path.resolve(candidate);
  if (!isInside(root, resolved)) throw new Error('Full restore journal contains an unsafe ' + label + ' path');
  return resolved;
}

function recoverFullBackupRestoreJournal(options = {}) {
  const dataDirectory = path.resolve(options.dataDirectory || '');
  const databasePath = path.resolve(options.databasePath || '');
  const uploadsPath = path.resolve(options.uploadsPath || '');
  const journalPath = path.resolve(options.journalPath || path.join(dataDirectory, '.rimaz-full-restore-journal.json'));
  if (!dataDirectory || !databasePath || !uploadsPath ||
      path.dirname(databasePath) !== dataDirectory || path.dirname(uploadsPath) !== dataDirectory ||
      path.dirname(journalPath) !== dataDirectory) {
    throw new TypeError('Persistent data, database, uploads, and journal paths are required');
  }
  let journal;
  try {
    const stat = fs.lstatSync(journalPath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Full restore journal must be a regular file');
    journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { recovered: false, reason: 'no-journal' };
    throw error;
  }
  const allowedPhases = new Set(['prepared', 'uploads-backed-up', 'uploads-installed', 'database-backed-up', 'database-installed', 'committed']);
  if (!journal || journal.version !== 1 ||
      path.resolve(journal.databasePath || '') !== databasePath ||
      path.resolve(journal.uploadsPath || '') !== uploadsPath ||
      typeof journal.hadDatabase !== 'boolean' || typeof journal.hadUploads !== 'boolean' ||
      !allowedPhases.has(journal.phase)) {
    throw new Error('Full restore journal is invalid; refusing to modify live data');
  }
  const rootStat = fs.lstatSync(dataDirectory);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('Persistent data directory is not a real directory');
  const stagedDatabase = assertJournalPath(dataDirectory, journal.stagedDatabase, 'staged database');
  const stagedUploads = assertJournalPath(dataDirectory, journal.stagedUploads, 'staged uploads');
  const recoveryDatabase = assertJournalPath(dataDirectory, journal.recoveryDatabase, 'database recovery');
  const recoveryUploads = assertJournalPath(dataDirectory, journal.recoveryUploads, 'uploads recovery');
  for (const candidate of [stagedDatabase, stagedUploads, recoveryDatabase, recoveryUploads]) {
    const relative = path.relative(dataDirectory, path.dirname(candidate));
    let cursor = dataDirectory;
    for (const segment of relative.split(path.sep).filter(Boolean)) {
      cursor = path.join(cursor, segment);
      try {
        const ancestor = fs.lstatSync(cursor);
        if (ancestor.isSymbolicLink() || !ancestor.isDirectory()) throw new Error('Full restore journal path crosses an unsafe directory');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        break;
      }
    }
  }
  if (journal.phase === 'committed') {
    removeJournal(journalPath);
    return { recovered: false, reason: 'committed-cleanup' };
  }

  const exists = candidate => {
    try { fs.lstatSync(candidate); return true; }
    catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  };
  const removeFile = candidate => {
    if (!exists(candidate)) return;
    const stat = fs.lstatSync(candidate);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Unexpected file type during full restore recovery');
    fs.unlinkSync(candidate);
  };
  const removeDirectory = candidate => {
    if (!exists(candidate)) return;
    const stat = fs.lstatSync(candidate);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unexpected directory type during full restore recovery');
    fs.rmSync(candidate, { recursive: true, force: false });
  };
  const rename = (from, to) => {
    if (!exists(from)) return false;
    if (exists(to)) throw new Error('Recovery destination already exists; refusing to overwrite live data');
    fs.renameSync(from, to);
    return true;
  };

  // Infer a rename that may have completed immediately before a process crash.
  // Recovery copies are authoritative whenever present; staged-path absence marks
  // installation of the corresponding new tree.
  if (journal.hadDatabase) {
    if (exists(recoveryDatabase)) {
      removeFile(databasePath);
      rename(recoveryDatabase, databasePath);
    }
  } else if (!exists(stagedDatabase)) {
    removeFile(databasePath);
  }

  if (journal.hadUploads) {
    if (exists(recoveryUploads)) {
      removeDirectory(uploadsPath);
      rename(recoveryUploads, uploadsPath);
    }
  } else if (!exists(stagedUploads)) {
    removeDirectory(uploadsPath);
  }

  syncDirectory(dataDirectory);
  removeJournal(journalPath);
  return { recovered: true, reason: 'rolled-back-interrupted-restore' };
}

module.exports = { writeRestoreJournal, recoverFullBackupRestoreJournal };
