'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerRoomMembershipHandlers } = require('../lib/chat/room-membership');

function fixture(options = {}) {
  const handlers = new Map(), events = [], messages = [], presence = [], emitted = [], states = [];
  const rooms = new Map([
    ['public', { id: 'public', kind: 'public', capacity: options.capacity ?? 10 }],
    ['voice', { id: 'voice', kind: 'voice', capacity: 10, mics: 2 }],
    ['locked', { id: 'locked', kind: 'public', capacity: 10, passwordHash: 'hash' }]
  ]);
  const socketUsers = new Map(options.socketUsers || []);
  const roomSockets = new Map(options.roomSockets || []);
  const sockets = new Map();
  const voiceSpeakers = new Map(options.voiceSpeakers || []);
  const user = options.user || { name: 'Alice', role: 'member', created: 1 };
  const socket = {
    id: options.socketId || 'socket-1',
    data: {},
    rooms: new Set(),
    connected: true,
    on: (event, handler) => handlers.set(event, handler),
    emit: (event, payload) => events.push({ event, payload }),
    join(room) { this.rooms.add(room); },
    leave(room) { this.rooms.delete(room); },
    disconnect() { this.connected = false; }
  };
  const previousSocket = options.previousSocket || null;
  if (previousSocket) sockets.set('sid-1', previousSocket);
  else sockets.set('sid-1', socket);

  registerRoomMembershipHandlers(socket, {
    isCurrentSessionSocket: so => !options.stale && so.data.sid === 'sid-1',
    sessionUser: sid => sid === 'sid-1' ? user : null,
    getRoom: room => rooms.get(room),
    siteModuleEnabled: () => options.voiceEnabled !== false,
    comparePassword: (password, hash) => password === 'secret' && hash === 'hash',
    globalBanned: () => !!options.globallyBanned,
    socketClientIp: () => '127.0.0.1',
    roomBanned: () => !!options.roomBanned,
    socketUsers,
    keyName: value => String(value || '').trim().toLowerCase(),
    socketBySession: sid => sockets.get(sid),
    removeSessionFromRoomRuntime: (sid, room) => {
      const members = roomSockets.get(room);
      if (members) { members.delete(sid); if (!members.size) roomSockets.delete(room); }
      const speakers = voiceSpeakers.get(room);
      if (speakers) { speakers.delete(sid); if (!speakers.size) voiceSpeakers.delete(room); }
    },
    displayName: name => name,
    profile: () => ({ avatar: '/avatar.png' }),
    createId: (() => { let i = 0; return () => 'id-' + (++i); })(),
    now: () => 1000,
    addMessage: async message => { messages.push(message); },
    emitPresenceToRoom: (room, message) => presence.push({ room, message }),
    emitVoiceState: room => states.push(room),
    cancelSessionDisconnectCleanup: sid => events.push({ event: 'cancel-session', payload: sid }),
    cancelPrivateConversationCleanup: name => events.push({ event: 'cancel-private', payload: name }),
    clearActiveCallPairsForSession: sid => events.push({ event: 'clear-calls', payload: sid }),
    roomSockets,
    welcomeSentSessions: options.welcomeSentSessions || new Set(),
    getWelcomeMessages: () => options.welcomeMessages || [],
    getBotWelcomeSettings: () => options.botWelcome || { enabled: false },
    emitState: () => events.push({ event: 'state' }),
    roomHistoryWithAnnouncements: () => [{ id: 'history' }],
    getVoiceSpeakers: room => voiceSpeakers.get(room) || new Map(),
    emitToRoom: (room, event, payload) => emitted.push({ room, event, payload })
  });
  return { handlers, events, messages, presence, emitted, states, rooms, socketUsers, roomSockets, sockets, voiceSpeakers, socket };
}

test('joins an authenticated room, emits welcome cards before history, and records presence once', async () => {
  const state = fixture({
    welcomeMessages: [{ enabled: true, text: 'Welcome', title: 'Hi' }],
    botWelcome: { enabled: true, text: 'هلا {name}' }
  });
  await state.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.deepEqual(state.socketUsers.get('sid-1').room, 'public');
  assert.ok(state.socket.rooms.has('public'));
  assert.deepEqual(state.roomSockets.get('public'), new Set(['sid-1']));
  const names = state.events.map(item => item.event);
  assert.ok(names.indexOf('room-joined') < names.indexOf('message'));
  assert.ok(names.indexOf('message') < names.indexOf('history'));
  assert.equal(state.messages.filter(item => item.presenceAction === 'join').length, 1);
  assert.equal(state.messages.find(item => item.bot).text, 'هلا Alice');
  assert.equal(state.emitted.length, 1);
});

test('rejects missing sessions, invalid rooms, disabled voice rooms, password, bans and capacity without moving', async () => {
  const missing = fixture();
  await missing.handlers.get('join')({ sid: 'bad', room: 'public' });
  assert.equal(missing.events[0].event, 'session-expired');

  const invalid = fixture();
  await invalid.handlers.get('join')({ sid: 'sid-1', room: 'missing' });
  assert.equal(invalid.events[0].event, 'join-error');

  const voice = fixture({ voiceEnabled: false });
  await voice.handlers.get('join')({ sid: 'sid-1', room: 'voice' });
  assert.match(voice.events[0].payload.error, /متوقفة/);

  const locked = fixture();
  await locked.handlers.get('join')({ sid: 'sid-1', room: 'locked', password: 'bad' });
  assert.match(locked.events[0].payload.error, /الباسورد/);

  const banned = fixture({ globallyBanned: true });
  await banned.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.match(banned.events[0].payload.error, /محظور/);

  const roomBanned = fixture({ roomBanned: true });
  await roomBanned.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.match(roomBanned.events[0].payload.error, /محظور/);

  const full = fixture({ capacity: 1, socketUsers: [['other', { name: 'Bob', room: 'public' }]] });
  await full.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.match(full.events[0].payload.error, /ممتلئة/);
  assert.equal(full.socketUsers.has('sid-1'), false);
});

test('capacity counts distinct accounts and permits another tab of an account already in the room', async () => {
  const state = fixture({ capacity: 1, socketUsers: [['other', { name: 'Alice', room: 'public' }]] });
  await state.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.equal(state.socketUsers.get('sid-1').room, 'public');
});

test('room moves clean old membership, avoids duplicate account presence, and joins target room', async () => {
  const state = fixture({
    socketUsers: [['sid-1', { name: 'Alice', room: 'public' }], ['other', { name: 'Alice', room: 'public' }]],
    roomSockets: [['public', new Set(['sid-1', 'other'])]]
  });
  state.socket.data.sid = 'sid-1';
  state.socket.data.user = { name: 'Alice', room: 'public' };
  state.socket.rooms.add('public');
  await state.handlers.get('join')({ sid: 'sid-1', room: 'voice' });
  assert.equal(state.socketUsers.get('sid-1').room, 'voice');
  assert.equal(state.roomSockets.has('public'), true);
  assert.equal(state.messages.some(item => item.presenceAction === 'move'), false);
  assert.ok(state.socket.rooms.has('voice'));
});

test('superseded sockets are disconnected and cannot duplicate presence or stale room ownership', async () => {
  const old = { id: 'old-socket', leave() {}, disconnect() { this.disconnected = true; }, emit() {} };
  const state = fixture({
    socketId: 'new-socket',
    previousSocket: old,
    socketUsers: [['sid-1', { name: 'Alice', room: 'public', socketId: 'old-socket' }]],
    roomSockets: [['public', new Set(['sid-1'])]]
  });
  state.socket.data.sid = 'sid-1';
  state.socket.data.user = { name: 'Alice', room: 'public' };
  state.socket.rooms.add('public');
  await state.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.equal(old.disconnected, true);
  assert.equal(state.socketUsers.get('sid-1').socketId, 'new-socket');
  assert.equal(state.messages.some(item => item.presenceAction === 'join'), false);
});

test('leave-room requires the active socket and its current room, then clears only ephemeral membership', async () => {
  const state = fixture({
    socketUsers: [['sid-1', { name: 'Alice', room: 'public' }]],
    roomSockets: [['public', new Set(['sid-1'])]]
  });
  state.socket.data.sid = 'sid-1';
  state.socket.data.user = { name: 'Alice', room: 'public' };
  state.socket.rooms.add('public');
  await state.handlers.get('leave-room')({ room: 'voice' });
  assert.equal(state.socketUsers.get('sid-1').room, 'public');
  await state.handlers.get('leave-room')({ room: 'public' });
  assert.equal(state.socketUsers.get('sid-1').room, '');
  assert.equal(state.roomSockets.has('public'), false);
  assert.equal(state.messages.some(item => item.presenceAction === 'leave'), true);
});

test('disconnect cleanup cannot be initiated by a stale socket and welcome cards are session-scoped', async () => {
  const state = fixture({ welcomeSentSessions: new Set(['sid-1']) });
  state.socket.data.sid = 'sid-1';
  state.socket.data.user = { name: 'Alice', room: 'public' };
  state.socket.rooms.add('public');
  await state.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.equal(state.events.some(item => item.event === 'message'), false);
  const stale = fixture({ stale: true });
  stale.socket.data.sid = 'sid-1';
  stale.socket.data.user = { name: 'Alice', room: 'public' };
  stale.socket.rooms.add('public');
  await stale.handlers.get('leave-room')({ room: 'public' });
  assert.equal(stale.socketUsers.has('sid-1'), false);
});
