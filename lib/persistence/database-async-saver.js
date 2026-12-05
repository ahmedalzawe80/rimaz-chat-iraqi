'use strict';

function createDatabaseAsyncSaver({
  fsImpl, cryptoImpl, getDataDirectory, getDatabaseFile, getSyncGeneration, getDatabase,
  cloneDatabaseSnapshot, writeJsonAsync, validateJsonFileAsync,
  refreshLastKnownGoodDatabaseAsync, recordDatabaseSaveDiagnostic,
  logger = console, now = Date.now, processId = process.pid
} = {}) {
  if (!fsImpl?.promises) throw new TypeError('fsImpl must provide promise-based filesystem operations');
  if (typeof cryptoImpl?.randomBytes !== 'function') throw new TypeError('cryptoImpl must provide randomBytes');
  const dependencies = {
    getDataDirectory, getDatabaseFile, getSyncGeneration, getDatabase,
    cloneDatabaseSnapshot, writeJsonAsync, validateJsonFileAsync,
    refreshLastKnownGoodDatabaseAsync, recordDatabaseSaveDiagnostic
  };
  for (const [name, value] of Object.entries(dependencies)) {
    if (typeof value !== 'function') throw new TypeError(name + ' must be a function');
  }
  if (typeof now !== 'function' || !Number.isSafeInteger(processId)) {
    throw new TypeError('clock and process ID dependencies are invalid');
  }

  let saveQueue = Promise.resolve();

  async function persistSnapshot(snapshot, syncGeneration, startedAt, phases) {
    const dataDirectory = getDataDirectory();
    const databaseFile = getDatabaseFile();
    const tempFile = databaseFile + '.' + processId + '.' + cryptoImpl.randomBytes(6).toString('hex') + '.tmp';
    let handle = null, bytes = 0, error = null;
    try {
      if (syncGeneration !== getSyncGeneration()) return false;
      await fsImpl.promises.mkdir(dataDirectory, { recursive: true });
      handle = await fsImpl.promises.open(tempFile, 'wx', 0o600);
      let phaseAt = now();
      bytes = await writeJsonAsync(handle, snapshot);
      phases.serializeAndWriteMs = now() - phaseAt;
      phaseAt = now();
      await handle.sync();
      phases.fileSyncMs = now() - phaseAt;
      await handle.close();
      handle = null;
      phaseAt = now();
      await validateJsonFileAsync(tempFile);
      phases.validationMs = now() - phaseAt;
      phaseAt = now();
      await refreshLastKnownGoodDatabaseAsync(syncGeneration);
      phases.backupMs = now() - phaseAt;
      if (syncGeneration !== getSyncGeneration()) {
        await fsImpl.promises.unlink(tempFile).catch(() => {});
        return false;
      }
      phaseAt = now();
      // Keep the generation fence and atomic replacement in one event-loop turn.
      fsImpl.renameSync(tempFile, databaseFile);
      try {
        const directory = await fsImpl.promises.open(dataDirectory, 'r');
        try { await directory.sync(); } finally { await directory.close(); }
      } catch (syncError) {
        logger.error('Database directory sync unavailable after asynchronous atomic replacement:', syncError.message);
      }
      phases.renameAndDirectorySyncMs = now() - phaseAt;
      return true;
    } catch (caught) {
      if (handle) { try { await handle.close(); } catch (_) {} }
      try { await fsImpl.promises.unlink(tempFile); } catch (_) {}
      // A later synchronous commit already contains current state; never roll it back.
      if (syncGeneration !== getSyncGeneration()) return false;
      error = caught;
      throw caught;
    } finally {
      recordDatabaseSaveDiagnostic(startedAt, phases, bytes, error);
    }
  }

  function saveAsync() {
    const startedAt = now(), phases = {};
    const syncGeneration = getSyncGeneration();
    const queuedAt = now();
    const operation = saveQueue.then(() => {
      phases.queueWaitMs = now() - queuedAt;
      if (syncGeneration !== getSyncGeneration()) {
        recordDatabaseSaveDiagnostic(startedAt, phases, 0, null);
        return false;
      }
      let snapshot;
      try {
        const cloneStartedAt = now();
        snapshot = cloneDatabaseSnapshot({ ...getDatabase(), privateMessages: [] });
        phases.snapshotCloneMs = now() - cloneStartedAt;
      } catch (error) {
        recordDatabaseSaveDiagnostic(startedAt, phases, 0, error);
        throw error;
      }
      return persistSnapshot(snapshot, syncGeneration, startedAt, phases);
    });
    saveQueue = operation.catch(() => {});
    return operation;
  }

  return { saveAsync };
}

function createCommittedSave(saveAsync) {
  if (typeof saveAsync !== 'function') throw new TypeError('saveAsync must be a function');

  return async function saveCommitted() {
    const committed = await saveAsync();
    if (committed !== true) {
      throw new Error('Database snapshot was superseded before durable commit');
    }
    return true;
  };
}

module.exports = { createDatabaseAsyncSaver, createCommittedSave };
