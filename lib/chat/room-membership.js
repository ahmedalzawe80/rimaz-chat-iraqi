'use strict';

function registerRoomMembershipHandlers(socket, deps = {}) {
  const {
    isCurrentSessionSocket, sessionUser, getRoom, hasPermission, siteModuleEnabled, comparePassword,
    globalBanned, socketClientIp, roomBanned, socketUsers, keyName, socketBySession,
    removeSessionFromRoomRuntime, displayName, profile, createId, now = Date.now,
    addMessage, emitPresenceToRoom, emitVoiceState, getUserLikes, cancelSessionDisconnectCleanup,
    cancelPrivateConversationCleanup, clearActiveCallPairsForSession, roomSockets,
    welcomeSentSessions, getWelcomeMessages, getBotWelcomeSettings, emitState,
    roomHistoryWithAnnouncements, getVoiceSpeakers, emitToRoom
  } = deps;
  const fns = { isCurrentSessionSocket, sessionUser, getRoom, hasPermission, siteModuleEnabled, comparePassword,
    globalBanned, socketClientIp, roomBanned, keyName, socketBySession, removeSessionFromRoomRuntime,
    displayName, profile, createId, now, addMessage, emitPresenceToRoom, emitVoiceState,
    cancelSessionDisconnectCleanup, cancelPrivateConversationCleanup, clearActiveCallPairsForSession,
    getWelcomeMessages, getBotWelcomeSettings, getUserLikes, emitState, roomHistoryWithAnnouncements,
    getVoiceSpeakers, emitToRoom };
  for (const [name, fn] of Object.entries(fns)) if (typeof fn !== 'function') throw new TypeError(`${name} must be a function`);
  for (const [name, map] of Object.entries({ socketUsers, roomSockets })) if (!(map instanceof Map)) throw new TypeError(`${name} must be a Map`);
  if (!(welcomeSentSessions instanceof Set)) throw new TypeError('welcomeSentSessions must be a Set');
  if (!socket || typeof socket.on !== 'function') throw new TypeError('socket.on is required');

  function accountHasOtherSession(room, name, excludedSid) {
    const wanted = keyName(name);
    return [...socketUsers.entries()].some(([otherSid, active]) => otherSid !== excludedSid && active.room === room && keyName(active.name) === wanted);
  }
  function pruneRoomMembers(room) {
    const members = roomSockets.get(room) || new Set();
    for (const memberSid of [...members]) {
      const active = socketUsers.get(memberSid);
      if (!active || active.room !== room) members.delete(memberSid);
    }
    if (!members.size) roomSockets.delete(room);
  }

  socket.on('join', async ({ sid, room = 'public', password = '' } = {}) => {
    const requestedSid = String(sid || '');
    if (socket.data.sid && (socket.data.sid !== requestedSid || !isCurrentSessionSocket(socket))) return;
    const user = sessionUser(requestedSid);
    if (!user) return socket.emit('session-expired', { error: 'انتهت جلسة الدخول؛ سجّل الدخول مرة أخرى' });
    const targetRoom = getRoom(room);
    if (!targetRoom) return socket.emit('join-error', { error: 'الغرفة غير موجودة' });
    if ((targetRoom.kind === 'voice' || targetRoom.micEnabled === true) && !siteModuleEnabled('voiceRooms')) return socket.emit('join-error', { error: 'الغرف الصوتية متوقفة من إدارة الموقع' });
    const canAccessRestrictedRooms = user.fullAdmin === true || hasPermission(user, 'room_access_restricted');
    if (targetRoom.passwordHash && !canAccessRestrictedRooms && !comparePassword(String(password || ''), targetRoom.passwordHash)) return socket.emit('join-error', { error: 'الغرفة مقفلة؛ أدخل الباسورد الصحيح' });
    if (globalBanned(user.name, socketClientIp(socket))) return socket.emit('join-error', { error: 'عنوان الإنترنت محظور من الدردشة، حاول بعد انتهاء 5 دقائق' });
    if (roomBanned(user.name, room)) return socket.emit('join-error', { error: 'أنت محظور من هذه الغرفة' });
    const likesRequired = Math.max(0, Math.min(1000000, Number(targetRoom.likesRequired) || 0));
    if (!user.fullAdmin && likesRequired > Number(getUserLikes(user) || 0)) return socket.emit('join-error', { error: 'تحتاج إلى ' + likesRequired + ' إعجاب للدخول إلى هذه الغرفة' });

    const capacity = Math.max(1, Number(targetRoom.capacity) || 200);
    const roomAccounts = new Set([...socketUsers.entries()].filter(([activeSid, active]) => activeSid !== sid && active.room === room).map(([, active]) => keyName(active.name)));
    if (!canAccessRestrictedRooms && !roomAccounts.has(keyName(user.name)) && roomAccounts.size >= capacity) return socket.emit('join-error', { error: 'الغرفة ممتلئة؛ اختر غرفة أخرى' });

    const previousSocket = socketBySession(sid);
    const replacingSocket = !!previousSocket && previousSocket.id !== socket.id;
    const previousRoom = socket.data.user?.room || socketUsers.get(sid)?.room || '';
    const alreadyInPreviousRoom = !!previousRoom && accountHasOtherSession(previousRoom, user.name, sid);
    const alreadyInTargetRoom = previousRoom === room || accountHasOtherSession(room, user.name, sid);

    if (previousRoom && previousRoom !== room) {
      if (replacingSocket) previousSocket.leave(previousRoom); else socket.leave(previousRoom);
      removeSessionFromRoomRuntime(sid, previousRoom);
      if (!user.ghost && !alreadyInPreviousRoom) {
        const notice = { id: createId(), room: previousRoom, from: user.name, displayName: displayName(user.name), type: 'presence', presenceAction: 'move', exitKind: 'room', targetRoom: room, text: '', at: now(), profile: profile(user.name), role: user.role, presenceVisibility: user.hidden ? 'staff' : 'public' };
        try { await addMessage(notice); emitPresenceToRoom(previousRoom, notice); }
        catch (error) { console.warn('Room-move presence could not be saved:', error.message); }
      }
      emitVoiceState(previousRoom);
      pruneRoomMembers(previousRoom);
    }
    if (replacingSocket && previousRoom === room) removeSessionFromRoomRuntime(sid, previousRoom);
    cancelSessionDisconnectCleanup(sid);
    cancelPrivateConversationCleanup(user.name);
    if (replacingSocket) clearActiveCallPairsForSession(sid, user.name);
    socket.data.sid = sid;
    socket.data.user = { ...user, room };
    socketUsers.set(sid, { ...user, room, socketId: socket.id, joinedAt: now() });
    if (replacingSocket) previousSocket.disconnect(true);
    socket.join(room);
    if (!roomSockets.has(room)) roomSockets.set(room, new Set());
    roomSockets.get(room).add(sid);
    socket.emit('room-joined', { room });

    if (!welcomeSentSessions.has(sid)) {
      for (const item of (getWelcomeMessages() || []).filter(entry => entry.enabled !== false && String(entry.text || '').trim())) {
        socket.emit('message', { id: 'welcome-' + createId(), room, from: 'شات ريماز', displayName: item.title || 'الترحيب', type: 'welcome', text: item.text, at: now(), profile: { nameColor: '#2877b9', bgColor: '#eaf5ff' } });
      }
      welcomeSentSessions.add(sid);
    }
    socket.emit('history', { room, items: roomHistoryWithAnnouncements(room, user, Number(user.created) || 0) });
    if (!user.ghost && !alreadyInTargetRoom) {
      const roomWelcome = String(targetRoom.welcomeMessage || '').trim();
      if (roomWelcome) {
        socket.emit('message', { id: 'room-welcome-' + createId(), room, from: 'إدارة الغرفة', displayName: '👋 ترحيب الغرفة', type: 'welcome', text: roomWelcome.slice(0, 500).replace(/\{name\}/g, displayName(user.name)), at: now(), profile: { nameColor: '#2877b9', bgColor: '#eaf5ff' } });
      }
      const notice = { id: createId(), room, from: user.name, displayName: displayName(user.name), type: 'presence', presenceAction: 'join', text: '', at: now(), profile: profile(user.name), role: user.role, presenceVisibility: user.hidden ? 'staff' : 'public' };
      try { await addMessage(notice); emitPresenceToRoom(room, notice); }
      catch (error) { console.warn('Join presence could not be saved:', error.message); }
      const bot = getBotWelcomeSettings();
      if (bot?.enabled === true && room === 'public') {
        const welcomeText = String(bot.text || 'أهلاً وسهلاً بك في دردشة رماز ❤️').slice(0, 240);
        const welcomeMessage = { id: createId(), room, from: 'رماز بوت', displayName: '🤖 رماز بوت', type: 'text', text: welcomeText.replace(/\{name\}/g, displayName(user.name)), at: now(), role: 'bot', bot: true };
        try { await addMessage(welcomeMessage); emitToRoom(room, 'message', welcomeMessage); }
        catch (error) { console.warn('Welcome bot message failed:', error.message); }
      }
    }
    emitState();
    if (getRoom(room)?.kind === 'voice' || getRoom(room)?.micEnabled === true) {
      for (const [speakerSid] of getVoiceSpeakers(room) || []) socketBySession(speakerSid)?.emit('voice-peer-joined', { room, sid, name: user.name });
      emitVoiceState(room);
    }
  });

  socket.on('leave-room', async ({ room } = {}) => {
    const user = socket.data.user, sid = socket.data.sid;
    if (!isCurrentSessionSocket(socket) || !user || !room || room !== user.room || !socket.rooms.has(room)) return;
    const accountStillInRoom = accountHasOtherSession(room, user.name, sid);
    socket.leave(room);
    removeSessionFromRoomRuntime(sid, room);
    if (socketUsers.get(sid)) socketUsers.get(sid).room = '';
    if (socket.data.user) socket.data.user.room = '';
    if (!user.ghost && !accountStillInRoom) {
      const notice = { id: createId(), room, from: user.name, displayName: displayName(user.name), type: 'presence', presenceAction: 'leave', exitKind: 'room', text: '', at: now(), profile: profile(user.name), role: user.role, presenceVisibility: user.hidden ? 'staff' : 'public' };
      try { await addMessage(notice); emitPresenceToRoom(room, notice); }
      catch (error) { console.warn('Leave presence could not be saved:', error.message); }
    }
    pruneRoomMembers(room);
    emitState();
  });
}
module.exports = { registerRoomMembershipHandlers };
