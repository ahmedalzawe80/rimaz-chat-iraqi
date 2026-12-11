'use strict';

function registerRoomModerationRoutes(app, dependencies) {
  const {
    requireAdmin,
    hasPermission,
    db,
    keyName,
    denyHigherRankTarget,
    withChatPersistenceTransaction,
    saveAsync,
    isOwnerName,
    isOwner,
    getUser,
    getGuest,
    notifyOwnerProtectedAttempt,
    socketUsers,
    socketBySession,
    removeSessionFromRoomRuntime,
    consumeDailyRankQuota,
    emitState,
    logger = console
  } = dependencies;

  const allowed = (req, res, permission) => {
    if (isOwner(req.user) || hasPermission(req.user, permission)) return true;
    res.status(403).json({ error: 'ما عندك صلاحية لهذا الإجراء' });
    return false;
  };

  app.post('/api/admin/unmute', requireAdmin, async (req, res) => {
    if (!allowed(req, res, 'mute_room')) return;
    const room = String(req.body.room || 'public');
    const name = keyName(req.body.name);
    if (!name) return res.status(400).json({ error: 'الاسم مطلوب' });
    if (denyHigherRankTarget(req.user, name, res)) return;

    const result = await withChatPersistenceTransaction(async () => {
      const had = Object.prototype.hasOwnProperty.call(db.roomMutes, room);
      const previous = db.roomMutes[room];
      db.roomMutes[room] = (previous || []).filter(item => keyName(item) !== name);
      try {
        await saveAsync();
        return { ok: true };
      } catch (error) {
        if (had) db.roomMutes[room] = previous;
        else delete db.roomMutes[room];
        logger.error('Room unmute save failed:', error.message);
        return { error };
      }
    });

    if (result.error) return res.status(500).json({ error: 'تعذر حفظ رفع الكتم' });
    return res.json({ ok: true });
  });

  async function roomAction(type, req, res) {
    const permission = type === 'roomBans' ? 'ban_room' : 'mute_room';
    if (!allowed(req, res, permission)) return;
    const room = String(req.body.room || 'public');
    const name = keyName(req.body.name);
    if (!name) return res.status(400).json({ error: 'الاسم مطلوب' });

    if ((isOwnerName(name) || isOwner({ name, role: (getUser(name) || getGuest(name) || {}).role })) && !isOwner(req.user)) {
      notifyOwnerProtectedAttempt(req.user, type === 'roomBans' ? 'حظرك في الغرفة' : 'كتمك في الغرفة');
      return res.status(403).json({ error: 'حساب صاحب الموقع محمي ولا يحق للإداري اتخاذ إجراء عليه' });
    }
    if (denyHigherRankTarget(req.user, name, res)) return;

    const result = await withChatPersistenceTransaction(async () => {
      const sessions = [...socketUsers.entries()].filter(([sid, user]) =>
        keyName(user?.name) === name && String(user?.room || '') === room && !!socketBySession(sid)
      );
      const hadRoom = Object.prototype.hasOwnProperty.call(db[type], room);
      const previousRoom = Array.isArray(db[type][room]) ? db[type][room].slice() : db[type][room];
      db[type][room] = db[type][room] || [];

      if (type === 'roomMutes') {
        if (!db[type][room].includes(name)) db[type][room].push(name);
      } else if (type === 'roomBans') {
        db[type][room] = db[type][room].filter(item =>
          typeof item === 'string' ? item !== name : keyName(item?.name) !== name
        );
        db[type][room].push({ name, until: Date.now() + 15 * 60 * 1000 });
      } else {
        db[type][room] = db[type][room].filter(item => item !== name);
      }

      try {
        await saveAsync();
        return { ok: true, sessions };
      } catch (error) {
        if (hadRoom) db[type][room] = previousRoom;
        else delete db[type][room];
        logger.error('Room moderation save failed:', error.message);
        return { error };
      }
    });

    if (result.error) return res.status(500).json({ error: 'تعذر حفظ إجراء الغرفة' });

    for (const [sid] of result.sessions) {
      const user = socketUsers.get(sid);
      if (!user || keyName(user.name) !== name || String(user.room || '') !== room) continue;
      const socket = socketBySession(sid);
      if (!socket) continue;

      if (type === 'roomBans') {
        socket?.leave(room);
        removeSessionFromRoomRuntime(sid, room);
        if (socket?.data?.user) socket.data.user.room = '';
        if (socketUsers.get(sid)) socketUsers.get(sid).room = '';
        socket?.emit('kicked', { room, banned: true });
      } else if (type === 'roomMutes') {
        socket?.emit('error-msg', { error: 'تم كتمك في هذه الغرفة' });
      }
    }

    emitState();
    return res.json({ ok: true });
  }

  app.post('/api/admin/kick', requireAdmin, async (req, res) => {
    if (!allowed(req, res, 'kick_room')) return;
    const room = String(req.body.room || 'public');
    const name = keyName(req.body.name);
    if (!name) return res.status(400).json({ error: 'الاسم مطلوب' });

    if ((isOwnerName(name) || isOwner({ name, role: (getUser(name) || getGuest(name) || {}).role })) && !isOwner(req.user)) {
      notifyOwnerProtectedAttempt(req.user, 'طردك من الغرفة');
      return res.status(403).json({ error: 'حساب صاحب الموقع محمي ولا يحق للإداري اتخاذ إجراء عليه' });
    }
    if (denyHigherRankTarget(req.user, name, res)) return;

    const committed = await withChatPersistenceTransaction(async () => {
      if (!isOwner(req.user) && !hasPermission(req.user, 'kick_room')) return { forbidden: true };
      // Resolve live target sessions before reserving quota. Offline, stale,
      // and wrong-room targets must not consume the daily kick allowance.
      const sessions = [...socketUsers.entries()].filter(([sid, user]) =>
        keyName(user?.name) === name && String(user?.room || '') === room && !!socketBySession(sid)
      );
      if (!sessions.length) return { notInRoom: true };
      const quota = typeof consumeDailyRankQuota === 'function'
        ? consumeDailyRankQuota(req.user, 'kickDaily')
        : { ok: true, unlimited: true, rollback() {} };
      if (!quota.ok) return { quotaExceeded: quota };
      if (!quota.unlimited) {
        try { await saveAsync(); }
        catch (error) {
          quota.rollback?.();
          logger.error('Room kick quota save failed:', error.message);
          return { error };
        }
      }
      return { quota, sessions };
    });
    if (committed.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية لهذا الإجراء' });
    if (committed.notInRoom) return res.status(404).json({ error: 'العضو غير موجود داخل الغرفة المحددة' });
    if (committed.quotaExceeded) return res.status(429).json({
      error: 'استنفدت حصة الطرد اليومية لهذه الرتبة',
      limit: committed.quotaExceeded.limit,
      used: committed.quotaExceeded.used
    });
    if (committed.error) return res.status(500).json({ error: 'تعذر تسجيل استهلاك حصة الطرد؛ لم يتم تنفيذ الطرد' });

    let kicked = 0;
    for (const [sid] of committed.sessions) {
      const user = socketUsers.get(sid);
      if (!user || keyName(user.name) !== name || String(user.room || '') !== room) continue;
      const socket = socketBySession(sid);
      if (!socket) continue;
      socket.leave(room);
      removeSessionFromRoomRuntime(sid, room);
      if (socket.data?.user) socket.data.user.room = '';
      if (socketUsers.get(sid)) socketUsers.get(sid).room = '';
      socket.emit('kicked', { room });
      kicked++;
    }

    if (kicked) emitState();
    return res.json({ ok: true, quota: committed.quota, kicked });
  });

  app.post('/api/admin/mute', requireAdmin, async (req, res) => roomAction('roomMutes', req, res));
  app.post('/api/admin/ban', requireAdmin, async (req, res) => roomAction('roomBans', req, res));

  app.post('/api/admin/unban', requireAdmin, async (req, res) => {
    if (!allowed(req, res, 'ban_room')) return;
    const room = String(req.body.room || 'public');
    const name = keyName(req.body.name);
    if (!name) return res.status(400).json({ error: 'الاسم مطلوب' });
    if (denyHigherRankTarget(req.user, name, res)) return;

    const result = await withChatPersistenceTransaction(async () => {
      const had = Object.prototype.hasOwnProperty.call(db.roomBans, room);
      const previous = db.roomBans[room];
      db.roomBans[room] = (previous || []).filter(item =>
        typeof item === 'string' ? item !== name : keyName(item?.name) !== name
      );
      try {
        await saveAsync();
        return { ok: true };
      } catch (error) {
        if (had) db.roomBans[room] = previous;
        else delete db.roomBans[room];
        logger.error('Room unban save failed:', error.message);
        return { error };
      }
    });

    if (result.error) return res.status(500).json({ error: 'تعذر حفظ رفع الحظر' });
    return res.json({ ok: true });
  });
}

module.exports = { registerRoomModerationRoutes };
