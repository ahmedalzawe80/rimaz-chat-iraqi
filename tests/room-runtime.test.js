'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoomRuntime } = require('../lib/chat/room-runtime');

function fixture() {
  const roomSockets = new Map([
    ['voice-room', new Set(['leaving', 'peer'])],
    ['empty-room', new Set(['leaving'])]
  ]);
  const socketUsers = new Map([
    ['leaving', { room: 'voice-room' }],
    ['peer', { room: 'voice-room' }]
  ]);
  const voiceSpeakers = new Map([
    ['voice-room', new Map([
      ['leaving', { sid: 'leaving', seatIndex: 2 }],
      ['peer', { sid: 'peer', seatIndex: 1 }]
    ])],
    ['empty-room', new Map([['leaving', { sid: 'leaving' }]])]
  ]);
  const activeVoicePairs = new Map([
    ['voice-pair', { room: 'voice-room', a: 'leaving', b: 'peer' }],
    ['empty-pair', { room: 'empty-room', a: 'leaving', b: 'other' }],
    ['other-room-pair', { room: 'other-room', a: 'leaving', b: 'peer' }]
  ]);
  const sockets = new Map();
  const peerEvents = [], roomEvents = [], left = [];
  for (const sid of ['leaving', 'peer']) {
    sockets.set(sid, {
      data: { user: { room: 'voice-room' } },
      leave: room => left.push([sid, room]),
      emit: (event, payload) => peerEvents.push({ sid, event, payload })
    });
  }
  const service = createRoomRuntime({
    roomSockets, socketUsers, voiceSpeakers, activeVoicePairs,
    getRooms: () => [{ id: 'voice-room', kind: 'voice', mics: 4 }],
    emitRoom: (room, event, payload) => roomEvents.push({ room, event, payload }),
    socketBySession: sid => sockets.get(sid) || null
  });
  return { roomSockets, socketUsers, voiceSpeakers, activeVoicePairs, sockets, peerEvents, roomEvents, left, service };
}

test('leaving a voice room removes speaker and negotiations, notifies peers and emits state', () => {
  const state = fixture();
  assert.equal(state.service.removeSessionFromRoom('leaving', 'voice-room'), true);
  assert.deepEqual([...state.roomSockets.get('voice-room')], ['peer']);
  assert.deepEqual([...state.voiceSpeakers.get('voice-room').keys()], ['peer']);
  assert.equal(state.activeVoicePairs.has('voice-pair'), false);
  assert.equal(state.activeVoicePairs.has('other-room-pair'), true);
  assert.deepEqual(state.peerEvents, [{
    sid: 'peer', event: 'voice-peer-left', payload: { room: 'voice-room', sid: 'leaving' }
  }]);
  assert.equal(state.roomEvents.length, 1);
  assert.deepEqual(state.roomEvents[0].payload.speakers.map(item => item.sid), ['peer']);
  assert.equal(state.roomEvents[0].payload.count, 1);
  assert.equal(state.roomEvents[0].payload.limit, 4);
});

test('last member leaving removes empty room and speaker buckets', () => {
  const state = fixture();
  state.service.removeSessionFromRoom('leaving', 'empty-room');
  assert.equal(state.roomSockets.has('empty-room'), false);
  assert.equal(state.voiceSpeakers.has('empty-room'), false);
  assert.equal(state.activeVoicePairs.has('empty-pair'), false);
});

test('deleting a room evicts every member and clears room-scoped runtime state', () => {
  const state = fixture();
  assert.equal(state.service.clearDeletedRoom('voice-room'), 2);
  assert.deepEqual(state.left, [['leaving', 'voice-room'], ['peer', 'voice-room']]);
  assert.ok([...state.sockets.values()].every(socket => socket.data.user.room === ''));
  assert.ok([...state.socketUsers.values()].every(user => user.room === ''));
  assert.equal(state.roomSockets.has('voice-room'), false);
  assert.equal(state.voiceSpeakers.has('voice-room'), false);
  assert.equal(state.activeVoicePairs.has('voice-pair'), false);
  assert.ok(state.peerEvents.some(event => event.event === 'kicked' && event.payload.deleted === true));
});

test('microphone-enabled ordinary rooms broadcast voice state', () => {
  const roomEvents = [];
  const service = createRoomRuntime({
    roomSockets: new Map(), socketUsers: new Map(), voiceSpeakers: new Map(), activeVoicePairs: new Map(),
    getRooms: () => [{ id: 'ordinary-mic', kind: 'public', micEnabled: true, mics: 3 }],
    emitRoom: (room, event, payload) => roomEvents.push({ room, event, payload }),
    socketBySession: () => null
  });
  assert.equal(service.emitVoiceState('ordinary-mic'), true);
  assert.equal(roomEvents[0].payload.limit, 3);
});

test('non-voice rooms do not broadcast voice state and unknown sessions are safe', () => {
  const state = fixture();
  state.service.removeSessionFromRoom('missing', 'ordinary-room');
  assert.equal(state.service.emitVoiceState('ordinary-room'), false);
  assert.equal(state.roomEvents.length, 0);
});

test('constructor rejects incomplete runtime dependencies', () => {
  assert.throws(() => createRoomRuntime(), /roomSockets/);
  assert.throws(() => createRoomRuntime({
    roomSockets: new Map(), socketUsers: new Map(), voiceSpeakers: new Map(), activeVoicePairs: new Map()
  }), /getRooms/);
});
