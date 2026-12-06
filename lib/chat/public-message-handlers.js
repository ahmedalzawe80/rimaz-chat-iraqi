'use strict';

function createPublicMessage(user, room, text, dependencies) {
  return {
    id: dependencies.createId(),
    room,
    from: user.name,
    displayName: dependencies.displayName(user.name),
    type: 'text',
    text,
    at: dependencies.now(),
    likes: dependencies.userLikes(user),
    role: dependencies.roleOf(user),
    vip: dependencies.vipActive(user.name),
    profile: dependencies.profile(user.name)
  };
}

function registerPublicMessageRoutes(app, dependencies = {}) {
  const {
    requireAuth,
    globalBanResponse,
    requestClientIp,
    io,
    isCurrentSessionSocket,
    keyName,
    roomBanned,
    roomMuted,
    blockedChatTerm,
    recordMonitoredChatTerms = async () => {},
    roomMessageRateLimitError,
    canSendRoomMessage = () => true,
    processBuiltInBotCommand,
    db,
    createId = () => require('crypto').randomUUID(),
    now = Date.now,
    displayName,
    userLikes,
    roleOf,
    vipActive,
    profile,
    addMessage,
    logger = console
  } = dependencies;

  const requiredFunctions = {
    requireAuth, globalBanResponse, requestClientIp, isCurrentSessionSocket,
    keyName, roomBanned, roomMuted, blockedChatTerm, roomMessageRateLimitError,
    canSendRoomMessage, processBuiltInBotCommand, createId, now, displayName, userLikes, roleOf,
    vipActive, profile, addMessage
  };
  for (const [name, value] of Object.entries(requiredFunctions)) {
    if (typeof value !== 'function') throw new TypeError(name + ' must be a function');
  }
  if (!app || typeof app.post !== 'function') throw new TypeError('app.post is required');
  if (!db || typeof db !== 'object') throw new TypeError('db must be an object');
  if (!io?.sockets?.sockets || typeof io.to !== 'function') {
    throw new TypeError('io socket registry and room emitter are required');
  }

  app.post('/api/message', requireAuth, async (req, res) => {
    const user = req.user;
    if (globalBanResponse(res, user.name, requestClientIp(req))) return;

    const room = String(req.body.room || 'public');
    const text = String(req.body.text || '').trim().slice(0, 2000);
    if (!text) return res.status(400).json({ error: 'الرسالة فارغة' });

    const sessionId = String(req.get('x-session') || '');
    const joinedSocket = [...io.sockets.sockets.values()].find(socket =>
      socket.data?.sid === sessionId &&
      isCurrentSessionSocket(socket) &&
      keyName(socket.data?.user?.name || '') === keyName(user.name) &&
      socket.data?.user?.room === room &&
      socket.rooms.has(room)
    );
    if (!joinedSocket) {
      return res.status(403).json({ error: 'يجب دخول الغرفة أولاً قبل إرسال الرسائل' });
    }
    if (roomBanned(user.name, room)) return res.status(403).json({ error: 'أنت محظور من هذه الغرفة' });
    if (roomMuted(user.name, room)) return res.status(403).json({ error: 'أنت مكتوم في هذه الغرفة' });
    if (!canSendRoomMessage(user)) return res.status(403).json({ error: 'إرسال رسائل الغرف يتطلب عدد اللايكات المحدد من الإدارة' });
    if (blockedChatTerm(text)) return res.status(403).json({ error: 'رسالتك تحتوي على كلمة غير مسموح بها' });

    const rateError = roomMessageRateLimitError(sessionId, text);
    if (rateError) return res.status(429).json({ error: rateError });

    let botCommandError = null;
    if (await processBuiltInBotCommand(joinedSocket, user, room, text, (message, status = 403) => {
      botCommandError = { message, status };
    })) {
      if (botCommandError) return res.status(botCommandError.status).json({ error: botCommandError.message });
      return res.json({ ok: true, command: true });
    }

    if (!db.rooms.find(item => item.id === room)) return res.status(404).json({ error: 'الغرفة غير موجودة' });
    const message = createPublicMessage(user, room, text, {
      createId, now, displayName, userLikes, roleOf, vipActive, profile
    });
    try {
      await addMessage(message);
      await recordMonitoredChatTerms(user, room, text, 'public');
    } catch (error) {
      logger.error?.('HTTP room message save failed:', error.message);
      const queueFull = error?.message === 'Message persistence queue is full; message was not accepted';
      return res.status(queueFull ? 503 : 500).json({
        error: queueFull ? 'الخادم مشغول بحفظ الرسائل، حاول بعد قليل' : 'تعذر حفظ الرسالة'
      });
    }

    io.to(room).emit('message', message);
    return res.json({ ok: true, message });
  });

  return { routes: 1 };
}

function registerPublicMessageSocketHandler(socket, dependencies = {}) {
  const {
    isCurrentSessionSocket,
    executeSocketMessageRequest,
    sendSocketMessageResponse,
    globalBanned,
    socketClientIp,
    roomMuted,
    roomBanned,
    blockedChatTerm,
    recordMonitoredChatTerms = async () => {},
    roomMessageRateLimitError,
    canSendRoomMessage = () => true,
    processBuiltInBotCommand,
    db,
    addMessage,
    io,
    displayName,
    userLikes,
    roleOf,
    vipActive,
    profile,
    createId = () => require('crypto').randomUUID(),
    now = Date.now,
    logger = console
  } = dependencies;

  const requiredFunctions = {
    isCurrentSessionSocket, executeSocketMessageRequest, sendSocketMessageResponse,
    globalBanned, socketClientIp, roomMuted, roomBanned, blockedChatTerm,
    roomMessageRateLimitError, canSendRoomMessage, processBuiltInBotCommand, addMessage,
    displayName, userLikes, roleOf, vipActive, profile, createId, now
  };
  for (const [name, value] of Object.entries(requiredFunctions)) {
    if (typeof value !== 'function') throw new TypeError(name + ' must be a function');
  }
  if (!socket || typeof socket.on !== 'function') throw new TypeError('socket.on is required');
  if (!db || typeof db !== 'object') throw new TypeError('db must be an object');
  if (!io || typeof io.to !== 'function') throw new TypeError('io.to is required');

  socket.on('send-message', async (data, acknowledge) => {
    const sid = socket.data.sid;
    const result = await executeSocketMessageRequest(
      sid,
      data?.requestId,
      'public',
      async () => {
        const user = socket.data.user;
        if (!user || !isCurrentSessionSocket(socket)) {
          return { ok: false, error: 'انتهت جلسة الاتصال، أعد الدخول إلى الدردشة' };
        }

        const room = String(data?.room || '');
        if (!room || user.room !== room || !socket.rooms.has(room)) {
          return { ok: false, error: 'أنت خارج الغرفة' };
        }
        const targetRoom = db.rooms.find(item => item.id === room);
        if (!targetRoom) return { ok: false, error: 'الغرفة غير موجودة' };
        if (globalBanned(user.name, socketClientIp(socket))) {
          return { ok: false, error: 'لا يمكنك الكتابة أثناء الحظر العام' };
        }
        if (roomMuted(user.name, room) || roomBanned(user.name, room)) {
          return { ok: false, error: 'لا يمكنك الكتابة هنا' };
        }
        if (!canSendRoomMessage(user)) return { ok: false, error: 'إرسال رسائل الغرف يتطلب عدد اللايكات المحدد من الإدارة' };

        const text = String(data?.text || '').trim().slice(0, 2000);
        if (!text) return { ok: false, error: 'اكتب رسالة أولاً' };
        if (blockedChatTerm(text)) return { ok: false, error: 'رسالتك تحتوي على كلمة غير مسموح بها' };
        const rateError = roomMessageRateLimitError(sid, text);
        if (rateError) return { ok: false, error: rateError };

        let commandError = '';
        if (await processBuiltInBotCommand(socket, user, room, text, message => {
          commandError = message;
        })) {
          return commandError ? { ok: false, error: commandError } : { ok: true, command: true };
        }

        const message = createPublicMessage(user, room, text, {
          createId, now, displayName, userLikes, roleOf, vipActive, profile
        });
        try {
          await addMessage(message);
          await recordMonitoredChatTerms(user, room, text, 'public');
        } catch (error) {
          logger.error?.('Socket room message save failed:', error.message);
          const queueFull = error?.message === 'Message persistence queue is full; message was not accepted';
          return {
            ok: false,
            error: queueFull ? 'الخادم مشغول بحفظ الرسائل، حاول بعد قليل' : 'تعذر حفظ الرسالة، حاول مرة أخرى'
          };
        }

        io.to(room).emit('message', message);
        return { ok: true, messageId: message.id };
      },
      JSON.stringify([String(data?.room || ''), String(data?.text || '').trim().slice(0, 2000)])
    );
    sendSocketMessageResponse(socket, acknowledge, result);
  });

  return { registered: true };
}

module.exports = {
  registerPublicMessageRoutes,
  registerPublicMessageSocketHandler
};
