'use strict';

function registerLogoutRoute(app, dependencies) {
  if (!app || typeof app.post !== 'function') throw new TypeError('app.post is required');
  const required = [
    'requireAuth', 'sessions', 'db', 'keyName', 'welcomeSentSessions',
    'saveAsync', 'cancelSessionDisconnectCleanup', 'clearSessionTransientState',
    'io', 'schedulePrivateConversationCleanup'
  ];
  if (!dependencies || required.some(key => dependencies[key] == null)) {
    throw new TypeError('logout route dependencies are required');
  }
  const {
    requireAuth, sessions, db, keyName, welcomeSentSessions, saveAsync,
    cancelSessionDisconnectCleanup, clearSessionTransientState, io,
    schedulePrivateConversationCleanup, logger = console
  } = dependencies;

  app.post('/api/logout', requireAuth, async (req, res) => {
    const sid = req.get('x-session'), user = sessions.get(sid), name = user?.name || req.user?.name;
    const previousMessages = db.messages;
    const previousGuest = user?.type === 'guest' ? db.guests[user.name] : undefined;
    const previousProfile = user?.type === 'guest' ? db.profiles[user.name] : undefined;
    const guestWallReadKey = user?.type === 'guest' ? keyName(user.name) : '';
    const previousGuestWallReadAt = guestWallReadKey ? db.wallReadAt?.[guestWallReadKey] : undefined;
    const hadWelcome = welcomeSentSessions.has(sid);

    if (name) db.messages = (db.messages || []).filter(message => !(message?.type === 'presence' && keyName(message.from) === keyName(name)));
    if (user?.type === 'guest') {
      delete db.guests[user.name];
      delete db.profiles[user.name];
      delete db.wallReadAt[guestWallReadKey];
    }
    sessions.delete(sid);
    welcomeSentSessions.delete(sid);
    delete db.sessions[sid];

    try {
      await saveAsync();
    } catch (error) {
      if (previousMessages !== undefined) db.messages = previousMessages;
      if (user) {
        sessions.set(sid, user);
        db.sessions[sid] = user;
        if (user.type === 'guest') {
          if (previousGuest !== undefined) db.guests[user.name] = previousGuest;
          if (previousProfile !== undefined) db.profiles[user.name] = previousProfile;
          if (previousGuestWallReadAt !== undefined) db.wallReadAt[guestWallReadKey] = previousGuestWallReadAt;
        }
        if (hadWelcome) welcomeSentSessions.add(sid);
      }
      logger.error('Logout persistence failed:', error.message);
      return res.status(500).json({ error: 'تعذر حفظ تسجيل الخروج، حاول مرة أخرى' });
    }

    cancelSessionDisconnectCleanup(sid);
    clearSessionTransientState(sid);
    for (const socket of [...io.sockets.sockets.values()]) {
      if (socket.data?.sid === sid) socket.disconnect(true);
    }
    if (name) schedulePrivateConversationCleanup(name);
    return res.json({ ok: true });
  });
}

module.exports = { registerLogoutRoute };
