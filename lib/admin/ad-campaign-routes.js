'use strict';

function canManageAds(user, isOwner, hasPermission) {
  return !!(user && (isOwner(user) || hasPermission(user, 'ads_manage')));
}

function registerAdCampaignRoutes(app, deps) {
  const {
    requireAdmin, requireAuth, isOwner, hasPermission, db, uploadImage,
    validateUploadedContent, removeUploadedFile, removePublicUploadIfUnreferenced,
    crypto, withChatPersistenceTransaction, saveAsync, subscriptionAudit,
    logger = console
  } = deps;
  if (!app || !db || typeof requireAdmin !== 'function' || typeof requireAuth !== 'function' ||
      typeof isOwner !== 'function' || typeof hasPermission !== 'function' ||
      !uploadImage || typeof uploadImage.single !== 'function' ||
      typeof validateUploadedContent !== 'function' || typeof removeUploadedFile !== 'function' ||
      typeof removePublicUploadIfUnreferenced !== 'function' || !crypto ||
      typeof crypto.randomUUID !== 'function' || typeof withChatPersistenceTransaction !== 'function' ||
      typeof saveAsync !== 'function' || typeof subscriptionAudit !== 'function') {
    throw new TypeError('registerAdCampaignRoutes requires the application route, upload, and persistence dependencies');
  }
  const canManage = user => canManageAds(user, isOwner, hasPermission);

  app.get('/api/admin/ads', requireAdmin, (req, res) => {
    requireAuth(req, res, () => {
      if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحملات الإعلانية' });
      res.set('Cache-Control', 'no-store');
      res.json({ items: db.adCampaigns || [] });
    });
  });

  app.post('/api/admin/ads', requireAdmin, requireAuth,
    (req, res, next) => canManage(req.user) ? next() : res.status(403).json({ error: 'ما عندك صلاحية إدارة الإعلانات' }),
    uploadImage.single('file'), validateUploadedContent('image'), async (req, res) => {
      if (!canManage(req.user)) {
        removeUploadedFile(req.file);
        return res.status(403).json({ error: 'ما عندك صلاحية إدارة الإعلانات' });
      }
      const b = req.body || {}, title = String(b.title || '').trim().slice(0, 60), url = String(b.url || '').trim().slice(0, 500);
      const startsAt = b.startsAt ? Date.parse(b.startsAt) : Date.now(), endsAt = b.endsAt ? Date.parse(b.endsAt) : 0;
      if (title.length < 2) { removeUploadedFile(req.file); return res.status(400).json({ error: 'عنوان الإعلان مطلوب' }); }
      if (url && !/^https?:\/\//i.test(url)) { removeUploadedFile(req.file); return res.status(400).json({ error: 'رابط الإعلان يجب أن يبدأ بـ https:// أو http://' }); }
      if (!Number.isFinite(startsAt) || (b.endsAt && (!Number.isFinite(endsAt) || endsAt <= startsAt))) {
        removeUploadedFile(req.file); return res.status(400).json({ error: 'مدة الحملة غير صحيحة' });
      }
      const image = req.file ? '/uploads/' + req.file.filename : String(b.image || '');
      if (!image) { removeUploadedFile(req.file); return res.status(400).json({ error: 'ارفع صورة الإعلان أولاً' }); }
      const item = {
        id: crypto.randomUUID(), title, url, image, startsAt, endsAt, enabled: b.enabled !== 'false',
        createdAt: Date.now(), createdBy: req.user.name, impressions: 0, clicks: 0
      };
      const result = await withChatPersistenceTransaction(async () => {
        if (!canManage(req.user)) return { forbidden: true };
        const previousCampaigns = db.adCampaigns, previousAudit = db.adminAuditLogs;
        db.adCampaigns = [item, ...(Array.isArray(previousCampaigns) ? previousCampaigns : [])];
        subscriptionAudit(req.user, 'إنشاء حملة إعلانية', item.id, title, '/api/admin/ads');
        try { await saveAsync(); return { ok: true }; }
        catch (error) {
          if (previousCampaigns === undefined) delete db.adCampaigns; else db.adCampaigns = previousCampaigns;
          if (previousAudit === undefined) delete db.adminAuditLogs; else db.adminAuditLogs = previousAudit;
          logger.error('Ad campaign creation failed:', error.message); return { error };
        }
      });
      if (result.forbidden) { removeUploadedFile(req.file); return res.status(403).json({ error: 'ما عندك صلاحية إدارة الإعلانات' }); }
      if (result.error) { removeUploadedFile(req.file); return res.status(500).json({ error: 'تعذر حفظ الحملة' }); }
      return res.json({ ok: true, item });
    });

  app.patch('/api/admin/ads/:id', requireAdmin, requireAuth, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية تعديل الإعلانات' });
    const result = await withChatPersistenceTransaction(async () => {
      const previousCampaigns = db.adCampaigns, previousAudit = db.adminAuditLogs;
      db.adCampaigns = (db.adCampaigns || []).map(x => x.id === req.params.id ? { ...x } : x);
      const item = db.adCampaigns.find(x => x.id === req.params.id);
      if (!item) { if (previousCampaigns === undefined) delete db.adCampaigns; else db.adCampaigns = previousCampaigns; return { missing: true }; }
      if (req.body?.enabled !== undefined) item.enabled = req.body.enabled === true;
      if (req.body?.title !== undefined) item.title = String(req.body.title).trim().slice(0, 60);
      item.updatedAt = Date.now();
      subscriptionAudit(req.user, 'تعديل حملة إعلانية', item.id, item.title, '/api/admin/ads');
      try { await saveAsync(); return { item }; }
      catch (error) {
        if (previousCampaigns === undefined) delete db.adCampaigns; else db.adCampaigns = previousCampaigns;
        if (previousAudit === undefined) delete db.adminAuditLogs; else db.adminAuditLogs = previousAudit;
        logger.error('Ad campaign update failed:', error.message); return { error };
      }
    });
    if (result.missing) return res.status(404).json({ error: 'الحملة غير موجودة' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ الحملة' });
    return res.json({ ok: true, item: result.item });
  });

  app.delete('/api/admin/ads/:id', requireAdmin, requireAuth, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية حذف الإعلانات' });
    const result = await withChatPersistenceTransaction(async () => {
      const previousCampaigns = db.adCampaigns, previousAudit = db.adminAuditLogs;
      const item = (db.adCampaigns || []).find(x => x.id === req.params.id);
      if (!item) return { missing: true };
      db.adCampaigns = (db.adCampaigns || []).filter(x => x.id !== req.params.id);
      subscriptionAudit(req.user, 'حذف حملة إعلانية', item.id, item.title, '/api/admin/ads');
      try { await saveAsync(); return { item }; }
      catch (error) {
        if (previousCampaigns === undefined) delete db.adCampaigns; else db.adCampaigns = previousCampaigns;
        if (previousAudit === undefined) delete db.adminAuditLogs; else db.adminAuditLogs = previousAudit;
        logger.error('Ad campaign deletion failed:', error.message); return { error };
      }
    });
    if (result.missing) return res.status(404).json({ error: 'الحملة غير موجودة' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ الحملة' });
    if (result.item.image?.startsWith('/uploads/')) removePublicUploadIfUnreferenced(result.item.image);
    return res.json({ ok: true });
  });

  app.get('/api/public/ads', (req, res) => {
    const now = Date.now();
    const items = (db.adCampaigns || []).filter(x => x.enabled !== false && Number(x.startsAt || 0) <= now && (!Number(x.endsAt) || Number(x.endsAt) > now))
      .slice(0, 5).map(({ id, title, url, image }) => ({ id, title, url, image }));
    res.set('Cache-Control', 'public, max-age=30');
    res.json({ items });
  });
}

module.exports = { registerAdCampaignRoutes };
