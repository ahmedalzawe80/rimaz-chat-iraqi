'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { extractFullBackupArchive } = require('../full-backup-archive');
const { inspectDatabaseRestoreFile } = require('../restore-inspector');
const { auditReferencedUploads, collectReferencedUploadNames } = require('../backup-media-snapshot');
const { commitFullBackupRestore } = require('../full-backup-restore');

const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
const MAX_DATABASE_BYTES = 20 * 1024 * 1024;
const PREVIEW_TTL_MS = 5 * 60 * 1000;

function hashFile(filePath) {
  const stat = fs.lstatSync(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Restore preview manifest contains a non-regular file');
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let position = 0;
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, buffer.length, position);
      if (!read) break;
      hash.update(buffer.subarray(0, read));
      position += read;
    }
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

function buildManifest(databaseFile, uploadsDirectory, mediaFiles) {
  const files = [{ name: 'data.json', size: fs.statSync(databaseFile).size, sha256: hashFile(databaseFile) }];
  for (const media of mediaFiles.slice().sort((a, b) => a.name.localeCompare(b.name))) {
    files.push({ name: 'uploads/' + media.name, size: fs.statSync(media.path).size, sha256: hashFile(media.path) });
  }
  return crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex');
}

function safeRemoveTree(directory, root) {
  if (!directory) return;
  const resolved = path.resolve(directory), base = path.resolve(root);
  const relative = path.relative(base, resolved);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return;
  try {
    const stat = fs.lstatSync(resolved);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return;
    fs.rmSync(resolved, { recursive: true, force: true });
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

function registerFullBackupRestoreRoutes(app, dependencies = {}) {
  const {
    requireAdmin, isOwner, hasPermission, upload, uploadGate,
    stagingDirectory, dataDirectory, databasePath, uploadsPath,
    defaults, readJsonFile, writeJsonSync, validateDatabaseRestoreData,
    restoreContainsOwner, normalizeName, configuredOwnerName,
    getDatabase, setDatabase, withChatPersistenceTransaction,
    afterRestore, logger = console,
    now = Date.now,
    extractArchive = extractFullBackupArchive,
    inspectDatabase = inspectDatabaseRestoreFile,
    auditUploads = auditReferencedUploads,
    collectUploads = collectReferencedUploadNames,
    commitRestore = commitFullBackupRestore
  } = dependencies;
  if (!app || typeof app.post !== 'function' || typeof requireAdmin !== 'function' ||
      typeof isOwner !== 'function' || typeof hasPermission !== 'function' ||
      !upload || typeof upload.single !== 'function' || typeof uploadGate !== 'function' ||
      ![stagingDirectory, dataDirectory, databasePath, uploadsPath].every(x => typeof x === 'string' && x) ||
      typeof defaults !== 'function' || typeof readJsonFile !== 'function' ||
      typeof writeJsonSync !== 'function' || typeof validateDatabaseRestoreData !== 'function' ||
      typeof restoreContainsOwner !== 'function' || typeof normalizeName !== 'function' ||
      typeof getDatabase !== 'function' || typeof setDatabase !== 'function' ||
      typeof withChatPersistenceTransaction !== 'function' || typeof afterRestore !== 'function') {
    throw new TypeError('Full backup restore routes require complete storage, validation, and runtime dependencies');
  }

  const persistentRoot = path.resolve(dataDirectory);
  if (path.dirname(path.resolve(databasePath)) !== persistentRoot ||
      path.dirname(path.resolve(uploadsPath)) !== persistentRoot ||
      !path.relative(persistentRoot, path.resolve(stagingDirectory)) ||
      path.relative(persistentRoot, path.resolve(stagingDirectory)).startsWith('..') ||
      path.isAbsolute(path.relative(persistentRoot, path.resolve(stagingDirectory)))) {
    throw new Error('Full restore paths must remain inside the persistent data directory');
  }
  const pending = new Map();
  const maxPending = 2;
  const authorize = user => isOwner(user) || hasPermission(user, 'site_admin');
  const discard = (token, item = pending.get(token)) => {
    pending.delete(token);
    if (item?.stagingRoot) safeRemoveTree(item.stagingRoot, stagingDirectory);
    if (item?.archivePath) {
      try { fs.unlinkSync(item.archivePath); } catch (error) { if (error.code !== 'ENOENT') logger.warn('Full restore archive cleanup failed:', error.message); }
    }
  };
  const purge = () => {
    const current = now();
    for (const [token, item] of pending) if (item.expiresAt <= current) discard(token, item);
  };
  const pendingCleanupTimer = setInterval(purge, 30 * 1000);
  pendingCleanupTimer.unref?.();
  const discardAll = () => {
    for (const [token, item] of pending) discard(token, item);
  };

  app.post('/api/admin/restore/full/preview', requireAdmin, uploadGate, (req, res) => {
    if (!authorize(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية استعادة النسخة الكاملة' });
    purge();
    if (pending.size >= maxPending) return res.status(429).json({ error: 'توجد معاينات استعادة كاملة قيد الانتظار؛ أكمل إحداها أو انتظر انتهاء صلاحيتها' });
    upload.single('backup')(req, res, async error => {
      if (error) return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'حجم الأرشيف أكبر من 512MB' : (error.message || 'تعذر استقبال الأرشيف') });
      if (!req.file) return res.status(400).json({ error: 'اختر أرشيف TAR.GZ أولاً' });
      const archivePath = req.file.path;
      let stagingRoot = '';
      try {
        if (path.dirname(path.resolve(archivePath)) !== path.resolve(stagingDirectory)) throw new Error('Uploaded archive is outside the private restore staging directory');
        const stagingStat = fs.lstatSync(stagingDirectory);
        if (!stagingStat.isDirectory() || stagingStat.isSymbolicLink()) throw new Error('Restore staging directory is not a safe directory');
        const stat = fs.lstatSync(archivePath);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 2 || stat.size > MAX_ARCHIVE_BYTES) throw new Error('ملف الأرشيف غير صالح أو يتجاوز الحجم المسموح');
        const fd = fs.openSync(archivePath, 'r');
        let signature;
        try { signature = Buffer.alloc(2); fs.readSync(fd, signature, 0, 2, 0); } finally { fs.closeSync(fd); }
        if (signature[0] !== 0x1f || signature[1] !== 0x8b) throw new Error('الملف ليس أرشيف GZIP صالحاً');
        try { fs.chmodSync(archivePath, 0o600); } catch (_) {}
        const token = crypto.randomBytes(32).toString('hex');
        stagingRoot = path.join(stagingDirectory, 'full-preview-' + process.pid + '-' + token);
        const extracted = await extractArchive(archivePath, stagingRoot, { maxCompressedBytes: MAX_ARCHIVE_BYTES });
        const inspected = inspectDatabase(extracted.databaseFile, {
          template: defaults(), maxBytes: MAX_DATABASE_BYTES,
          configuredOwnerName: configuredOwnerName || '', normalizeName
        });
        const parsed = readJsonFile(extracted.databaseFile, { maxBytes: MAX_DATABASE_BYTES });
        const checked = validateDatabaseRestoreData(parsed);
        const protectedOwner = configuredOwnerName || 'owner';
        if (!restoreContainsOwner(checked.clean, protectedOwner)) throw new Error('النسخة لا تحتوي حساب صاحب الموقع؛ رُفضت لحماية إمكانية الدخول للإدارة');
        const mediaAudit = auditUploads({ database: checked.clean, uploadDirectory: extracted.uploadsDirectory, maxResults: 500 });
        if (mediaAudit.missingCount || mediaAudit.invalidCount || mediaAudit.unreadableCount || mediaAudit.truncated) {
          throw new Error('فشل فحص سلامة الصور والوسائط داخل الأرشيف؛ لن يتم السماح بالاستعادة');
        }
        const referenced = collectUploads(checked.clean).sort();
        const archived = extracted.mediaFiles.map(item => item.name).sort();
        if (referenced.length !== archived.length || referenced.some((name, index) => name !== archived[index])) {
          throw new Error('محتويات مجلد الوسائط لا تطابق مراجع قاعدة البيانات؛ الأرشيف مرفوض');
        }

        const stagedDatabaseFile = path.join(stagingRoot, 'data.json');
        let stagedFd = null;
        try {
          stagedFd = fs.openSync(stagedDatabaseFile, 'wx', 0o600);
          writeJsonSync(stagedFd, { ...checked.clean, sessions: {}, privateMessages: [] }, { space: 2 });
          fs.fsyncSync(stagedFd);
          fs.closeSync(stagedFd); stagedFd = null;
          const dirFd = fs.openSync(stagingRoot, 'r');
          try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
        } catch (writeError) {
          if (stagedFd !== null) try { fs.closeSync(stagedFd); } catch (_) {}
          throw writeError;
        }
        const manifest = buildManifest(stagedDatabaseFile, extracted.uploadsDirectory, extracted.mediaFiles);
        const owner = normalizeName(req.user.name);
        const item = {
          owner, archivePath, stagingRoot, stagedDatabaseFile,
          stagedUploadsDirectory: extracted.uploadsDirectory,
          mediaFiles: extracted.mediaFiles, manifest,
          summary: { ...inspected, mediaFiles: extracted.mediaFiles.length, mediaBytes: extracted.mediaBytes },
          expiresAt: now() + PREVIEW_TTL_MS
        };
        pending.set(token, item);
        res.set('Cache-Control', 'no-store');
        return res.json({
          ok: true, token, expiresInSeconds: PREVIEW_TTL_MS / 1000,
          summary: item.summary,
          warning: 'سيتم استبدال قاعدة البيانات ومجلد الصور العامة بالكامل. الجلسات النشطة والرسائل الخاصة المؤقتة والوسائط الخاصة لا تدخل في هذا الأرشيف.'
        });
      } catch (previewError) {
        if (stagingRoot) {
          try { safeRemoveTree(stagingRoot, stagingDirectory); } catch (cleanupError) { previewError.cleanupError = cleanupError; }
        }
        try { fs.unlinkSync(archivePath); } catch (_) {}
        logger.warn('Full backup restore preview rejected:', previewError.message);
        return res.status(400).json({ error: previewError.message || 'الأرشيف غير صالح للاستعادة' });
      }
    });
  });

  app.post('/api/admin/restore/full/confirm', requireAdmin, async (req, res) => {
    if (!authorize(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية استعادة النسخة الكاملة' });
    purge();
    const token = String(req.body?.token || '');
    const confirmation = String(req.body?.confirmation || '');
    const item = pending.get(token);
    if (!item || item.owner !== normalizeName(req.user.name)) return res.status(400).json({ error: 'انتهت صلاحية المعاينة؛ ارفع الأرشيف مرة ثانية' });
    if (confirmation !== 'استعادة ريماز') return res.status(400).json({ error: 'اكتب عبارة استعادة ريماز للتأكيد' });

    try {
      const restoreOutcome = await withChatPersistenceTransaction(async () => {
        // Permissions can be revoked while this destructive operation waits for the persistence lock.
        if (!authorize(req.user)) return { forbidden: true };
        const current = pending.get(token);
        if (current !== item || item.expiresAt <= now()) throw new Error('انتهت صلاحية المعاينة؛ ارفع الأرشيف مرة ثانية');
        if (buildManifest(item.stagedDatabaseFile, item.stagedUploadsDirectory, item.mediaFiles) !== item.manifest) {
          throw new Error('تغيرت ملفات المعاينة بعد فحصها؛ أعد رفع الأرشيف');
        }
        const parsed = readJsonFile(item.stagedDatabaseFile, { maxBytes: MAX_DATABASE_BYTES });
        const checked = validateDatabaseRestoreData({ format: 'rimaz-database-backup', version: 1, database: parsed });
        if (!restoreContainsOwner(checked.clean, configuredOwnerName || 'owner')) {
          throw new Error('النسخة لا تحتوي حساب صاحب الموقع؛ رُفضت لحماية إمكانية الدخول للإدارة');
        }
        const mediaAudit = auditReferencedUploads({ database: checked.clean, uploadDirectory: item.stagedUploadsDirectory, maxResults: 500 });
        if (mediaAudit.missingCount || mediaAudit.invalidCount || mediaAudit.unreadableCount || mediaAudit.truncated) {
          throw new Error('فشل فحص سلامة الصور والوسائط قبل التأكيد؛ أُلغيت الاستعادة');
        }

        const previousAudit = checked.clean.adminAuditLogs;
        checked.clean.adminAuditLogs = [{
          id: crypto.randomUUID(), at: now(), actor: String(req.user.name || 'المالك').slice(0, 32),
          method: 'POST', path: '/api/admin/restore/full/confirm', status: 200,
          action: 'استعادة نسخة كاملة', target: token.slice(0, 12)
        }, ...(Array.isArray(previousAudit) ? previousAudit : [])].slice(0, 500);
        checked.clean.sessions = {};
        checked.clean.privateMessages = [];

        const auditTemp = item.stagedDatabaseFile + '.confirm.tmp';
        let fd = null;
        try {
          fd = fs.openSync(auditTemp, 'wx', 0o600);
          writeJsonSync(fd, checked.clean, { space: 2 });
          fs.fsyncSync(fd);
          fs.closeSync(fd); fd = null;
          fs.renameSync(auditTemp, item.stagedDatabaseFile);
          const dirFd = fs.openSync(item.stagingRoot, 'r');
          try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
        } catch (writeError) {
          if (fd !== null) try { fs.closeSync(fd); } catch (_) {}
          try { fs.unlinkSync(auditTemp); } catch (_) {}
          throw writeError;
        }

        const restoreResult = commitRestore({
          databaseFile: item.stagedDatabaseFile,
          uploadsDirectory: item.stagedUploadsDirectory,
          databasePath, uploadsPath
        });
        try {
          const restored = readJsonFile(databasePath, { maxBytes: MAX_DATABASE_BYTES });
          const finalChecked = validateDatabaseRestoreData({ format: 'rimaz-database-backup', version: 1, database: restored });
          if (!restoreContainsOwner(finalChecked.clean, configuredOwnerName || req.user.name || 'owner')) {
            throw new Error('تعذر التحقق من حساب المالك بعد تثبيت النسخة');
          }
          setDatabase(finalChecked.clean);
          await afterRestore();
          for (const [otherToken, otherItem] of pending) discard(otherToken, otherItem);
          try { safeRemoveTree(item.stagingRoot, stagingDirectory); } catch (cleanupError) { logger.warn('Full restore staging cleanup failed:', cleanupError.message); }
          try { fs.unlinkSync(item.archivePath); } catch (_) {}
          res.set('Cache-Control', 'no-store');
          res.json({ ok: true, message: 'تمت استعادة قاعدة البيانات ووسائط الموقع العامة. تم إنهاء الجلسات النشطة.', recoveryFilesRetained: true });
        } catch (activationError) {
          // The journal is already committed and old recovery copies are retained.
          // Do not attempt an unsafe in-process rollback after the commit marker.
          // Fail closed: leave the journal/recovery artifacts for operator recovery.
          logger.error('Full restore committed but runtime activation failed:', activationError);
          for (const [otherToken, otherItem] of pending) discard(otherToken, otherItem);
          try { safeRemoveTree(item.stagingRoot, stagingDirectory); } catch (_) {}
          try { fs.unlinkSync(item.archivePath); } catch (_) {}
          throw activationError;
        }
        return restoreResult;
      });
      if (restoreOutcome?.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية استعادة النسخة الكاملة' });
    } catch (confirmError) {
      logger.error('Full backup restore confirmation failed:', confirmError);
      return res.status(500).json({ error: 'فشلت الاستعادة أو تفعيل البيانات الجديدة. احتفظ بملفات الاسترداد ولا تحاول حذفها.' });
    }
  });

  return Object.freeze({ pending, discardAll });
}

module.exports = { registerFullBackupRestoreRoutes, hashFile, buildManifest, MAX_ARCHIVE_BYTES, MAX_DATABASE_BYTES };
