'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerRoomMembershipHandlers } = require('../lib/chat/room-membership');

function fixture(options = {}) {
  const handlers = new Map(), events = [], messages = [], presence = [], emitted = [], voiceStates = [];
  const rooms = new Map([
    ['public', { id: 'public', kind: 'public', capacity: options.capacity ?? 10, likesRequired: options.likesRequired ?? 0 }],
    ['voice', { id: 'voice', kind: 'voice', capacity: 10, mics: 2 }],
    ['mic-enabled', { id: 'mic-enabled', kind: 'public', micEnabled: true, capacity: 10, mics: 3 }],
    ['locked', { id: 'locked', kind: 'public', capacity: 10, passwordHash: 'hash' }]
  ]);
  const socketUsers = new Map(options.socketUsers || []), roomSockets = new Map(options.roomSockets || []);
  const sockets = new Map(), voiceSpeakers = new Map(options.voiceSpeakers || []);
  const user = options.user || { name: 'Alice', role: 'member', created: 1, likes: 0 };
  const socket = {
    id: options.socketId || 'socket-1', data: {}, rooms: new Set(), connected: true,
    on: (event, handler) => handlers.set(event, handler),
    emit: (event, payload) => events.push({ event, payload }),
    join(room) { this.rooms.add(room); }, leave(room) { this.rooms.delete(room); },
    disconnect() { this.connected = false; }
  };
  const oldSocket = options.previousSocket || null;
  if (oldSocket) sockets.set('sid-1', oldSocket); else sockets.set('sid-1', socket);
  const welcomes = options.welcomeSentSessions || new Set();
  registerRoomMembershipHandlers(socket, {
    isCurrentSessionSocket: so => !options.stale && so.data.sid === 'sid-1',
    sessionUser: sid => sid === 'sid-1' ? user : null,
    getRoom: room => rooms.get(room), hasPermission: (_user, permission) => (options.permissions || []).includes(permission), siteModuleEnabled: () => options.voiceEnabled !== false,
    comparePassword: (password, hash) => password === 'secret' && hash === 'hash',
    globalBanned: () => !!options.globallyBanned, socketClientIp: () => '127.0.0.1',
    roomBanned: () => !!options.roomBanned, socketUsers,
    keyName: value => String(value || '').trim().toLowerCase(),
    socketBySession: sid => sockets.get(sid),
    removeSessionFromRoomRuntime: (sid, room) => {
      const members = roomSockets.get(room); if (members) { members.delete(sid); if (!members.size) roomSockets.delete(room); }
      const speakers = voiceSpeakers.get(room); if (speakers) { speakers.delete(sid); if (!speakers.size) voiceSpeakers.delete(room); }
    },
    displayName: name => name, profile: () => ({ avatar: '/avatar.png' }),
    getUserLikes: options.getUserLikes || (member => Number(member?.likes || 0)),
    createId: (() => { let i = 0; return () => 'id-' + (++i); })(), now: () => 1000,
    addMessage: async message => messages.push(message),
    emitPresenceToRoom: (room, message) => presence.push({ room, message }),
    emitVoiceState: room => voiceStates.push(room), cancelSessionDisconnectCleanup: () => {},
    cancelPrivateConversationCleanup: () => {}, clearActiveCallPairsForSession: () => {},
    roomSockets, welcomeSentSessions: welcomes,
    getWelcomeMessages: () => options.welcomeMessages || [],
    getBotWelcomeSettings: () => options.botWelcome || { enabled: false },
    emitState: () => events.push({ event: 'state' }),
    roomHistoryWithAnnouncements: () => [{ id: 'history' }],
    getVoiceSpeakers: room => voiceSpeakers.get(room) || new Map(),
    emitToRoom: (room, event, payload) => emitted.push({ room, event, payload })
  });
  return { handlers, events, messages, presence, emitted, voiceStates, rooms, socketUsers, roomSockets, sockets, socket };
}

test('join preserves welcome-before-history order and one-time session cards', async () => {
  const s = fixture({ welcomeMessages: [{ enabled: true, text: 'Welcome', title: 'Hi' }], botWelcome: { enabled: true, text: 'هلا {name}' } });
  await s.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.equal(s.socketUsers.get('sid-1').room, 'public');
  assert.ok(s.socket.rooms.has('public'));
  assert.deepEqual(s.roomSockets.get('public'), new Set(['sid-1']));
  const names = s.events.map(x => x.event);
  assert.ok(names.indexOf('room-joined') < names.indexOf('message'));
  assert.ok(names.indexOf('message') < names.indexOf('history'));
  assert.equal(s.messages.filter(x => x.presenceAction === 'join').length, 1);
  assert.equal(s.messages.find(x => x.bot).text, 'هلا Alice');
  assert.equal(s.emitted.length, 1);
  const second = fixture({ welcomeSentSessions: new Set(['sid-1']) });
  await second.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.equal(second.events.some(x => x.event === 'message'), false);
});

test('join rejects missing session, bad room, disabled voice, password, bans and full room without mutating state', async () => {
  const cases = [
    [fixture(), { sid: 'bad', room: 'public' }, /انتهت جلسة/],
    [fixture(), { sid: 'sid-1', room: 'missing' }, /غير موجودة/],
    [fixture({ voiceEnabled: false }), { sid: 'sid-1', room: 'voice' }, /متوقفة/],
    [fixture(), { sid: 'sid-1', room: 'locked', password: 'bad' }, /الباسورد/],
    [fixture({ globallyBanned: true }), { sid: 'sid-1', room: 'public' }, /محظور/],
    [fixture({ roomBanned: true }), { sid: 'sid-1', room: 'public' }, /محظور/],
    [fixture({ capacity: 1, socketUsers: [['other', { name: 'Bob', room: 'public' }]] }), { sid: 'sid-1', room: 'public' }, /ممتلئة/]
  ];
  for (const [s, payload, expected] of cases) {
    await s.handlers.get('join')(payload);
    assert.match(s.events[0].payload.error, expected);
    assert.equal(s.socketUsers.has('sid-1'), false);
  }
});

test('microphone-enabled public rooms use the voice module gate and announce their voice state', async () => {
  const denied = fixture({ voiceEnabled: false });
  await denied.handlers.get('join')({ sid: 'sid-1', room: 'mic-enabled' });
  assert.match(denied.events[0].payload.error, /الغرف الصوتية متوقفة/);
  const allowed = fixture();
  await allowed.handlers.get('join')({ sid: 'sid-1', room: 'mic-enabled' });
  assert.equal(allowed.socketUsers.get('sid-1').room, 'mic-enabled');
  assert.deepEqual(allowed.voiceStates, ['mic-enabled']);
});

test('room entry likes threshold blocks under-threshold users and exempts full administrators', async () => {
  const denied = fixture({ likesRequired: 25, user: { name: 'Alice', role: 'member', likes: 24 } });
  await denied.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.match(denied.events[0].payload.error, /تحتاج إلى 25 إعجاب/);
  assert.equal(denied.socketUsers.has('sid-1'), false);
  assert.equal(denied.socket.rooms.has('public'), false);
  assert.equal(denied.messages.length, 0);

  const allowed = fixture({ likesRequired: 25, user: { name: 'Alice', role: 'member', likes: 25 } });
  await allowed.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.equal(allowed.socketUsers.get('sid-1').room, 'public');

  const fullAdmin = fixture({ likesRequired: 25, user: { name: 'Admin', role: 'admin', fullAdmin: true, likes: 0 } });
  await fullAdmin.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.equal(fullAdmin.socketUsers.get('sid-1').room, 'public');
});

test('capacity is counted by distinct account and allows another tab for an existing account', async () => {
  const s = fixture({ capacity: 1, socketUsers: [['other', { name: 'Alice', room: 'public' }]] });
  await s.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.equal(s.socketUsers.get('sid-1').room, 'public');
});

test('room move preserves duplicate-account presence suppression and old-room membership', async () => {
  const s = fixture({
    socketUsers: [['sid-1', { name: 'Alice', room: 'public' }], ['other', { name: 'Alice', room: 'public' }]],
    roomSockets: [['public', new Set(['sid-1', 'other'])]]
  });
  s.socket.data.sid = 'sid-1'; s.socket.data.user = { name: 'Alice', room: 'public' }; s.socket.rooms.add('public');
  await s.handlers.get('join')({ sid: 'sid-1', room: 'voice' });
  assert.equal(s.socketUsers.get('sid-1').room, 'voice');
  assert.deepEqual(s.roomSockets.get('public'), new Set(['other']));
  assert.equal(s.messages.some(x => x.presenceAction === 'move'), false);
  assert.ok(s.socket.rooms.has('voice'));
});

test('replacing a session socket disconnects the old socket and retains one active owner', async () => {
  const old = { id: 'old', leave() {}, disconnect() { this.disconnected = true; }, emit() {} };
  const s = fixture({ socketId: 'new', previousSocket: old, socketUsers: [['sid-1', { name: 'Alice', room: 'public', socketId: 'old' }]], roomSockets: [['public', new Set(['sid-1'])]] });
  s.socket.data.sid = 'sid-1'; s.socket.data.user = { name: 'Alice', room: 'public' }; s.socket.rooms.add('public');
  await s.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.equal(old.disconnected, true);
  assert.equal(s.socketUsers.get('sid-1').socketId, 'new');
});

test('leave-room is bound to the active socket room and clears only ephemeral membership', async () => {
  const s = fixture({ socketUsers: [['sid-1', { name: 'Alice', room: 'public' }]], roomSockets: [['public', new Set(['sid-1'])]] });
  s.socket.data.sid = 'sid-1'; s.socket.data.user = { name: 'Alice', room: 'public' }; s.socket.rooms.add('public');
  await s.handlers.get('leave-room')({ room: 'voice' });
  assert.equal(s.socketUsers.get('sid-1').room, 'public');
  await s.handlers.get('leave-room')({ room: 'public' });
  assert.equal(s.socketUsers.get('sid-1').room, '');
  assert.equal(s.roomSockets.has('public'), false);
  assert.equal(s.messages.some(x => x.presenceAction === 'leave'), true);
});

test('stale sockets cannot leave a live session room', async () => {
  const s = fixture({ stale: true, socketUsers: [['sid-1', { name: 'Alice', room: 'public' }]], roomSockets: [['public', new Set(['sid-1'])]] });
  s.socket.data.sid = 'sid-1'; s.socket.data.user = { name: 'Alice', room: 'public' }; s.socket.rooms.add('public');
  await s.handlers.get('leave-room')({ room: 'public' });
  assert.equal(s.socketUsers.get('sid-1').room, 'public');
  assert.deepEqual(s.roomSockets.get('public'), new Set(['sid-1']));
});

test('room_access_restricted grants access to password-locked and full rooms but not bans or like gates', async () => {
  const locked = fixture({ permissions: ['room_access_restricted'] });
  await locked.handlers.get('join')({ sid: 'sid-1', room: 'locked', password: 'wrong' });
  assert.equal(locked.socketUsers.get('sid-1').room, 'locked');
  const full = fixture({ capacity: 1, permissions: ['room_access_restricted'], socketUsers: [['other', { name: 'Bob', room: 'public' }]] });
  await full.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.equal(full.socketUsers.get('sid-1').room, 'public');
  const banned = fixture({ permissions: ['room_access_restricted'], globallyBanned: true });
  await banned.handlers.get('join')({ sid: 'sid-1', room: 'locked' });
  assert.match(banned.events[0].payload.error, /محظور/);
  assert.equal(banned.socketUsers.has('sid-1'), false);
  const likes = fixture({ permissions: ['room_access_restricted'], likesRequired: 25, user: { name: 'Alice', role: 'member', likes: 0 } });
  await likes.handlers.get('join')({ sid: 'sid-1', room: 'public' });
  assert.match(likes.events[0].payload.error, /تحتاج إلى 25 إعجاب/);
});

test('cached fullAdmin flag alone cannot bypass room password without the live permission', async () => {
  const stale = fixture({ user: { name: 'FormerAdmin', role: 'admin', fullAdmin: true, likes: 0 } });
  await stale.handlers.get('join')({ sid: 'sid-1', room: 'locked', password: 'wrong' });
  assert.match(stale.events[0].payload.error, /الباسورد/);
  assert.equal(stale.socketUsers.has('sid-1'), false);
});
