'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { writeRestoreJournal, recoverFullBackupRestoreJournal } = require('./full-backup-restore-journal');

function assertRegularFile(filePath, label) {
  const stat = fs.lstatSync(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(label + ' must be a regular file');
  return stat;
}

function assertRealDirectory(directoryPath, label) {
  const stat = fs.lstatSync(directoryPath);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(label + ' must be a real directory');
  return stat;
}

function syncDirectory(directoryPath) {
  const fd = fs.openSync(directoryPath, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function commitFullBackupRestore(options = {}) {
  if (![options.databaseFile, options.uploadsDirectory, options.databasePath, options.uploadsPath].every(value => typeof value === 'string' && value.trim())) {
    throw new TypeError('Staged and live database/upload paths are required');
  }
  const databaseFile = path.resolve(options.databaseFile);
  const uploadsDirectory = path.resolve(options.uploadsDirectory);
  const databasePath = path.resolve(options.databasePath);
  const liveUploadsPath = path.resolve(options.uploadsPath);
  const dataDirectory = path.dirname(databasePath);
  const stagedDatabaseRelative = path.relative(dataDirectory, databaseFile);
  const stagedUploadsRelative = path.relative(dataDirectory, uploadsDirectory);
  if (path.dirname(liveUploadsPath) !== dataDirectory ||
      !stagedDatabaseRelative || stagedDatabaseRelative.startsWith('..') || path.isAbsolute(stagedDatabaseRelative) ||
      !stagedUploadsRelative || stagedUploadsRelative.startsWith('..') || path.isAbsolute(stagedUploadsRelative)) {
    throw new Error('Full restore staging and live paths must remain inside the persistent data directory');
  }

  assertRegularFile(databaseFile, 'Staged database');
  assertRealDirectory(uploadsDirectory, 'Staged uploads');
  assertRealDirectory(dataDirectory, 'Persistent data directory');
  let hadDatabase = false;
  let hadUploads = false;
  try { assertRegularFile(databasePath, 'Current database'); hadDatabase = true; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  try { assertRealDirectory(liveUploadsPath, 'Current uploads'); hadUploads = true; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }

  const rename = typeof options.renameSync === 'function' ? options.renameSync : fs.renameSync;
  const sync = typeof options.syncDirectory === 'function' ? options.syncDirectory : syncDirectory;
  const suffix = crypto.randomBytes(12).toString('hex');
  const recoveryDatabase = databasePath + '.pre-full-restore-' + suffix;
  const recoveryUploads = liveUploadsPath + '.pre-full-restore-' + suffix;
  const journalPath = options.journalPath || path.join(dataDirectory, '.rimaz-full-restore-journal.json');
  if (fs.existsSync(journalPath)) throw new Error('An unfinished full restore journal exists; recover it before starting another restore');
  const journal = {
    phase: 'prepared', databasePath, uploadsPath: liveUploadsPath,
    stagedDatabase: databaseFile, stagedUploads: uploadsDirectory,
    recoveryDatabase, recoveryUploads, hadDatabase, hadUploads
  };
  writeRestoreJournal(journalPath, journal);

  let oldDatabaseMoved = false;
  let oldUploadsMoved = false;
  let newDatabaseInstalled = false;
  let newUploadsInstalled = false;
  try {
    if (hadUploads) {
      rename(liveUploadsPath, recoveryUploads);
      oldUploadsMoved = true;
    }
    rename(uploadsDirectory, liveUploadsPath);
    newUploadsInstalled = true;
    if (hadDatabase) {
      rename(databasePath, recoveryDatabase);
      oldDatabaseMoved = true;
    }
    rename(databaseFile, databasePath);
    newDatabaseInstalled = true;
    sync(dataDirectory);
    writeRestoreJournal(journalPath, { ...journal, phase: 'committed' });
    try { fs.unlinkSync(journalPath); sync(dataDirectory); }
    catch (cleanupError) {
      // A committed marker is intentionally retained if cleanup fails. Startup
      // recognizes it and preserves recovery copies instead of rolling back.
      if (cleanupError.code === 'ENOENT') throw cleanupError;
    }
    return {
      databaseRecoveryPath: oldDatabaseMoved ? recoveryDatabase : null,
      uploadsRecoveryPath: oldUploadsMoved ? recoveryUploads : null,
      databaseInstalled: databasePath,
      uploadsInstalled: liveUploadsPath
    };
  } catch (error) {
    const rollbackErrors = [];
    const attempt = fn => { try { fn(); } catch (rollbackError) { rollbackErrors.push(rollbackError); } };
    if (newDatabaseInstalled) attempt(() => fs.unlinkSync(databasePath));
    if (oldDatabaseMoved) attempt(() => fs.renameSync(recoveryDatabase, databasePath));
    if (newUploadsInstalled) attempt(() => fs.rmSync(liveUploadsPath, { recursive: true, force: true }));
    if (oldUploadsMoved) attempt(() => fs.renameSync(recoveryUploads, liveUploadsPath));
    attempt(() => sync(dataDirectory));
    if (rollbackErrors.length) {
      error.rollbackErrors = rollbackErrors;
      error.message += '; full restore rollback was incomplete; startup journal recovery is required';
    } else {
      try { fs.unlinkSync(journalPath); sync(dataDirectory); }
      catch (cleanupError) { if (cleanupError.code !== 'ENOENT') error.journalCleanupError = cleanupError; }
    }
    throw error;
  }
}

function rollbackFullBackupRestore(result) {
  if (!result || typeof result !== 'object') throw new TypeError('A committed full restore result is required');
  if (typeof result.databaseInstalled !== 'string' || typeof result.uploadsInstalled !== 'string') {
    throw new TypeError('Full restore recovery paths are required');
  }
  const databasePath = path.resolve(result.databaseInstalled);
  const uploadsPath = path.resolve(result.uploadsInstalled);
  if (path.dirname(databasePath) !== path.dirname(uploadsPath)) {
    throw new Error('Invalid full restore recovery descriptor');
  }
  const dataDirectory = path.dirname(databasePath);
  const rollbackErrors = [];
  const attempt = fn => { try { fn(); } catch (error) { rollbackErrors.push(error); } };
  if (result.databaseRecoveryPath) {
    attempt(() => fs.unlinkSync(databasePath));
    attempt(() => fs.renameSync(result.databaseRecoveryPath, databasePath));
  } else {
    attempt(() => fs.unlinkSync(databasePath));
  }
  if (result.uploadsRecoveryPath) {
    attempt(() => fs.rmSync(uploadsPath, { recursive: true, force: true }));
    attempt(() => fs.renameSync(result.uploadsRecoveryPath, uploadsPath));
  } else {
    attempt(() => fs.rmSync(uploadsPath, { recursive: true, force: true }));
  }
  attempt(() => syncDirectory(dataDirectory));
  if (rollbackErrors.length) {
    const error = new Error('Full backup restore rollback was incomplete');
    error.rollbackErrors = rollbackErrors;
    throw error;
  }
  return true;
}

module.exports = { commitFullBackupRestore, rollbackFullBackupRestore, recoverFullBackupRestoreJournal };
