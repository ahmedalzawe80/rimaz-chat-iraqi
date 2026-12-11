'use strict';

function registerRoomMicrophoneControls(socket, {
  isCurrentSessionSocket,
  siteModuleEnabled,
  canRaiseRoomMic,
  getRoom,
  roomMicLikesRequired,
  socketUsers,
  voiceSpeakers,
  roomSockets,
  displayName,
  profile,
  emitVoiceState,
  now = Date.now
} = {}) {
  if (!socket || typeof socket.on !== 'function') throw new TypeError('socket.on is required');
  const functions = {
    isCurrentSessionSocket, siteModuleEnabled, canRaiseRoomMic, getRoom,
    displayName, profile, emitVoiceState, now
  };
  for (const [name, value] of Object.entries(functions)) {
    if (typeof value !== 'function') throw new TypeError(`${name} must be a function`);
  }
  for (const [name, value] of Object.entries({ socketUsers, voiceSpeakers, roomSockets })) {
    if (!(value instanceof Map)) throw new TypeError(`${name} must be a Map`);
  }
  const getRequiredLikes = () => Number(typeof roomMicLikesRequired === 'function' ? roomMicLikesRequired() : roomMicLikesRequired);
  if (!Number.isFinite(getRequiredLikes()) || getRequiredLikes() < 0) {
    throw new TypeError('roomMicLikesRequired must be a non-negative number');
  }

  socket.on('request-mic', ({ room, raised, seatIndex } = {}) => {
    if (!isCurrentSessionSocket(socket)) return;
    if (!siteModuleEnabled('voiceRooms')) return socket.emit('error-msg', { error: 'الغرف الصوتية متوقفة من إدارة الموقع' });
    const user = socket.data.user, sid = socket.data.sid;
    if (!user || !sid || !room || user.room !== room || !socket.rooms.has(room)) return;
    const roomRecord = getRoom(room);
    const speakers = voiceSpeakers.get(room) || new Map();
    if (!roomRecord || (roomRecord.kind !== 'voice' && roomRecord.micEnabled !== true)) return socket.emit('error-msg', { error: 'المايك غير مفعّل في هذه الغرفة' });
    if (raised) {
      if (!canRaiseRoomMic(user)) {
        const error = `رفع المايك في الغرف الصوتية يفتح عند ${getRequiredLikes()} إعجاب من صاحب الحساب`;
        socket.emit('voice-mic-denied', { error });
        return socket.emit('error-msg', { error });
      }
      const limit = Math.max(1, Math.min(20, Number(roomRecord.mics) || 5));
      const requested = Number(seatIndex);
      if (!Number.isInteger(requested) || requested < 0 || requested >= limit) {
        const error = 'رقم مقعد المايك غير صالح';
        socket.emit('voice-mic-denied', { error });
        return socket.emit('error-msg', { error });
      }
      const occupied = [...speakers.entries()].find(([peerSid, speaker]) => peerSid !== sid && Number(speaker.seatIndex) === requested);
      if (occupied) {
        const error = 'هذا المقعد مشغول، اختَر مقعداً فارغاً';
        socket.emit('voice-mic-denied', { error });
        return socket.emit('error-msg', { error });
      }
      if (speakers.size >= limit && !speakers.has(sid)) {
        const error = 'اكتمل عدد المايكات في هذه الغرفة';
        socket.emit('voice-mic-denied', { error });
        return socket.emit('error-msg', { error });
      }
      const previous = speakers.get(sid);
      if (previous && Number(previous.seatIndex) === requested) {
        const peers = [...(roomSockets.get(room) || new Set())]
          .filter(peerSid => peerSid !== sid)
          .map(peerSid => ({ sid: peerSid, name: socketUsers.get(peerSid)?.name || '' }));
        socket.emit('voice-mic-granted', { room, peers });
        return;
      }
      if (previous && Number(previous.seatIndex) !== requested) {
        const error = 'أنت مرفوع على مقعد آخر؛ اخفض المايك أولاً';
        socket.emit('voice-mic-denied', { error });
        return socket.emit('error-msg', { error });
      }
      speakers.set(sid, {
        sid,
        name: user.name,
        displayName: displayName(user.name),
        avatar: profile(user.name).avatar || '',
        seatIndex: requested,
        at: now()
      });
      voiceSpeakers.set(room, speakers);
      const peers = [...(roomSockets.get(room) || new Set())]
        .filter(peerSid => peerSid !== sid)
        .map(peerSid => ({ sid: peerSid, name: socketUsers.get(peerSid)?.name || '' }));
      socket.emit('voice-mic-granted', { room, peers });
    } else {
      if (!speakers.has(sid)) {
        socket.emit('voice-mic-lowered', { room });
        return;
      }
      speakers.delete(sid);
      if (!speakers.size) voiceSpeakers.delete(room);
      socket.emit('voice-mic-lowered', { room });
    }
    emitVoiceState(room);
  });
}

module.exports = { registerRoomMicrophoneControls };
