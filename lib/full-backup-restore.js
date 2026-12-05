'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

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

/**
 * Replace the live database and public uploads as one recoverable operation.
 * Both staged paths must be on the same persistent filesystem as the live data.
 * The previous database and uploads directory are intentionally retained on success.
 */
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
  assertRealDirectory(path.dirname(databasePath), 'Database parent');
  assertRealDirectory(path.dirname(liveUploadsPath), 'Uploads parent');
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
      error.message += '; full restore rollback was incomplete';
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

module.exports = { commitFullBackupRestore, rollbackFullBackupRestore };
