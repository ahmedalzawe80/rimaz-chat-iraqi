'use strict';

const { BROWSERS, OPERATING_SYSTEMS, normalizeClientAccess } = require('../client-access-policy');

function registerClientAccessRoutes(app, dependencies = {}) {
  const {
    requireAdmin, isOwner, hasPermission, db,
    withChatPersistenceTransaction, saveAsync, logger = console
  } = dependencies;
  if (!app || typeof app.get !== 'function' || typeof app.put !== 'function' ||
      typeof requireAdmin !== 'function' || typeof isOwner !== 'function' ||
      typeof hasPermission !== 'function' || !db ||
      typeof withChatPersistenceTransaction !== 'function' || typeof saveAsync !== 'function') {
    throw new TypeError('Client access routes require admin authorization and durable persistence');
  }
  const authorize = user => isOwner(user) || hasPermission(user, 'site_admin');

  app.get('/api/admin/client-access', requireAdmin, (req, res) => {
    if (!authorize(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة السماح بالدخول' });
    res.set('Cache-Control', 'no-store');
    return res.json({
      clientAccess: normalizeClientAccess(db.siteSettings?.clientAccess),
      browsers: BROWSERS,
      operatingSystems: OPERATING_SYSTEMS
    });
  });

  app.put('/api/admin/client-access', requireAdmin, async (req, res) => {
    if (!authorize(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة السماح بالدخول' });
    const input = req.body?.clientAccess;
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        !input.browsers || typeof input.browsers !== 'object' || Array.isArray(input.browsers) ||
        !input.operatingSystems || typeof input.operatingSystems !== 'object' || Array.isArray(input.operatingSystems)) {
      return res.status(400).json({ error: 'إعدادات المتصفحات وأنظمة التشغيل غير مكتملة' });
    }
    for (const [group, catalog] of [['browsers', BROWSERS], ['operatingSystems', OPERATING_SYSTEMS]]) {
      const value = input[group];
      if (typeof value.allowAll !== 'boolean' || !value.allowed || typeof value.allowed !== 'object' || Array.isArray(value.allowed)) {
        return res.status(400).json({ error: 'إعدادات السماح غير صالحة: ' + group });
      }
      for (const key of Object.keys(value.allowed)) {
        if (!Object.prototype.hasOwnProperty.call(catalog, key) || typeof value.allowed[key] !== 'boolean') {
          return res.status(400).json({ error: 'خيار متصفح أو نظام تشغيل غير معروف: ' + key });
        }
      }
    }
    const next = normalizeClientAccess(input);
    try {
      const result = await withChatPersistenceTransaction(async () => {
        if (!authorize(req.user)) return { forbidden: true };
        const previous = db.siteSettings;
        db.siteSettings = { ...(previous || {}), clientAccess: next };
        try {
          await saveAsync();
          return { ok: true };
        } catch (error) {
          if (previous === undefined) delete db.siteSettings;
          else db.siteSettings = previous;
          throw error;
        }
      });
      if (result?.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة السماح بالدخول' });
      return res.json({ ok: true, clientAccess: next });
    } catch (error) {
      logger.error('Client access policy save failed:', error);
      return res.status(500).json({ error: 'تعذر حفظ إعدادات السماح بالدخول؛ تمت إعادة الإعدادات السابقة' });
    }
  });
}

module.exports = { registerClientAccessRoutes };
