'use strict';

const fs = require('node:fs');

function registerBackupSnapshotRoutes(app, dependencies) {
  const {
    requireAdmin,
    hasPermission,
    store,
    db,
    crypto,
    withChatPersistenceTransaction,
    saveAsync,
    appVersion = 'unknown',
    logger = console
  } = dependencies || {};

  if (!app || typeof app.get !== 'function' || typeof app.post !== 'function' ||
      typeof app.delete !== 'function' || typeof requireAdmin !== 'function' ||
      typeof hasPermission !== 'function' || !store || typeof store.list !== 'function' ||
      typeof store.create !== 'function' || typeof store.resolve !== 'function' ||
      typeof store.stageRemove !== 'function' || typeof store.rollbackRemove !== 'function' ||
      typeof store.finalizeRemove !== 'function' || !db || typeof crypto?.randomUUID !== 'function' ||
      typeof withChatPersistenceTransaction !== 'function' || typeof saveAsync !== 'function') {
    throw new TypeError('Backup snapshot routes require authorization, storage, and persistence dependencies');
  }

  app.get('/api/admin/backup/snapshots', requireAdmin, (req, res) => {
    if (!hasPermission(req.user, 'backup_manage')) return res.status(403).json({ error: 'ما عندك صلاحية إدارة سجل النسخ' });
    try {
      res.set('Cache-Control', 'no-store');
      return res.json({ items: store.list(), maxSnapshots: store.maxSnapshots, maxSnapshotBytes: store.maxSnapshotBytes, maxTotalBytes: store.maxTotalBytes });
    } catch (error) {
      logger.error('Backup snapshot listing failed:', error);
      return res.status(500).json({ error: 'تعذر قراءة سجل النسخ' });
    }
  });

  app.post('/api/admin/backup/snapshots', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'backup_manage')) return res.status(403).json({ error: 'ما عندك صلاحية إنشاء نسخة محفوظة' });
    try {
      const record = await withChatPersistenceTransaction(async () => {
        // Permission can be revoked while this request waits for the persistence lock.
        if (!hasPermission(req.user, 'backup_manage')) return { forbidden: true };
        const created = store.create(db, appVersion);
        const previousAudit = db.adminAuditLogs;
        db.adminAuditLogs = [{
          id: crypto.randomUUID(), at: Date.now(), actor: String(req.user.name || 'المالك').slice(0, 32),
          method: 'POST', path: '/api/admin/backup/snapshots', status: 200,
          action: 'إنشاء نسخة قاعدة بيانات', target: created.id
        }, ...(Array.isArray(previousAudit) ? previousAudit : [])].slice(0, 500);
        try {
          await saveAsync();
          return created;
        } catch (error) {
          if (previousAudit === undefined) delete db.adminAuditLogs;
          else db.adminAuditLogs = previousAudit;
          const staged = store.stageRemove(created.id);
          if (staged) store.finalizeRemove(staged);
          throw error;
        }
      });
      if (record.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إنشاء نسخة محفوظة' });
      return res.status(201).json({ ok: true, snapshot: record });
    } catch (error) {
      if (error.code === 'SNAPSHOT_LIMIT' || error.code === 'SNAPSHOT_STORAGE_LIMIT') return res.status(409).json({ error: error.message });
      if (error.code === 'SNAPSHOT_SIZE_LIMIT') return res.status(413).json({ error: error.message });
      logger.error('Managed database snapshot creation failed:', error);
      return res.status(500).json({ error: 'تعذر إنشاء النسخة المحفوظة؛ لم يتم حذف أي نسخة قديمة' });
    }
  });

  app.get('/api/admin/backup/snapshots/:id/download', requireAdmin, (req, res) => {
    if (!hasPermission(req.user, 'backup_manage')) return res.status(403).json({ error: 'ما عندك صلاحية تنزيل النسخ المحفوظة' });
    const file = store.resolve(req.params.id);
    if (!file) return res.status(404).json({ error: 'النسخة غير موجودة' });
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Content-Type', 'application/json; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="rimaz-snapshot-' + req.params.id + '.json"');
    const stream = fs.createReadStream(file);
    stream.once('error', error => {
      logger.error('Managed snapshot download failed:', error);
      if (!res.headersSent) res.status(500).json({ error: 'تعذر تنزيل النسخة' });
      else res.destroy(error);
    });
    res.once('close', () => { if (!stream.destroyed) stream.destroy(); });
    return stream.pipe(res);
  });

  app.delete('/api/admin/backup/snapshots/:id', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'backup_manage')) return res.status(403).json({ error: 'ما عندك صلاحية حذف النسخ المحفوظة' });
    try {
      const result = await withChatPersistenceTransaction(async () => {
        // Recheck inside the lock so a queued deletion cannot outlive a revoked permission.
        if (!hasPermission(req.user, 'backup_manage')) return { forbidden: true };
        const staged = store.stageRemove(req.params.id);
        if (!staged) return { missing: true };
        const previousAudit = db.adminAuditLogs;
        db.adminAuditLogs = [{
          id: crypto.randomUUID(), at: Date.now(), actor: String(req.user.name || 'المالك').slice(0, 32),
          method: 'DELETE', path: '/api/admin/backup/snapshots/' + staged.id, status: 200,
          action: 'حذف نسخة قاعدة بيانات', target: staged.id
        }, ...(Array.isArray(previousAudit) ? previousAudit : [])].slice(0, 500);
        try {
          await saveAsync();
        } catch (error) {
          if (previousAudit === undefined) delete db.adminAuditLogs;
          else db.adminAuditLogs = previousAudit;
          store.rollbackRemove(staged);
          throw error;
        }
        store.finalizeRemove(staged);
        return { deleted: true };
      });
      if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية حذف النسخ المحفوظة' });
      if (result.missing) return res.status(404).json({ error: 'النسخة غير موجودة' });
      return res.json({ ok: true });
    } catch (error) {
      logger.error('Managed database snapshot deletion failed:', error);
      return res.status(500).json({ error: 'تعذر حذف النسخة أو حفظ سجل العملية؛ تمت محاولة إرجاعها' });
    }
  });
}

module.exports = { registerBackupSnapshotRoutes };
