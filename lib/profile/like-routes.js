'use strict';

function registerLikeRoutes(app, dependencies = {}) {
  const {
    requireAuth,
    requireAdmin,
    hasPermission,
    accountKey,
    cleanName,
    denyHigherRankTarget,
    getUser,
    getGuest,
    isOwnerName,
    isOwner,
    keyName,
    db,
    withChatPersistenceTransaction,
    saveAsync,
    displayName,
    profile,
    notify,
    emitToUser,
    io,
    level,
    now = Date.now,
    logger = console
  } = dependencies;

  const requiredFunctions = {
    requireAuth, requireAdmin, hasPermission, accountKey, cleanName,
    denyHigherRankTarget, getUser, getGuest, isOwnerName, isOwner, keyName,
    withChatPersistenceTransaction, saveAsync, displayName, profile, notify,
    emitToUser, level, now
  };
  for (const [name, value] of Object.entries(requiredFunctions)) {
    if (typeof value !== 'function') throw new TypeError(name + ' must be a function');
  }
  if (!app || typeof app.post !== 'function') throw new TypeError('app.post is required');
  if (!db || typeof db !== 'object' || !db.lastLike || typeof db.lastLike !== 'object') {
    throw new TypeError('db.lastLike must be an object');
  }
  if (!io || typeof io.emit !== 'function') throw new TypeError('io.emit is required');

  app.post('/api/like', requireAuth, async (req, res) => {
    const from = req.user, to = cleanName(req.body.to);
    if (!to) return res.status(400).json({ error: 'العضو غير موجود' });

    const canonical = accountKey(to), target = getUser(canonical), guestTarget = getGuest(canonical);
    if (!target && !guestTarget) return res.status(404).json({ error: 'العضو غير موجود' });

    const key = JSON.stringify([keyName(from.name), keyName(canonical)]), timestamp = now();
    const result = await withChatPersistenceTransaction(async () => {
      const last = Number(db.lastLike[key] || 0);
      const remaining = Math.max(0, 10000 - (timestamp - last));
      if (!isOwner(from) && remaining > 0) {
        return { rateLimited: Math.max(1, Math.ceil(remaining / 1000)) };
      }

      const previousLastLike = last, previousLikes = Number((target || guestTarget).likes || 0);
      db.lastLike[key] = timestamp;
      if (target) target.likes = previousLikes + 1;
      else guestTarget.likes = previousLikes + 1;
      try {
        await saveAsync();
        return { likes: previousLikes + 1 };
      } catch (error) {
        if (target) target.likes = previousLikes;
        else guestTarget.likes = previousLikes;
        if (previousLastLike) db.lastLike[key] = previousLastLike;
        else delete db.lastLike[key];
        logger.error?.('Like save failed:', error.message);
        return { error };
      }
    });

    if (result.rateLimited) {
      return res.status(429).json({
        error: `يسمح لك بعد ${result.rateLimited} ثانية لإرسال اللايك`,
        remaining: result.rateLimited
      });
    }
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ الإعجاب' });

    const likes = result.likes, likeText = `لقد استلمت إعجاب من ${displayName(from.name)}`;
    if (profile(canonical).notificationsOpen !== false) {
      await notify(canonical, { type: 'like-received', from: from.name, text: likeText, likes });
      if (likes === 400) await notify(canonical, { type: 'unlock', text: 'مبروك، تم فتح التنبيهات عند 400 إعجاب' });
      if (likes === 500) await notify(canonical, { type: 'unlock', text: 'مبروك، تم فتح الصور والفيديو والصوت والاتصال عند 500 إعجاب' });
      emitToUser(canonical, 'like-received', { from: from.name, text: likeText, amount: 1, likes });
    }
    io.emit('likes-changed', { name: canonical, likes, level: level(likes) });
    return res.json({ ok: true, likes, level: level(likes) });
  });

  app.post('/api/admin/grant-like', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'grant_likes')) {
      return res.status(403).json({ error: 'ما عندك صلاحية منح اللايكات' });
    }
    const name = accountKey(req.body.name);
    const amount = Math.max(1, Math.min(100000, Number(req.body.amount) || 1));
    const user = getUser(name), guest = getGuest(name);
    if (denyHigherRankTarget(req.user, name, res)) return;
    if (!user && !guest) return res.status(404).json({ error: 'المستخدم غير موجود' });
    if ((isOwnerName(name) || isOwner({ name, role: (user || guest).role })) &&
      !(isOwner(req.user) && keyName(req.user.name) === keyName(name))) {
      return res.status(403).json({ error: 'صاحب الموقع محمي من تعديل اللايكات' });
    }

    const target = user || guest;
    const result = await withChatPersistenceTransaction(async () => {
      const previous = Number(target.likes || 0);
      target.likes = previous + amount;
      try {
        await saveAsync();
        return { likes: target.likes };
      } catch (error) {
        target.likes = previous;
        logger.error?.('Admin like grant save failed:', error.message);
        return { error };
      }
    });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ اللايكات' });

    const likes = result.likes;
    io.emit('likes-changed', { name, likes, level: level(likes) });
    const likeText = 'لقد استلمت ' + amount + ' إعجاب من ' + displayName(req.user.name);
    if (profile(name).notificationsOpen !== false) {
      await notify(name, { type: 'like-received', from: req.user.name, text: likeText, amount, likes });
      emitToUser(name, 'like-received', { from: req.user.name, text: likeText, amount, likes });
    }
    return res.json({ ok: true, likes, amount });
  });

  app.post('/api/admin/reset-likes', requireAdmin, (req, res, next) => requireAuth(req, res, async () => {
    if (!hasPermission(req.user, 'reset_likes')) {
      return res.status(403).json({ error: 'ما عندك صلاحية تصفير اللايكات' });
    }
    const name = accountKey(req.body.name), user = getUser(name), guest = getGuest(name);
    if (denyHigherRankTarget(req.user, name, res)) return;
    if (!user && !guest) return res.status(404).json({ error: 'المستخدم غير موجود' });
    if (isOwner({ name, role: (user || guest).role }) &&
      !(isOwner(req.user) && keyName(req.user.name) === keyName(name))) {
      return res.status(403).json({ error: 'لا يمكن تعديل لايكات صاحب الموقع' });
    }

    const target = user || guest;
    const committed = await withChatPersistenceTransaction(async () => {
      const previous = Number(target.likes || 0);
      target.likes = 0;
      try {
        await saveAsync();
        return true;
      } catch (error) {
        target.likes = previous;
        logger.error?.('Admin like reset save failed:', error.message);
        return false;
      }
    });
    if (!committed) return res.status(500).json({ error: 'تعذر حفظ تصفير اللايكات' });
    io.emit('likes-changed', { name, likes: 0, level: 1 });
    return res.json({ ok: true });
  }));

  return { routes: 3 };
}

module.exports = { registerLikeRoutes };
