'use strict';

function registerControlCenterRoutes(app, deps) {
  const {
    requireAdmin, requireAuth, isOwner, hasPermission, db, DEFAULT_SITE_MODULES,
    withChatPersistenceTransaction, subscriptionAudit, saveAsync, io, logger = console
  } = deps;
  if (!app || !db || typeof requireAdmin !== 'function' || typeof requireAuth !== 'function' ||
      typeof isOwner !== 'function' || typeof hasPermission !== 'function' ||
      !DEFAULT_SITE_MODULES || typeof DEFAULT_SITE_MODULES !== 'object' ||
      typeof withChatPersistenceTransaction !== 'function' || typeof subscriptionAudit !== 'function' ||
      typeof saveAsync !== 'function' || !io || typeof io.emit !== 'function') {
    throw new TypeError('registerControlCenterRoutes requires the application authorization and persistence dependencies');
  }
  const canManage = user => !!(user && (isOwner(user) || hasPermission(user, 'control_center_manage')));

  app.get('/api/admin/control-center', requireAdmin, (req, res) => {
    requireAuth(req, res, () => {
      if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية مركز التحكم' });
      res.set('Cache-Control', 'no-store');
      res.json({ settings: db.siteSettings || {}, modules: { ...DEFAULT_SITE_MODULES, ...(db.siteSettings?.modules || {}) } });
    });
  });

  app.put('/api/admin/control-center', requireAdmin, requireAuth, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية مركز التحكم' });
    const allowed = Object.keys(DEFAULT_SITE_MODULES);
    const result = await withChatPersistenceTransaction(async () => {
      if (!canManage(req.user)) return { forbidden: true };
      const next = { ...(db.siteSettings?.modules || DEFAULT_SITE_MODULES) };
      const previousSettings = db.siteSettings, previousAudit = db.adminAuditLogs;
      for (const key of allowed) {
        if (Object.prototype.hasOwnProperty.call(req.body?.modules || {}, key)) next[key] = req.body.modules[key] === true;
      }
      db.siteSettings = { ...(db.siteSettings || {}), modules: next };
      subscriptionAudit(req.user, 'تغيير وحدات مركز التحكم', '', Object.entries(next).map(([key, value]) => key + ':' + (value ? 'on' : 'off')).join(', '), '/api/admin/control-center');
      try { await saveAsync(); return { modules: next }; }
      catch (error) {
        if (previousSettings === undefined) delete db.siteSettings; else db.siteSettings = previousSettings;
        if (previousAudit === undefined) delete db.adminAuditLogs; else db.adminAuditLogs = previousAudit;
        logger.error('Control center save failed:', error.message); return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية مركز التحكم' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ مركز التحكم' });
    io.emit('site-settings-changed', { modules: result.modules });
    return res.json({ ok: true, modules: result.modules });
  });
}

module.exports = { registerControlCenterRoutes };
