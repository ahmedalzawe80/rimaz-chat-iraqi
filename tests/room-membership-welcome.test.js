'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerRoomMembershipHandlers } = require('../lib/chat/room-membership');

function fixture({ welcomeMessage = 'أهلاً {name}', alreadyJoined = false, likesRequired = 0, likes = 10 } = {}) {
  const handlers = new Map(), events = [], roomEvents = [], presence = [];
  const user = { name: 'Ali', role: 'member', hidden: false, created: 1 };
  const room = { id: 'custom', name: 'غرفة الاختبار', kind: 'public', capacity: 50, welcomeMessage, likesRequired };
  const socketUsers = new Map(alreadyJoined ? [['sid-1', { ...user, room: 'custom' }]] : []);
  const roomSockets = new Map(alreadyJoined ? [['custom', new Set(['sid-1'])]] : []);
  const socket = {
    id: 'socket-1',
    data: { sid: '', user: null },
    rooms: new Set(),
    on(event, handler) { handlers.set(event, handler); },
    emit(event, payload) { events.push({ event, payload }); },
    join(value) { this.rooms.add(value); },
    leave(value) { this.rooms.delete(value); },
    disconnect() {}
  };
  registerRoomMembershipHandlers(socket, {
    isCurrentSessionSocket: () => true,
    sessionUser: () => user,
    getRoom: id => id === 'custom' ? room : null,
    siteModuleEnabled: () => true,
    comparePassword: () => true,
    globalBanned: () => false,
    socketClientIp: () => '127.0.0.1',
    roomBanned: () => false,
    socketUsers,
    keyName: value => String(value || '').toLowerCase(),
    socketBySession: () => null,
    removeSessionFromRoomRuntime: () => {},
    displayName: name => '@' + name,
    profile: () => ({}),
    createId: () => 'generated-id',
    now: () => 1234,
    addMessage: async () => {},
    emitPresenceToRoom: (...args) => presence.push(args),
    emitVoiceState: () => {},
    cancelSessionDisconnectCleanup: () => {},
    cancelPrivateConversationCleanup: () => {},
    clearActiveCallPairsForSession: () => {},
    roomSockets,
    welcomeSentSessions: new Set(),
    getWelcomeMessages: () => [],
    getUserLikes: () => likes,
    getBotWelcomeSettings: () => ({ enabled: false }),
    emitState: () => {},
    roomHistoryWithAnnouncements: () => [],
    getVoiceSpeakers: () => new Map(),
    emitToRoom: (...args) => roomEvents.push(args)
  });
  return { handlers, events, roomEvents, socket };
}

test('room welcome is delivered only to the joining member and replaces the name placeholder', async () => {
  const state = fixture();
  await state.handlers.get('join')({ sid: 'sid-1', room: 'custom' });
  const welcome = state.events.find(item => item.event === 'message' && item.payload.type === 'welcome');
  assert.ok(welcome);
  assert.equal(welcome.payload.text, 'أهلاً @Ali');
  assert.equal(welcome.payload.room, 'custom');
  assert.equal(state.roomEvents.length, 0);
});

test('room welcome is not repeated when the same member is already in the room', async () => {
  const state = fixture({ alreadyJoined: true });
  await state.handlers.get('join')({ sid: 'sid-1', room: 'custom' });
  const roomWelcomes = state.events.filter(item => item.event === 'message' && item.payload.id === 'room-welcome-generated-id');
  assert.equal(roomWelcomes.length, 0);
});

test('empty room welcome produces no extra message', async () => {
  const state = fixture({ welcomeMessage: '   ' });
  await state.handlers.get('join')({ sid: 'sid-1', room: 'custom' });
  const roomWelcomes = state.events.filter(item => item.event === 'message' && item.payload.id.startsWith('room-welcome-'));
  assert.equal(roomWelcomes.length, 0);
});

test('room entry likes requirement blocks users below the configured threshold before joining', async () => {
  const state = fixture({ likesRequired: 25, likes: 10 });
  await state.handlers.get('join')({ sid: 'sid-1', room: 'custom' });
  assert.equal(state.events.some(item => item.event === 'join-error' && item.payload.error.includes('25')), true);
  assert.equal(state.events.some(item => item.event === 'room-joined'), false);
  assert.equal(state.socket.rooms.has('custom'), false);
});

test('room entry likes requirement allows users at or above the configured threshold', async () => {
  const state = fixture({ likesRequired: 25, likes: 25 });
  await state.handlers.get('join')({ sid: 'sid-1', room: 'custom' });
  assert.equal(state.events.some(item => item.event === 'room-joined'), true);
  assert.equal(state.socket.rooms.has('custom'), true);
});
