'use strict';

function registerSessionDisconnectHandler(socket, deps = {}) {
  const {
    socketUsers, activeVoicePairs, callSignalWindows, voiceSignalWindows, roomSockets,
    emitToUser, clearActiveCallPairsForSession, removeSessionFromRoomRuntime, keyName,
    addMessage, emitPresenceToRoom, createId, now = Date.now, displayName, profile,
    schedulePrivateConversationCleanup, scheduleSessionDisconnectCleanup, emitState,
    clearTimeoutFn = clearTimeout
  } = deps;
  const functions = {
    emitToUser, clearActiveCallPairsForSession, removeSessionFromRoomRuntime, keyName,
    addMessage, emitPresenceToRoom, createId, now, displayName, profile,
    schedulePrivateConversationCleanup, scheduleSessionDisconnectCleanup, emitState, clearTimeoutFn
  };
  for (const [name, fn] of Object.entries(functions)) if (typeof fn !== 'function') throw new TypeError(name + ' must be a function');
  for (const [name, map] of Object.entries({ socketUsers, activeVoicePairs, callSignalWindows, voiceSignalWindows, roomSockets })) {
    if (!(map instanceof Map)) throw new TypeError(name + ' must be a Map');
  }
  if (!socket || typeof socket.on !== 'function') throw new TypeError('socket.on is required');

  socket.on('disconnect', async () => {
    if (socket.data.privateTypingTimer) {
      clearTimeoutFn(socket.data.privateTypingTimer);
      socket.data.privateTypingTimer = null;
    }
    if (socket.data.privateTypingTo) {
      emitToUser(socket.data.privateTypingTo, 'private-typing', {
        from: socket.data.user?.name || '',
        typing: false
      });
      socket.data.privateTypingTo = '';
    }

    const sid = socket.data.sid;
    const user = socket.data.user;
    const active = sid ? socketUsers.get(sid) : null;
    // A late disconnect from a superseded socket must never evict the new live session.
    if (!sid || !active || active.socketId !== socket.id) return;

    const room = active.room || user?.room || '';
    socketUsers.delete(sid);
    clearActiveCallPairsForSession(sid, user?.name || '');
    for (const [pair, state] of activeVoicePairs) {
      if (state.a === sid || state.b === sid) activeVoicePairs.delete(pair);
    }
    callSignalWindows.delete(sid);
    voiceSignalWindows.delete(sid);

    if (room) removeSessionFromRoomRuntime(sid, room);

    const accountStillInRoom = !!room && [...socketUsers.values()].some(other =>
      other.room === room && keyName(other.name) === keyName(user?.name)
    );
    if (user && room && !user.ghost && !accountStillInRoom) {
      const notice = {
        id: createId(), room, from: user.name, displayName: displayName(user.name),
        type: 'presence', presenceAction: 'leave', exitKind: 'chat', text: '',
        at: now(), profile: profile(user.name), role: user.role,
        presenceVisibility: user.hidden ? 'staff' : 'public'
      };
      try {
        await addMessage(notice);
        emitPresenceToRoom(room, notice);
      } catch (error) {
        console.warn('Disconnect presence could not be saved:', error.message);
      }
    }

    if (room) {
      const members = roomSockets.get(room) || new Set();
      for (const memberSid of [...members]) {
        const current = socketUsers.get(memberSid);
        if (!current || current.room !== room) members.delete(memberSid);
      }
      if (members.size === 0) roomSockets.delete(room);
    }

    if (user?.name) {
      schedulePrivateConversationCleanup(user.name);
      scheduleSessionDisconnectCleanup(sid, user);
    }
    emitState();
  });
}

module.exports = { registerSessionDisconnectHandler };
