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
  const databaseFile = path.resolve(options.databaseFile || '');
  const uploadsDirectory = path.resolve(options.uploadsDirectory || '');
  const databasePath = path.resolve(options.databasePath || '');
  const liveUploadsPath = path.resolve(options.uploadsPath || '');
  if (!databaseFile || !uploadsDirectory || !databasePath || !liveUploadsPath) {
    throw new TypeError('Staged and live database/upload paths are required');
  }
  const dataDirectory = path.dirname(databasePath);
  if (path.dirname(liveUploadsPath) !== dataDirectory ||
      path.dirname(databaseFile) !== dataDirectory &&
      !databaseFile.startsWith(dataDirectory + path.sep) ||
      !uploadsDirectory.startsWith(dataDirectory + path.sep)) {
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

  const suffix = crypto.randomBytes(12).toString('hex');
  const recoveryDatabase = databasePath + '.pre-full-restore-' + suffix;
  const recoveryUploads = liveUploadsPath + '.pre-full-restore-' + suffix;
  let oldDatabaseMoved = false;
  let oldUploadsMoved = false;
  let newDatabaseInstalled = false;
  let newUploadsInstalled = false;

  try {
    if (hadUploads) {
      fs.renameSync(liveUploadsPath, recoveryUploads);
      oldUploadsMoved = true;
    }
    fs.renameSync(uploadsDirectory, liveUploadsPath);
    newUploadsInstalled = true;
    if (hadDatabase) {
      fs.renameSync(databasePath, recoveryDatabase);
      oldDatabaseMoved = true;
    }
    fs.renameSync(databaseFile, databasePath);
    newDatabaseInstalled = true;
    syncDirectory(dataDirectory);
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
    attempt(() => syncDirectory(dataDirectory));
    if (rollbackErrors.length) {
      error.rollbackErrors = rollbackErrors;
      error.message += '; full restore rollback was incomplete';
    }
    throw error;
  }
}

module.exports = { commitFullBackupRestore };
