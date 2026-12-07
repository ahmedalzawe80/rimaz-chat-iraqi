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

  const canView = user => !!(user && (isOwner(user) || hasPermission(user, 'audit_view') || hasPermission(user, 'site_admin')));
  const canClear = user => !!(user && (isOwner(user) || hasPermission(user, 'audit_clear') || hasPermission(user, 'site_admin')));

  app.get('/api/admin/login-history', requireAdmin, (req, res) => {
    if (!canView(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية عرض سجل الدخول' });
    const items = Array.isArray(db.loginHistory) ? db.loginHistory.slice(0, 500) : [];
    res.set('Cache-Control', 'no-store');
    return res.json({ items, total: Array.isArray(db.loginHistory) ? db.loginHistory.length : 0 });
  });

  app.delete('/api/admin/login-history', requireAdmin, async (req, res) => {
    if (!canClear(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية مسح سجل الدخول' });
    const result = await withChatPersistenceTransaction(async () => {
      if (!canClear(req.user)) return { forbidden: true };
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
