'use strict';

function registerAnnouncementRoutes(app, dependencies = {}) {
  if (!app || typeof app.post !== 'function' || typeof app.delete !== 'function') {
    throw new TypeError('app must support post and delete route registration');
  }
  const {
    requireAdmin,
    hasPermission,
    crypto,
    db,
    displayName,
    roleOf,
    profile,
    publishAnnouncement,
    scheduleAnnouncementExpiry,
    schedulePermanentAnnouncement,
    removeAnnouncement,
    withChatPersistenceTransaction,
    saveAsync,
    removePublicUploadIfUnreferenced,
    io,
    logger = console
  } = dependencies;
  const required = {
    requireAdmin, hasPermission, crypto, db, displayName, roleOf, profile,
    publishAnnouncement, scheduleAnnouncementExpiry, schedulePermanentAnnouncement,
    removeAnnouncement, withChatPersistenceTransaction, saveAsync,
    removePublicUploadIfUnreferenced, io
  };
  for (const [name, value] of Object.entries(required)) {
    if (value === undefined || value === null) throw new TypeError(name + ' is required');
  }
  if (typeof requireAdmin !== 'function') throw new TypeError('requireAdmin must be a function');
  if (typeof hasPermission !== 'function') throw new TypeError('hasPermission must be a function');
  if (typeof crypto.randomUUID !== 'function') throw new TypeError('crypto.randomUUID is required');
  if (typeof withChatPersistenceTransaction !== 'function') throw new TypeError('withChatPersistenceTransaction must be a function');

  app.post('/api/admin/broadcast', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'announcement_post')) return res.status(403).json({ error: 'ما عندك صلاحية نشر الإعلانات' });
    const text = String(req.body.text || '').trim();
    if (!text) return res.status(400).json({ error: 'نص الإعلان فارغ' });
    const duration = ['5m', '15m'].includes(req.body.duration) ? '15m' : 'permanent';
    const temporary = duration === '15m';
    const title = temporary ? '' : (String(req.body.title || '').trim().slice(0, 60) || 'إعلان إداري');
    const item = temporary
      ? { id: crypto.randomUUID(), text: text.slice(0, 2000), from: req.user.name, displayName: displayName(req.user.name), role: roleOf(req.user), at: Date.now(), duration, profile: profile(req.user.name) }
      : { id: crypto.randomUUID(), title, text: text.slice(0, 2000), from: 'الإدارة', displayName: 'الإدارة', role: 'member', at: Date.now(), duration, profile: {} };
    try {
      item._rankQuotaActor=req.user;
      item._rankQuotaAuthorize=()=>hasPermission(req.user,'announcement_post');
      const published = await publishAnnouncement(item,{register:true});
      if (!published.length) throw new Error('Announcement was not published');
    } catch (error) {
      if(error.code==='ANNOUNCEMENT_PERMISSION_REVOKED')return res.status(403).json({error:'تم سحب صلاحية نشر الإعلانات قبل إتمام العملية'});
      if(error.code==='RANK_QUOTA_EXCEEDED')return res.status(429).json({error:'استنفدت حصة الإعلانات اليومية لهذه الرتبة',limit:error.quota?.limit,used:error.quota?.used});
      logger.error('Announcement publication transaction failed:', error.message);
      return res.status(500).json({ error: 'تعذر حفظ الإعلان ونشره' });
    }
    if (temporary) scheduleAnnouncementExpiry(item);
    else schedulePermanentAnnouncement(item);
    return res.json({ ok: true, announcement: item });
  });

  app.delete('/api/admin/announcement/:id', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'announcement_delete')) return res.status(403).json({ error: 'ما عندك صلاحية حذف الإعلانات' });
    const id = String(req.params.id);
    const existed = (db.announcements || []).some(item => String(item.id) === id);
    let removed;
    try {
      removed = await removeAnnouncement(id);
    } catch (error) {
      logger.error('Announcement deletion transaction failed:', error.message);
      return res.status(500).json({ error: 'تعذر حفظ حذف الإعلان' });
    }
    return res.json({ ok: true, removedMessages: removed.length, existed });
  });

  app.delete('/api/admin/message/:id', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'messages_delete')) return res.status(403).json({ error: 'ما عندك صلاحية حذف الرسائل' });
    const id = req.params.id;
    const result = await withChatPersistenceTransaction(async () => {
      if (!hasPermission(req.user, 'messages_delete')) return { forbidden: true };
      const previousMessages = db.messages;
      const removed = (db.messages || []).filter(message => String(message.id) === String(id));
      db.messages = (db.messages || []).filter(message => String(message.id) !== String(id));
      try {
        await saveAsync();
        return { removed };
      } catch (error) {
        db.messages = previousMessages;
        logger.error('Admin message deletion save failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية حذف الرسائل' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ حذف الرسالة' });
    for (const message of result.removed) {
      if (message?.media?.url) removePublicUploadIfUnreferenced(message.media.url);
    }
    io.emit('message-deleted', { id });
    return res.json({ ok: true });
  });
}

module.exports = { registerAnnouncementRoutes };
