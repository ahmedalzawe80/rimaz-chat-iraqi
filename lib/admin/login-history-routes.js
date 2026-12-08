'use strict';

const crypto = require('node:crypto');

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
    const items = Array.isArray(db.loginHistory) ? db.loginHistory.slice(0, 500) : [];
    res.set('Cache-Control', 'no-store');
    return res.json({ items, total: Array.isArray(db.loginHistory) ? db.loginHistory.length : 0 });
  });

  app.delete('/api/admin/login-history', requireAdmin, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية مسح سجل الدخول' });
    const result = await withChatPersistenceTransaction(async () => {
      if (!canManage(req.user)) return { forbidden: true };
      const previous = db.loginHistory;
      const previousAudit = db.adminAuditLogs;
      db.loginHistory = [];
      db.adminAuditLogs = [{
        id: crypto.randomUUID(),
        at: Date.now(),
        actor: String(req.user.name || 'المالك').slice(0, 32),
        method: 'DELETE',
        path: '/api/admin/login-history',
        status: 200,
        action: 'مسح سجل الدخول',
        target: '',
        details: 'مسح سجل محاولات الدخول'
      }, ...(Array.isArray(previousAudit) ? previousAudit : [])].slice(0, 500);
      try {
        await saveAsync();
        return { ok: true };
      } catch (error) {
        if (previous === undefined) delete db.loginHistory;
        else db.loginHistory = previous;
        if (previousAudit === undefined) delete db.adminAuditLogs;
        else db.adminAuditLogs = previousAudit;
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
