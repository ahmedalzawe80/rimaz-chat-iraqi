'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerSessionDisconnectHandler } = require('../lib/chat/session-disconnect');

function fixture(options = {}) {
  const handlers = new Map(), events = [], messages = [], presence = [], calls = [], clearedTimers = [];
  const socketUsers = new Map(options.socketUsers || [
    ['sid-1', { name: 'Alice', room: 'public', socketId: options.activeSocketId || 'socket-1' }],
    ...(options.otherSession ? [['sid-2', { name: 'Alice', room: 'public', socketId: 'socket-2' }]] : []),
    ...(options.otherMember ? [['sid-other', { name: 'Bob', room: 'public', socketId: 'socket-other' }]] : [])
  ]);
  const activeVoicePairs = new Map([['pair-1', { a: 'sid-1', b: 'peer-1' }]]);
  const callSignalWindows = new Map([['sid-1', { count: 1 }]]);
  const voiceSignalWindows = new Map([['sid-1', { count: 1 }]]);
  const roomSockets = new Map([['public', new Set(['sid-1', ...(options.otherSession ? ['sid-2'] : []), ...(options.otherMember ? ['sid-other'] : [])])]]);
  const timer = { id: 'typing-timer' };
  const socket = {
    id: options.socketId || 'socket-1',
    data: { sid: 'sid-1', user: { name: 'Alice', room: 'public', role: 'member' }, privateTypingTimer: timer, privateTypingTo: 'Bob' },
    on: (event, handler) => handlers.set(event, handler)
  };
  registerSessionDisconnectHandler(socket, {
    socketUsers, activeVoicePairs, callSignalWindows, voiceSignalWindows, roomSockets,
    emitToUser: (...args) => events.push({ type: 'user', args }),
    clearActiveCallPairsForSession: (...args) => calls.push({ type: 'calls', args }),
    removeSessionFromRoomRuntime: (...args) => calls.push({ type: 'room-runtime', args }),
    keyName: value => String(value || '').trim().toLowerCase(),
    addMessage: async message => messages.push(message),
    emitPresenceToRoom: (room, message) => presence.push({ room, message }),
    createId: () => 'presence-id', now: () => 1234,
    displayName: name => name, profile: name => ({ name }),
    schedulePrivateConversationCleanup: name => calls.push({ type: 'private-cleanup', name }),
    scheduleSessionDisconnectCleanup: (sid, user) => calls.push({ type: 'session-cleanup', sid, user }),
    emitState: () => events.push({ type: 'state' }),
    clearTimeoutFn: value => clearedTimers.push(value)
  });
  return { handlers, events, messages, presence, calls, clearedTimers, socketUsers, activeVoicePairs, callSignalWindows, voiceSignalWindows, roomSockets, socket };
}

test('active disconnect clears session, voice and call state and announces one chat leave', async () => {
  const s = fixture({ otherMember: true });
  await s.handlers.get('disconnect')();
  assert.equal(s.socketUsers.has('sid-1'), false);
  assert.equal(s.activeVoicePairs.size, 0);
  assert.equal(s.callSignalWindows.has('sid-1'), false);
  assert.equal(s.voiceSignalWindows.has('sid-1'), false);
  assert.deepEqual(s.calls.find(x => x.type === 'room-runtime').args, ['sid-1', 'public']);
  assert.equal(s.messages.length, 1);
  assert.equal(s.messages[0].presenceAction, 'leave');
  assert.equal(s.messages[0].exitKind, 'chat');
  assert.deepEqual(s.presence, [{ room: 'public', message: s.messages[0] }]);
  assert.equal(s.roomSockets.get('public').has('sid-1'), false);
  assert.deepEqual(s.calls.filter(x => x.type === 'private-cleanup').map(x => x.name), ['Alice']);
  assert.equal(s.calls.filter(x => x.type === 'session-cleanup').length, 1);
  assert.equal(s.events.some(x => x.type === 'state'), true);
  assert.deepEqual(s.clearedTimers, [{ id: 'typing-timer' }]);
  assert.equal(s.events.some(x => x.type === 'user' && x.args[0] === 'Bob' && x.args[1] === 'private-typing' && x.args[2].typing === false), true);
  assert.equal(s.socket.data.privateTypingTimer, null);
  assert.equal(s.socket.data.privateTypingTo, '');
});

test('duplicate account tabs suppress the chat-leave notice and retain the other room member', async () => {
  const s = fixture({ otherSession: true, otherMember: true });
  await s.handlers.get('disconnect')();
  assert.equal(s.messages.length, 0);
  assert.equal(s.presence.length, 0);
  assert.deepEqual(s.roomSockets.get('public'), new Set(['sid-2', 'sid-other']));
  assert.equal(s.socketUsers.has('sid-2'), true);
});

test('a superseded socket only stops its typing indicator and cannot evict the replacement session', async () => {
  const s = fixture({ socketId: 'old-socket', activeSocketId: 'new-socket' });
  await s.handlers.get('disconnect')();
  assert.equal(s.socketUsers.get('sid-1').socketId, 'new-socket');
  assert.equal(s.activeVoicePairs.size, 1);
  assert.equal(s.callSignalWindows.has('sid-1'), true);
  assert.equal(s.voiceSignalWindows.has('sid-1'), true);
  assert.equal(s.calls.some(x => x.type === 'room-runtime'), false);
  assert.equal(s.events.some(x => x.type === 'state'), false);
  assert.equal(s.messages.length, 0);
  assert.deepEqual(s.clearedTimers, [{ id: 'typing-timer' }]);
});

test('ghost disconnects do not create public presence but still schedule cleanup', async () => {
  const s = fixture();
  s.socket.data.user.ghost = true;
  await s.handlers.get('disconnect')();
  assert.equal(s.messages.length, 0);
  assert.equal(s.presence.length, 0);
  assert.equal(s.calls.some(x => x.type === 'private-cleanup'), true);
  assert.equal(s.calls.some(x => x.type === 'session-cleanup'), true);
});

test('dependency validation rejects missing maps and callbacks', () => {
  assert.throws(() => registerSessionDisconnectHandler({ on() {} }, {}), /must be a function|must be a Map/);
  assert.throws(() => registerSessionDisconnectHandler(null, {}), /must be a function|must be a Map|socket.on/);
});
