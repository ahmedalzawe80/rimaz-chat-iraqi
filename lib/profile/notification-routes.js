'use strict';

function registerNotificationRoutes(app, dependencies = {}) {
  const {
    requireAuth,
    NOTICE_LIKES_REQUIRED,
    getNoticeLikesRequired,
    canNotice,
    cleanName,
    accountKey,
    getUser,
    getGuest,
    profile,
    isOwner,
    notify,
    emitToUser,
    db,
    withChatPersistenceTransaction,
    saveAsync,
    logger = console
  } = dependencies;

  const requiredFunctions = {
    requireAuth, canNotice, cleanName, accountKey, getUser, getGuest,
    profile, isOwner, notify, emitToUser, withChatPersistenceTransaction, saveAsync
  };
  for (const [name, value] of Object.entries(requiredFunctions)) {
    if (typeof value !== 'function') throw new TypeError(name + ' must be a function');
  }
  if (!app || typeof app.get !== 'function' || typeof app.post !== 'function') {
    throw new TypeError('app.get and app.post are required');
  }
  if (!db || typeof db !== 'object' || !db.notifications || typeof db.notifications !== 'object') {
    throw new TypeError('db.notifications must be an object');
  }

  app.post('/api/notify', requireAuth, async (req, res) => {
    if (!canNotice(req.user)) {
      return res.status(403).json({ error: `التنبيهات تفتح عند ${(typeof getNoticeLikesRequired === 'function' ? getNoticeLikesRequired() : NOTICE_LIKES_REQUIRED)} إعجاب` });
    }
    const requested = cleanName(req.body.to);
    const to = accountKey(requested);
    if (!getUser(to) && !getGuest(to)) {
      return res.status(404).json({ error: 'العضو غير موجود' });
    }
    const targetProfile = profile(to);
    if (targetProfile.notificationsOpen === false && !isOwner(req.user)) {
      return res.status(403).json({ error: 'هذا الشخص أغلق التنبيه' });
    }
    const text = String(req.body.text || '').trim().slice(0, 500);
    if (!text) return res.status(400).json({ error: 'اكتب التنبيه' });
    const ownerOverride = isOwner(req.user);
    const saved = await notify(to, { type: 'notice', from: req.user.name, text, forceDelivery: ownerOverride });
    if (saved === null) return res.status(403).json({ error: 'هذا الشخص أغلق التنبيه' });
    if (!saved) return res.status(500).json({ error: 'تعذر حفظ التنبيه' });
    emitToUser(to, 'notification', { from: req.user.name, text }, { force: ownerOverride });
    return res.json({ ok: true });
  });

  app.get('/api/notifications', requireAuth, (req, res) => {
    const started = Number(req.user.created) || 0;
    res.set('Cache-Control', 'no-store');
    return res.json(
      (db.notifications[accountKey(req.user.name)] || db.notifications[req.user.name] || [])
        .filter(item => Number(item.at || 0) >= started)
        .slice(0, 50)
    );
  });

  app.post('/api/notifications/read', requireAuth, async (req, res) => {
    const key = accountKey(req.user.name);
    const committed = await withChatPersistenceTransaction(async () => {
      const had = Object.prototype.hasOwnProperty.call(db.notifications, key);
      const previous = db.notifications[key];
      db.notifications[key] = [];
      try {
        await saveAsync();
        return true;
      } catch (error) {
        if (had) db.notifications[key] = previous;
        else delete db.notifications[key];
        logger.error?.('Notification read-state save failed:', error.message);
        return false;
      }
    });
    if (!committed) return res.status(500).json({ error: 'تعذر حفظ حالة الإشعارات' });
    return res.json({ ok: true });
  });

  return { routes: 3 };
}

module.exports = { registerNotificationRoutes };
