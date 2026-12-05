'use strict';

function registerSiteSettingsRoutes(app, dependencies) {
  if (!app || typeof app.get !== 'function' || typeof app.put !== 'function' ||
      !dependencies || typeof dependencies.requireAdmin !== 'function' ||
      typeof dependencies.isOwner !== 'function' || typeof dependencies.hasPermission !== 'function' ||
      !dependencies.db || typeof dependencies.withChatPersistenceTransaction !== 'function' ||
      !dependencies.crypto || typeof dependencies.crypto.randomUUID !== 'function' ||
      typeof dependencies.saveAsync !== 'function' || !dependencies.io || typeof dependencies.io.emit !== 'function') {
    throw new TypeError('registerSiteSettingsRoutes requires authorization, persistence, and event dependencies');
  }
  const {
    requireAdmin,
    isOwner,
    hasPermission,
    db,
    DEFAULT_SITE_MODULES,
    withChatPersistenceTransaction,
    crypto,
    saveAsync,
    io,
    logger = console
  } = dependencies;

  app.get('/api/public/settings', (req, res) => {
    const settings = db.siteSettings || {};
    res.set('Cache-Control', 'no-store');
    return res.json({
      siteName: settings.siteName || 'دردشة ريماز عراقية',
      tagline: settings.tagline || '',
      notice: settings.notice || '',
      allowRegistration: settings.allowRegistration !== false,
      allowGuests: settings.allowGuests !== false,
      modules: { ...(settings.modules || {}) }
    });
  });

  app.get('/api/admin/site-settings', requireAdmin, (req, res) => {
    if (!isOwner(req.user) && !hasPermission(req.user, 'site_admin')) {
      return res.status(403).json({ error: 'ما عندك صلاحية إدارة الموقع' });
    }
    res.set('Cache-Control', 'no-store');
    return res.json({ settings: db.siteSettings || {} });
  });

  app.put('/api/admin/site-settings', requireAdmin, async (req, res) => {
    if (!isOwner(req.user) && !hasPermission(req.user, 'site_admin')) {
      return res.status(403).json({ error: 'ما عندك صلاحية إدارة الموقع' });
    }

    const body = req.body || {};
    const modules = { ...(db.siteSettings?.modules || DEFAULT_SITE_MODULES) };
    for (const key of Object.keys(DEFAULT_SITE_MODULES)) {
      if (Object.prototype.hasOwnProperty.call(body.modules || {}, key)) {
        modules[key] = body.modules[key] === true;
      }
    }

    const next = {
      siteName: String(body.siteName || '').trim().slice(0, 60),
      tagline: String(body.tagline || '').trim().slice(0, 300),
      notice: String(body.notice || '').trim().slice(0, 300),
      allowRegistration: body.allowRegistration !== false,
      allowGuests: body.allowGuests !== false,
      modules
    };
    if (!next.siteName) return res.status(400).json({ error: 'اسم الموقع مطلوب' });

    const result = await withChatPersistenceTransaction(async () => {
      const previousSettings = db.siteSettings;
      const previousAudit = db.adminAuditLogs;
      db.siteSettings = next;
      db.adminAuditLogs = [{
        id: crypto.randomUUID(),
        at: Date.now(),
        actor: String(req.user.name || 'المالك').slice(0, 32),
        method: 'PUT',
        path: '/api/admin/site-settings',
        status: 200
      }, ...(Array.isArray(previousAudit) ? previousAudit : [])].slice(0, 500);

      try {
        await saveAsync();
        return { ok: true };
      } catch (error) {
        if (previousSettings === undefined) delete db.siteSettings;
        else db.siteSettings = previousSettings;
        if (previousAudit === undefined) delete db.adminAuditLogs;
        else db.adminAuditLogs = previousAudit;
        logger.error('Site settings save failed:', error.message);
        return { error };
      }
    });

    if (result.error) return res.status(500).json({ error: 'تعذر حفظ إعدادات الموقع' });
    io.emit('site-settings-changed', {
      siteName: next.siteName,
      tagline: next.tagline,
      notice: next.notice,
      modules: next.modules
    });
    return res.json({ ok: true, settings: next });
  });
}

module.exports = { registerSiteSettingsRoutes };
