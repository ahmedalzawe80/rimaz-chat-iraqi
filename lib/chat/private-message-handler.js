'use strict';

function registerPrivateMessageHandler(socket, dependencies = {}) {
  const {
    isCurrentSessionSocket,
    siteModuleEnabled,
    canUsePrivateChat = () => true,
    globalBanned,
    socketClientIp,
    keyName,
    accountKey,
    getUser,
    getGuest,
    profile,
    canMessageClosedPrivate,
    displayName,
    blockedChatTerm,
    recordMonitoredChatTerms = async () => {},
    hasConnectedSessionForUser,
    roleOf,
    vipActive,
    userLikes,
    allowPrivateMessage,
    emitToUser,
    db,
    withChatPersistenceTransaction,
    saveAsync,
    removePrivateMediaIfUnreferenced,
    executeSocketMessageRequest,
    sendSocketMessageResponse,
    createId = () => require('crypto').randomUUID(),
    now = Date.now,
    clearTimeoutImpl = clearTimeout,
    logger = console
  } = dependencies;

  const requiredFunctions = {
    isCurrentSessionSocket, siteModuleEnabled, canUsePrivateChat, globalBanned, socketClientIp,
    keyName, accountKey, getUser, getGuest, profile, canMessageClosedPrivate,
    displayName, blockedChatTerm, hasConnectedSessionForUser, roleOf, vipActive,
    userLikes, allowPrivateMessage, emitToUser, withChatPersistenceTransaction,
    saveAsync, removePrivateMediaIfUnreferenced, executeSocketMessageRequest,
    sendSocketMessageResponse, createId, now, clearTimeoutImpl
  };
  for (const [name, value] of Object.entries(requiredFunctions)) {
    if (typeof value !== 'function') throw new TypeError(name + ' must be a function');
  }
  if (!socket || typeof socket.on !== 'function' || typeof socket.emit !== 'function') {
    throw new TypeError('socket.on and socket.emit are required');
  }
  if (!db || typeof db !== 'object') throw new TypeError('db must be an object');

  socket.on('private-message', async (data, acknowledge) => {
    const sid = socket.data.sid;
    const result = await executeSocketMessageRequest(
      sid,
      data?.requestId,
      'private',
      async () => {
        const user = socket.data.user;
        if (!user || !isCurrentSessionSocket(socket)) {
          return { ok: false, error: 'انتهت جلسة الاتصال، أعد الدخول إلى الدردشة' };
        }
        if (!data?.to) return { ok: false, error: 'اختر العضو أولاً' };
        if (!siteModuleEnabled('privateChat')) {
          return { ok: false, error: 'المحادثات الخاصة متوقفة من إدارة الموقع' };
        }
        if (!canUsePrivateChat(user)) return { ok: false, error: 'المحادثات الخاصة تتطلب عدد اللايكات المحدد من إدارة الموقع' };
        if (globalBanned(user.name, socketClientIp(socket))) {
          return { ok: false, error: 'لا يمكنك المراسلة أثناء الحظر العام' };
        }

        const toKey = keyName(data.to), to = accountKey(data.to);
        const text = String(data.text || '').trim().slice(0, 2000);
        if (!text) return { ok: false, error: 'اكتب رسالة أولاً' };
        if (blockedChatTerm(text)) return { ok: false, error: 'رسالتك تحتوي على كلمة غير مسموح بها' };
        if (!getUser(to) && !getGuest(to)) return { ok: false, error: 'هذا المستخدم غير موجود' };

        const targetProfile = profile(to);
        if (targetProfile.privateOpen === false && !canMessageClosedPrivate(user)) {
          return { ok: false, error: `لقد أغلق ${displayName(to)} المحادثة الخاصة` };
        }
        const ignored = (db.ignored?.[toKey] || []).some(value => keyName(value) === keyName(user.name));
        if (ignored) return { ok: false, error: `لقد قام ${displayName(to)} بتجاهلك` };
        if (!hasConnectedSessionForUser(to)) {
          return { ok: false, error: 'العضو غير متصل؛ المحادثات الخاصة مؤقتة بين المتصلين فقط' };
        }

        const fromKey = keyName(user.name);
        const previousHidden = db.privateHidden;
        const nextHidden = { ...(db.privateHidden || {}) };
        let hiddenChanged = false;
        for (const [owner, other] of [[toKey, fromKey], [fromKey, toKey]]) {
          if (Array.isArray(nextHidden[owner])) {
            const filtered = nextHidden[owner].filter(value => keyName(value) !== other);
            if (filtered.length !== nextHidden[owner].length) {
              nextHidden[owner] = filtered;
              hiddenChanged = true;
            }
          }
        }

        if (hiddenChanged) {
          const unhideResult = await withChatPersistenceTransaction(async () => {
            db.privateHidden = nextHidden;
            try {
              await saveAsync();
              return { ok: true };
            } catch (error) {
              if (previousHidden === undefined) delete db.privateHidden;
              else db.privateHidden = previousHidden;
              logger.error?.('Private conversation unhide save failed:', error.message);
              return { ok: false, error: 'تعذر حفظ فتح المحادثة الخاصة؛ أعد المحاولة' };
            }
          });
          if (!unhideResult.ok) return unhideResult;
        }

        if (!allowPrivateMessage(sid, text)) {
          return { ok: false, error: 'الرسائل الخاصة سريعة أو متكررة جداً؛ انتظر قليلاً ثم حاول مجدداً' };
        }
        if (socket.data.privateTypingTimer) {
          clearTimeoutImpl(socket.data.privateTypingTimer);
          socket.data.privateTypingTimer = null;
        }
        if (socket.data.privateTypingTo) {
          emitToUser(socket.data.privateTypingTo, 'private-typing', { from: user.name, typing: false });
          socket.data.privateTypingTo = '';
        }

        const message = {
          id: createId(),
          from: user.name,
          fromDisplayName: displayName(user.name),
          to,
          toDisplayName: displayName(to),
          type: 'text',
          text,
          at: now(),
          profile: profile(user.name),
          role: roleOf(user),
          vip: vipActive(user.name),
          likes: userLikes(user)
        };
        const previousPrivateMessages = Array.isArray(db.privateMessages) ? db.privateMessages : [];
        const overflow = Math.max(0, previousPrivateMessages.length + 1 - 5000);
        const evictedMessages = overflow ? previousPrivateMessages.slice(0, overflow) : [];
        db.privateMessages = [...previousPrivateMessages, message].slice(-5000);
        await recordMonitoredChatTerms(user, '', text, 'private');
        for (const oldMessage of evictedMessages) {
          const mediaUrl = oldMessage?.media?.url;
          if (mediaUrl) removePrivateMediaIfUnreferenced(mediaUrl);
        }

        emitToUser(to, 'private-message', message);
        socket.emit('private-message', message);
        return { ok: true, messageId: message.id };
      },
      JSON.stringify([keyName(data?.to || ''), String(data?.text || '').trim().slice(0, 2000)])
    );
    sendSocketMessageResponse(socket, acknowledge, result);
  });
}

module.exports = { registerPrivateMessageHandler };
