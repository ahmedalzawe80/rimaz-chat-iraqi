'use strict';

function registerVoicePeerSignaling(socket, {
  isCurrentSessionSocket, siteModuleEnabled, allowVoiceSignal,
  validSessionDescription, validIceCandidate, voiceSpeakers, roomSockets,
  socketUsers, pruneActiveVoicePairs, voiceRoomPairKey, activeVoicePairs,
  maxActivePairs = 8192, pairTtlMs = 120000, socketBySession, now = Date.now
} = {}) {
  if (!socket || typeof socket.on !== 'function') throw new TypeError('socket.on is required');
  const functions = { isCurrentSessionSocket, siteModuleEnabled, allowVoiceSignal,
    validSessionDescription, validIceCandidate, pruneActiveVoicePairs, voiceRoomPairKey, socketBySession, now };
  for (const [name, value] of Object.entries(functions)) {
    if (typeof value !== 'function') throw new TypeError(`${name} must be a function`);
  }
  for (const [name, value] of Object.entries({ voiceSpeakers, roomSockets, socketUsers, activeVoicePairs })) {
    if (!(value instanceof Map)) throw new TypeError(`${name} must be a Map`);
  }
  if (!Number.isInteger(maxActivePairs) || maxActivePairs < 1) throw new TypeError('maxActivePairs must be a positive integer');
  if (!Number.isFinite(pairTtlMs) || pairTtlMs <= 0) throw new TypeError('pairTtlMs must be positive');

  socket.on('voice-peer-offer',d=>{
    if(!isCurrentSessionSocket(socket)||!siteModuleEnabled('voiceRooms'))return;
    const u=socket.data.user,sid=socket.data.sid,room=u?.room;
    if(!u||!sid||!d||d.room!==room||!socket.rooms.has(room)||!allowVoiceSignal(sid)||!validSessionDescription(d.offer,'offer'))return;
    const speakers=voiceSpeakers.get(room),members=roomSockets.get(room);
    if(!speakers?.has(sid)||!members?.has(d.to)||d.to===sid)return;
    const target=socketUsers.get(d.to);
    if(!target||target.room!==room)return;
    pruneActiveVoicePairs();
    const pairKey=voiceRoomPairKey(room,sid,d.to);
    if(!activeVoicePairs.has(pairKey)&&activeVoicePairs.size>=maxActivePairs)return;
    activeVoicePairs.set(pairKey,{room,a:sid,b:d.to,offerer:sid,created:now()});
    socketBySession(d.to)?.emit('voice-peer-offer',{room,from:sid,fromName:u.name,offer:d.offer});
  });
  socket.on('voice-peer-answer',d=>{
    if(!isCurrentSessionSocket(socket)||!siteModuleEnabled('voiceRooms'))return;
    const u=socket.data.user,sid=socket.data.sid,room=u?.room;
    if(!u||!sid||!d||d.room!==room||!socket.rooms.has(room)||!allowVoiceSignal(sid)||!validSessionDescription(d.answer,'answer'))return;
    const speakers=voiceSpeakers.get(room),members=roomSockets.get(room),state=activeVoicePairs.get(voiceRoomPairKey(room,d.to,sid));
    if(!members?.has(sid)||!speakers?.has(d.to)||!state||now()-state.created>pairTtlMs||state.offerer!==d.to||state.b!==sid)return;
    socketBySession(d.to)?.emit('voice-peer-answer',{room,from:sid,answer:d.answer});
  });
  socket.on('voice-peer-ice',d=>{
    if(!isCurrentSessionSocket(socket)||!siteModuleEnabled('voiceRooms'))return;
    const u=socket.data.user,sid=socket.data.sid,room=u?.room;
    if(!u||!sid||!d||d.room!==room||!socket.rooms.has(room)||!allowVoiceSignal(sid)||!validIceCandidate(d.candidate))return;
    const members=roomSockets.get(room),state=activeVoicePairs.get(voiceRoomPairKey(room,sid,d.to));
    if(!members?.has(sid)||!members?.has(d.to)||!state||now()-state.created>pairTtlMs||(state.a!==sid&&state.b!==sid)||(state.a!==d.to&&state.b!==d.to))return;
    socketBySession(d.to)?.emit('voice-peer-ice',{room,from:sid,candidate:d.candidate});
  });
}

module.exports = { registerVoicePeerSignaling };
