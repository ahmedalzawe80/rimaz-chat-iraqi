'use strict';

function createRoomRuntime({
  roomSockets, socketUsers, voiceSpeakers, activeVoicePairs,
  getRooms, emitRoom, socketBySession
} = {}) {
  for (const [name, value] of Object.entries({ roomSockets, socketUsers, voiceSpeakers, activeVoicePairs })) {
    if (!(value instanceof Map)) throw new TypeError(`${name} must be a Map`);
  }
  if (typeof getRooms !== 'function') throw new TypeError('getRooms must be a function');
  if (typeof emitRoom !== 'function') throw new TypeError('emitRoom must be a function');
  if (typeof socketBySession !== 'function') throw new TypeError('socketBySession must be a function');

  function clearVoicePairsForSession(room, sessionId) {
    for (const [key, state] of activeVoicePairs) {
      if (state?.room === room && (state.a === sessionId || state.b === sessionId)) activeVoicePairs.delete(key);
    }
  }

  function emitVoiceState(room) {
    const definition = (getRooms() || []).find(item => item.id === room);
    if (!definition || (definition.kind !== 'voice' && definition.micEnabled !== true)) return false;
    const speakers = [...(voiceSpeakers.get(room) || new Map()).values()]
      .sort((a, b) => Number(a.seatIndex) - Number(b.seatIndex));
    emitRoom(room, 'voice-state', { room, speakers, count: speakers.length, limit: Number(definition.mics) || 5 });
    return true;
  }

  function removeSessionFromRoom(sessionId, room) {
    if (!sessionId || !room) return false;
    const members = roomSockets.get(room);
    if (members) {
      members.delete(sessionId);
      for (const peerSessionId of members) {
        if (peerSessionId !== sessionId) socketBySession(peerSessionId)?.emit('voice-peer-left', { room, sid: sessionId });
      }
      if (members.size === 0) roomSockets.delete(room);
    }
    const speakers = voiceSpeakers.get(room);
    if (speakers) {
      speakers.delete(sessionId);
      if (speakers.size === 0) voiceSpeakers.delete(room);
    }
    clearVoicePairsForSession(room, sessionId);
    emitVoiceState(room);
    return true;
  }

  function clearDeletedRoom(room) {
    const members = [...(roomSockets.get(room) || [])];
    for (const sessionId of members) {
      const socket = socketBySession(sessionId);
      socket?.leave(room);
      if (socket?.data?.user) socket.data.user.room = '';
      const active = socketUsers.get(sessionId);
      if (active) active.room = '';
      removeSessionFromRoom(sessionId, room);
      socket?.emit('kicked', { room, deleted: true });
    }
    roomSockets.delete(room);
    voiceSpeakers.delete(room);
    for (const [key, state] of activeVoicePairs) {
      if (state?.room === room) activeVoicePairs.delete(key);
    }
    return members.length;
  }

  return { emitVoiceState, removeSessionFromRoom, clearDeletedRoom };
}

module.exports = { createRoomRuntime };
