'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SNAPSHOT_DIRECTORY = 'database-snapshots';
const SNAPSHOT_PATTERN = /^snapshot-([a-f0-9-]{36})\.json$/i;
const DEFAULT_MAX_SNAPSHOTS = 20;

function createBackupSnapshotStore(options = {}) {
  const filesystem = options.fs || fs;
  const pathImpl = options.path || path;
  const cryptoImpl = options.crypto || crypto;
  const writeJson = options.writeJson;
  const validateJsonFile = options.validateJsonFile;
  const dataDirectory = options.dataDirectory;
  const maxSnapshots = Number.isSafeInteger(options.maxSnapshots)
    ? Math.max(1, Math.min(100, options.maxSnapshots))
    : DEFAULT_MAX_SNAPSHOTS;
  const maxSnapshotBytes = Number.isSafeInteger(options.maxSnapshotBytes)
    ? Math.max(1024, options.maxSnapshotBytes)
    : 100 * 1024 * 1024;
  const maxTotalBytes = Number.isSafeInteger(options.maxTotalBytes)
    ? Math.max(maxSnapshotBytes, options.maxTotalBytes)
    : 512 * 1024 * 1024;

  if (typeof dataDirectory !== 'string' || !dataDirectory ||
      typeof writeJson !== 'function' || typeof validateJsonFile !== 'function' ||
      typeof cryptoImpl.randomUUID !== 'function') {
    throw new TypeError('Backup snapshot store requires a data directory and JSON persistence helpers');
  }

  const directory = pathImpl.join(dataDirectory, SNAPSHOT_DIRECTORY);
  let initialized = false;

  function ensureDirectory() {
    filesystem.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const stat = filesystem.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error('Snapshot storage path is not a safe directory');
    }
    try { filesystem.chmodSync(directory, 0o700); } catch (_) {}
    if (initialized) return;
    // If the process stopped between staging a deletion and committing its audit
    // record, prefer recovering the snapshot over silently losing a recovery point.
    for (const entry of filesystem.readdirSync(directory, { withFileTypes: true })) {
      const deleting = /^\.snapshot-([a-f0-9-]{36})\.deleting$/i.exec(entry.name);
      const temporary = /^\.snapshot-[a-f0-9-]{36}\.tmp$/i.test(entry.name);
      if (!deleting && !temporary) continue;
      const fullPath = pathImpl.join(directory, entry.name);
      try {
        const itemStat = filesystem.lstatSync(fullPath);
        if (itemStat.isSymbolicLink() || !itemStat.isFile()) continue;
        if (deleting) {
          const restoredPath = pathImpl.join(directory, 'snapshot-' + deleting[1] + '.json');
          if (filesystem.existsSync(restoredPath)) filesystem.unlinkSync(fullPath);
          else filesystem.renameSync(fullPath, restoredPath);
        } else if (Date.now() - itemStat.mtimeMs > 24 * 60 * 60 * 1000) {
          filesystem.unlinkSync(fullPath);
        }
      } catch (_) {}
    }
    initialized = true;
  }

  function list() {
    ensureDirectory();
    const entries = filesystem.readdirSync(directory, { withFileTypes: true });
    const snapshots = [];
    for (const entry of entries) {
      const match = SNAPSHOT_PATTERN.exec(entry.name);
      if (!match || !entry.isFile()) continue;
      const fullPath = pathImpl.join(directory, entry.name);
      try {
        const stat = filesystem.lstatSync(fullPath);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        snapshots.push({
          id: match[1],
          createdAt: stat.mtime.toISOString(),
          sizeBytes: stat.size
        });
      } catch (_) {}
    }
    return snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  function create(database, appVersion = 'unknown') {
    if (!database || typeof database !== 'object' || Array.isArray(database)) {
      throw new TypeError('A database snapshot is required');
    }
    ensureDirectory();
    const existing = list();
    if (existing.length >= maxSnapshots) {
      const error = new Error('وصل سجل النسخ إلى الحد الأعلى؛ احذف نسخة قديمة قبل إنشاء نسخة جديدة');
      error.code = 'SNAPSHOT_LIMIT';
      throw error;
    }
    const existingBytes = existing.reduce((total, item) => total + item.sizeBytes, 0);
    if (existingBytes >= maxTotalBytes) {
      const error = new Error('وصل التخزين المخصص للنسخ إلى الحد الأعلى؛ احذف نسخة قديمة قبل إنشاء نسخة جديدة');
      error.code = 'SNAPSHOT_STORAGE_LIMIT';
      throw error;
    }

    const id = cryptoImpl.randomUUID();
    const target = pathImpl.join(directory, 'snapshot-' + id + '.json');
    const temporary = pathImpl.join(directory, '.snapshot-' + id + '.tmp');
    const payload = {
      format: 'rimaz-database-backup',
      version: 1,
      createdAt: new Date().toISOString(),
      appVersion: String(appVersion || 'unknown').slice(0, 40),
      database: { ...database, sessions: {}, privateMessages: [] }
    };
    let fd = null;
    try {
      fd = filesystem.openSync(temporary, 'wx', 0o600);
      writeJson(fd, payload, { space: 2 });
      filesystem.fsyncSync(fd);
      filesystem.closeSync(fd);
      fd = null;
      const temporaryStat = filesystem.statSync(temporary);
      if (temporaryStat.size > maxSnapshotBytes || existingBytes + temporaryStat.size > maxTotalBytes) {
        const error = new Error('حجم النسخة يتجاوز الحد المسموح للتخزين؛ لم يتم حفظها');
        error.code = 'SNAPSHOT_SIZE_LIMIT';
        throw error;
      }
      validateJsonFile(temporary);
      filesystem.renameSync(temporary, target);
      try {
        const dirFd = filesystem.openSync(directory, 'r');
        try { filesystem.fsyncSync(dirFd); } finally { filesystem.closeSync(dirFd); }
      } catch (_) {}
      const stat = filesystem.statSync(target);
      return { id, createdAt: stat.mtime.toISOString(), sizeBytes: stat.size };
    } catch (error) {
      if (fd !== null) { try { filesystem.closeSync(fd); } catch (_) {} }
      try { filesystem.unlinkSync(temporary); } catch (_) {}
      throw error;
    }
  }

  function resolve(id) {
    const value = String(id || '');
    if (!/^[a-f0-9-]{36}$/i.test(value)) return null;
    const filePath = pathImpl.join(directory, 'snapshot-' + value + '.json');
    try {
      const stat = filesystem.lstatSync(filePath);
      if (!stat.isFile() || stat.isSymbolicLink()) return null;
      return filePath;
    } catch (_) {
      return null;
    }
  }

  function stageRemove(id) {
    ensureDirectory();
    const filePath = resolve(id);
    if (!filePath) return null;
    const stagedPath = pathImpl.join(directory, '.snapshot-' + String(id) + '.deleting');
    filesystem.renameSync(filePath, stagedPath);
    return Object.freeze({ id: String(id), filePath, stagedPath });
  }

  function rollbackRemove(staged) {
    if (!staged || typeof staged.filePath !== 'string' || typeof staged.stagedPath !== 'string') return false;
    if (!filesystem.existsSync(staged.stagedPath)) return false;
    filesystem.renameSync(staged.stagedPath, staged.filePath);
    return true;
  }

  function finalizeRemove(staged) {
    if (!staged || typeof staged.stagedPath !== 'string') return false;
    try { filesystem.unlinkSync(staged.stagedPath); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    try {
      const dirFd = filesystem.openSync(directory, 'r');
      try { filesystem.fsyncSync(dirFd); } finally { filesystem.closeSync(dirFd); }
    } catch (_) {}
    return true;
  }

  function remove(id) {
    const staged = stageRemove(id);
    return staged ? finalizeRemove(staged) : false;
  }

  return Object.freeze({ directory, list, create, resolve, remove, stageRemove, rollbackRemove, finalizeRemove, maxSnapshots, maxSnapshotBytes, maxTotalBytes });
}

module.exports = {
  createBackupSnapshotStore,
  SNAPSHOT_DIRECTORY,
  DEFAULT_MAX_SNAPSHOTS
};
