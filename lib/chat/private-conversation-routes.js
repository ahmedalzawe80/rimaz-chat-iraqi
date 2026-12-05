'use strict';

function registerPrivateConversationRoutes(app, dependencies = {}) {
  const {
    requireAuth,
    siteModuleEnabled,
    db,
    keyName,
    cleanName,
    getUser,
    getGuest,
    displayName,
    profile,
    roleOf,
    vipActive,
    userLikes,
    canUsePrivateChat = () => true,
    getOnlineUsers,
    withChatPersistenceTransaction,
    saveAsync,
    removePrivateMediaIfUnreferenced,
    now = Date.now,
    logger = console
  } = dependencies;

  const requiredFunctions = {
    requireAuth, siteModuleEnabled, keyName, cleanName, getUser, getGuest,
    displayName, profile, roleOf, vipActive, userLikes, canUsePrivateChat, getOnlineUsers,
    withChatPersistenceTransaction, saveAsync, removePrivateMediaIfUnreferenced
  };
  for (const [name, value] of Object.entries(requiredFunctions)) {
    if (typeof value !== 'function') throw new TypeError(name + ' must be a function');
  }
  if (!app || typeof app.get !== 'function' || typeof app.post !== 'function') {
    throw new TypeError('app.get and app.post are required');
  }
  if (!db || typeof db !== 'object') throw new TypeError('db must be an object');
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  function privateChatEnabled(res, user) {
    if (!siteModuleEnabled('privateChat')) {
      res.status(403).json({ error: 'المحادثات الخاصة متوقفة من إدارة الموقع' });
      return false;
    }
    if (!canUsePrivateChat(user)) {
      res.status(403).json({ error: 'المحادثات الخاصة تتطلب عدد اللايكات المحدد من إدارة الموقع' });
      return false;
    }
    return true;
  }

  function restoreRoot(key, previous) {
    if (previous === undefined) delete db[key];
    else db[key] = previous;
  }

  app.get('/api/private/history', requireAuth, (req, res) => {
    if (!privateChatEnabled(res, req.user)) return;
    const to = cleanName(req.query.to || '');
    if (!to) return res.status(400).json({ error: 'اختر عضوًا' });

    const meKey = keyName(req.user.name), toKey = keyName(to);
    const items = (db.privateMessages || [])
      .filter(message =>
        (keyName(message.from) === meKey && keyName(message.to) === toKey) ||
        (keyName(message.from) === toKey && keyName(message.to) === meKey)
      )
      .slice(-200)
      .map(message => {
        const account = getUser(message.from) || getGuest(message.from);
        const sender = { name: message.from, type: getUser(message.from) ? 'member' : 'guest' };
        return {
          ...message,
          fromDisplayName: message.fromDisplayName || displayName(message.from),
          profile: profile(message.from),
          role: account ? roleOf(sender) : 'member',
          vip: vipActive(message.from),
          likes: userLikes(sender)
        };
      });

    res.set('Cache-Control', 'no-store');
    return res.json(items);
  });

  app.post('/api/private/read', requireAuth, (req, res) =>
    withChatPersistenceTransaction(async () => {
      if (!privateChatEnabled(res, req.user)) return;
      const from = keyName(req.body.from || ''), me = keyName(req.user.name);
      if (!from) return res.status(400).json({ error: 'المحادثة غير محددة' });
      if (!getUser(from) && !getGuest(from)) return res.status(404).json({ error: 'العضو غير موجود' });

      const previous = db.privateRead;
      const next = { ...(db.privateRead || {}) };
      const mine = { ...(next[me] || {}) };
      mine[from] = now();
      next[me] = Object.fromEntries(
        Object.entries(mine).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 500)
      );
      db.privateRead = next;
      try {
        await saveAsync();
      } catch (error) {
        restoreRoot('privateRead', previous);
        logger.error?.('Private read cursor save failed:', error.message);
        return res.status(500).json({ error: 'تعذر حفظ حالة قراءة المحادثة' });
      }
      return res.json({ ok: true });
    })
  );

  app.post('/api/private/read-all', requireAuth, (req, res) =>
    withChatPersistenceTransaction(async () => {
      if (!privateChatEnabled(res, req.user)) return;
      const me = keyName(req.user.name), previous = db.privateRead;
      const next = { ...(db.privateRead || {}) }, mine = { ...(next[me] || {}) };
      for (const message of (db.privateMessages || [])) {
        if (keyName(message.to) !== me) continue;
        const from = keyName(message.from), at = Number(message.at) || 0;
        if (at > Number(mine[from] || 0)) mine[from] = at;
      }
      next[me] = Object.fromEntries(
        Object.entries(mine).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 500)
      );
      db.privateRead = next;
      try {
        await saveAsync();
      } catch (error) {
        restoreRoot('privateRead', previous);
        logger.error?.('Private read-all save failed:', error.message);
        return res.status(500).json({ error: 'تعذر حفظ قراءة جميع المحادثات' });
      }
      return res.json({ ok: true });
    })
  );

  app.post('/api/private/hide', requireAuth, (req, res) =>
    withChatPersistenceTransaction(async () => {
      if (!privateChatEnabled(res, req.user)) return;
      const other = keyName(req.body.name || ''), me = keyName(req.user.name);
      if (!other || other === me) return res.status(400).json({ error: 'اسم غير صحيح' });
      if (!getUser(other) && !getGuest(other)) return res.status(404).json({ error: 'العضو غير موجود' });

      const previousMessages = db.privateMessages;
      const previousHidden = db.privateHidden;
      const previousRead = db.privateRead;
      const hiddenRoot = { ...(db.privateHidden || {}) };
      const hiddenList = Array.isArray(hiddenRoot[me]) ? hiddenRoot[me].slice() : [];
      if (!hiddenList.includes(other) && hiddenList.length >= 500) {
        return res.status(400).json({ error: 'وصلت إلى الحد الأعلى للمحادثات المخفية' });
      }
      if (!hiddenList.includes(other)) hiddenList.push(other);
      hiddenRoot[me] = hiddenList;

      const readRoot = { ...(db.privateRead || {}) };
      if (readRoot[me]) {
        readRoot[me] = { ...readRoot[me] };
        delete readRoot[me][other];
      }
      if (readRoot[other]) {
        readRoot[other] = { ...readRoot[other] };
        delete readRoot[other][me];
      }

      const removed = (db.privateMessages || []).filter(message =>
        (keyName(message.from) === me && keyName(message.to) === other) ||
        (keyName(message.from) === other && keyName(message.to) === me)
      );
      db.privateHidden = hiddenRoot;
      db.privateRead = readRoot;
      db.privateMessages = (db.privateMessages || []).filter(message =>
        !((keyName(message.from) === me && keyName(message.to) === other) ||
          (keyName(message.from) === other && keyName(message.to) === me))
      );

      try {
        await saveAsync();
      } catch (error) {
        restoreRoot('privateMessages', previousMessages);
        restoreRoot('privateHidden', previousHidden);
        restoreRoot('privateRead', previousRead);
        logger.error?.('Private conversation hide failed:', error.message);
        return res.status(500).json({ error: 'تعذر حفظ إنهاء المحادثة' });
      }

      for (const message of removed) {
        const mediaUrl = message?.media?.url;
        if (mediaUrl) removePrivateMediaIfUnreferenced(mediaUrl);
      }
      return res.json({ ok: true });
    })
  );

  app.get('/api/private/contacts', requireAuth, (req, res) => {
    if (!privateChatEnabled(res, req.user)) return;
    const meKey = keyName(req.user.name);
    const hidden = new Set((db.privateHidden?.[meKey] || []).map(keyName));
    const read = db.privateRead?.[meKey] || {};
    const contacts = new Map();

    for (const message of (db.privateMessages || [])) {
      const from = keyName(message.from), to = keyName(message.to);
      const other = from === meKey ? message.to : to === meKey ? message.from : null;
      if (!other || hidden.has(keyName(other))) continue;

      const key = keyName(other);
      const row = contacts.get(key) || { name: other, last: '', at: 0, unread: 0 };
      if (Number(message.at) >= row.at) {
        row.name = other;
        row.last = message.text || '';
        row.at = Number(message.at) || 0;
      }
      if (to === meKey && Number(message.at) > Number(read[key] || 0)) row.unread++;
      contacts.set(key, row);
    }

    const online = new Map(getOnlineUsers(req.user).map(user => [keyName(user.name), user]));
    const rows = [...contacts.values()]
      .sort((a, b) => b.at - a.at)
      .map(row => ({
        name: row.name,
        profile: profile(row.name),
        online: online.has(keyName(row.name)),
        last: row.last,
        at: row.at,
        unread: row.unread
      }));

    res.set('Cache-Control', 'no-store');
    return res.json(rows);
  });

  return { routes: 5 };
}

module.exports = { registerPrivateConversationRoutes };
