'use strict';

function registerPrivateCallSignaling(socket, {
  isCurrentSessionSocket, siteModuleEnabled, canMedia, allowCallSignal,
  validSessionDescription, validIceCandidate, keyName, socketUsers,
  activeCallPairs, callPairKey, clearActiveCallPair, socketBySession,
  voiceSpeakers, displayName, profile, roleOf, vipActive, userLikes,
  privateMediaLikesRequired = 500, now = Date.now,
  scheduleTimeout = setTimeout, cancelTimeout = clearTimeout
} = {}) {
  if (!socket || typeof socket.on !== 'function') throw new TypeError('socket.on is required');
  const functions = {
    isCurrentSessionSocket, siteModuleEnabled, canMedia, allowCallSignal,
    validSessionDescription, validIceCandidate, keyName, callPairKey,
    clearActiveCallPair, socketBySession, displayName, profile, roleOf,
    vipActive, userLikes, now, scheduleTimeout, cancelTimeout
  };
  for (const [name, value] of Object.entries(functions)) {
    if (typeof value !== 'function') throw new TypeError(`${name} must be a function`);
  }
  for (const [name, value] of Object.entries({ socketUsers, activeCallPairs, voiceSpeakers })) {
    if (!(value instanceof Map)) throw new TypeError(`${name} must be a Map`);
  }
  const getRequiredLikes = () => Number(typeof privateMediaLikesRequired === 'function' ? privateMediaLikesRequired() : privateMediaLikesRequired);
  if (!Number.isInteger(getRequiredLikes()) || getRequiredLikes() < 0) {
    throw new TypeError('privateMediaLikesRequired must be a non-negative integer');
  }

  socket.on('call-offer', d => {
    if (!isCurrentSessionSocket(socket)) return;
    if (!siteModuleEnabled('videoCalls')) return socket.emit('call-failed', { error: 'المكالمات متوقفة من إدارة الموقع' });
    const u = socket.data.user, sid = socket.data.sid;
    if (!u || !sid || !d?.to) return;
    if (!canMedia(u)) return socket.emit('call-failed', { error: `الاتصال الصوتي والكاميرا يفتحان عند ${getRequiredLikes()} إعجاب من المتصل` });
    if (!allowCallSignal(sid)) return socket.emit('call-failed', { error: 'طلبات الاتصال كثيرة جداً، حاول بعد قليل' });
    if (!validSessionDescription(d.offer, 'offer')) return socket.emit('call-failed', { error: 'بيانات الاتصال غير صالحة' });
    const target = [...socketUsers.entries()].find(([targetSid, x]) => targetSid !== sid && keyName(x.name) === keyName(d.to));
    if (!target) return socket.emit('call-failed', { error: 'المستخدم غير متصل' });
    for (const [oldPair, oldState] of activeCallPairs) {
      const pendingCallee = socketUsers.get(oldState.callee);
      const waitingOnRoomMic = !!pendingCallee && voiceSpeakers.get(pendingCallee.room)?.has(oldState.callee);
      if (!oldState.answered && now() - oldState.created > 120000 && !waitingOnRoomMic) clearActiveCallPair(oldPair);
      else if (oldState.caller === sid || oldState.callee === sid || oldState.caller === target[0] || oldState.callee === target[0]) {
        return socket.emit('call-failed', { error: 'أحد الطرفين مشغول باتصال آخر' });
      }
    }
    const pair = callPairKey(sid, target[0]);
    const state = { caller: sid, callee: target[0], created: now(), video: !!d.video, answered: false, timeout: null };
    activeCallPairs.set(pair, state);
    const timeoutCall = () => {
      if (activeCallPairs.get(pair) !== state || state.answered) return;
      if (now() - state.created > 120000) {
        clearActiveCallPair(pair);
        socket.emit('call-timeout', { from: target[1].name });
        socketBySession(target[0])?.emit('call-timeout', { from: u.name });
        return;
      }
      const callee = socketUsers.get(target[0]);
      if (callee && voiceSpeakers.get(callee.room)?.has(target[0])) {
        state.timeout = scheduleTimeout(timeoutCall, 60000);
        state.timeout.unref?.();
        return;
      }
      clearActiveCallPair(pair);
      socket.emit('call-timeout', { from: target[1].name });
      socketBySession(target[0])?.emit('call-timeout', { from: u.name });
    };
    state.timeout = scheduleTimeout(timeoutCall, 60000);
    state.timeout.unref?.();
    socketBySession(target[0])?.emit('call-offer', {
      from: u.name,
      fromDisplayName: displayName(u.name),
      fromProfile: (() => {
        const p = profile(u.name);
        return { avatar: p.avatar || '', displayName: p.displayName || '', rank: p.rank || '', rankUntil: p.rankUntil || 0, gifts: (p.gifts || []).slice(0, 1), vipUntil: p.vipUntil || 0 };
      })(),
      fromRole: roleOf(u),
      fromVip: vipActive(u.name),
      fromLikes: userLikes(u),
      offer: d.offer,
      video: !!d.video
    });
  });

  socket.on('call-answer', d => {
    if (!isCurrentSessionSocket(socket)) return;
    if (!siteModuleEnabled('videoCalls')) return;
    const u = socket.data.user, sid = socket.data.sid;
    if (!u || !sid || !d?.to) return;
    if (!allowCallSignal(sid)) return socket.emit('error-msg', { error: 'طلبات الاتصال كثيرة جداً، حاول بعد قليل' });
    if (!validSessionDescription(d.answer, 'answer')) return socket.emit('error-msg', { error: 'بيانات الرد غير صالحة' });
    if (voiceSpeakers.get(u.room)?.has(sid)) return socket.emit('call-answer-denied', { reason: 'room-mic' });
    const target = [...socketUsers.entries()].find(([targetSid, x]) => targetSid !== sid && keyName(x.name) === keyName(d.to));
    if (!target) return;
    const pair = callPairKey(sid, target[0]), state = activeCallPairs.get(pair);
    if (!state || state.callee !== sid || state.caller !== target[0]) return;
    if (now() - state.created > 120000) {
      clearActiveCallPair(pair);
      socket.emit('call-timeout', { from: target[1].name });
      socketBySession(target[0])?.emit('call-timeout', { from: u.name });
      return;
    }
    if (!socketBySession(state.caller)) {
      clearActiveCallPair(pair);
      return;
    }
    if (!canMedia(target[1])) {
      clearActiveCallPair(pair);
      socket.emit('call-answer-denied', { reason: 'sender-likes' });
      socketBySession(target[0])?.emit('call-failed', { error: `الاتصال يحتاج ${getRequiredLikes()} إعجاب من المتصل` });
      return;
    }
    state.answered = true;
    if (state.timeout) {
      cancelTimeout(state.timeout);
      state.timeout = null;
    }
    socket.emit('call-answer-accepted');
    socketBySession(target[0])?.emit('call-answer', { from: u.name, answer: d.answer, video: state.video });
  });

  socket.on('call-reject', d => {
    const u = socket.data.user, sid = socket.data.sid;
    if (!isCurrentSessionSocket(socket) || !u || !d?.to || !allowCallSignal(sid)) return;
    const target = [...socketUsers.entries()].find(([targetSid, x]) => targetSid !== sid && keyName(x.name) === keyName(d.to));
    if (!target) return;
    const pair = callPairKey(sid, target[0]), state = activeCallPairs.get(pair);
    if (!state || state.callee !== sid || state.caller !== target[0]) return;
    clearActiveCallPair(pair);
    socketBySession(target[0])?.emit('call-rejected', { from: u.name, reason: String(d.reason || 'declined').slice(0, 32) });
  });

  socket.on('call-end', d => {
    const u = socket.data.user, sid = socket.data.sid;
    if (!isCurrentSessionSocket(socket) || !u || !sid || !d?.to) return;
    const target = [...socketUsers.entries()].find(([targetSid, x]) => targetSid !== sid && keyName(x.name) === keyName(d.to));
    if (!target) return;
    const pair = callPairKey(sid, target[0]), state = activeCallPairs.get(pair);
    if (!state || (state.caller !== sid && state.callee !== sid)) return;
    clearActiveCallPair(pair);
    socketBySession(target[0])?.emit('call-ended', { from: u.name });
  });

  socket.on('ice', d => {
    const u = socket.data.user, sid = socket.data.sid;
    if (!isCurrentSessionSocket(socket) || !u || !sid || !d?.to) return;
    if (!allowCallSignal(sid)) return;
    if (!validIceCandidate(d.candidate)) return;
    const target = [...socketUsers.entries()].find(([targetSid, x]) => targetSid !== sid && keyName(x.name) === keyName(d.to));
    if (!target) return;
    const state = activeCallPairs.get(callPairKey(sid, target[0]));
    if (!state || (!state.answered && now() - state.created > 120000)) return;
    socketBySession(target[0])?.emit('ice', { from: u.name, candidate: d.candidate });
  });
}

module.exports = { registerPrivateCallSignaling };
