'use strict';

function registerLoginHistoryRoutes(app, dependencies = {}) {
  const {
    requireAdmin,
    isOwner,
    hasPermission,
    db,
    withChatPersistenceTransaction,
    saveAsync,
    logger = console
  } = dependencies;

  if (!app || typeof app.get !== 'function' || typeof app.delete !== 'function' ||
      typeof requireAdmin !== 'function' || typeof isOwner !== 'function' ||
      typeof hasPermission !== 'function' || !db || typeof db !== 'object' ||
      typeof withChatPersistenceTransaction !== 'function' || typeof saveAsync !== 'function') {
    throw new TypeError('registerLoginHistoryRoutes requires admin authorization and persistence dependencies');
  }

  const canManage = user => !!(user && (isOwner(user) || hasPermission(user, 'site_admin')));

  app.get('/api/admin/login-history', requireAdmin, (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية عرض سجل الدخول' });
    const items = (Array.isArray(db.loginHistory) ? db.loginHistory.slice(0, 500) : []).map(item => {
      const visibleItem = { ...(item || {}) };
      delete visibleItem.deviceKeyHash;
      return {
        ...visibleItem,
        decoration: String(item.decoration || db.profiles?.[item.name]?.displayName || item.name || '').slice(0, 32),
        clientIp: String(item.clientIp || item.ip || '').slice(0, 64)
      };
    });
    res.set('Cache-Control', 'no-store');
    return res.json({ items, total: Array.isArray(db.loginHistory) ? db.loginHistory.length : 0 });
  });

  app.delete('/api/admin/login-history', requireAdmin, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية مسح سجل الدخول' });
    const result = await withChatPersistenceTransaction(async () => {
      if (!canManage(req.user)) return { forbidden: true };
      const previous = db.loginHistory;
      db.loginHistory = [];
      try {
        await saveAsync();
        return { ok: true };
      } catch (error) {
        if (previous === undefined) delete db.loginHistory;
        else db.loginHistory = previous;
        logger.error('Login history clear save failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية مسح سجل الدخول' });
    if (result.error) return res.status(500).json({ error: 'تعذر مسح سجل الدخول؛ بقي السجل السابق محفوظاً' });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, items: [], total: 0 });
  });
}

module.exports = { registerLoginHistoryRoutes };
