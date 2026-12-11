'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerRoomMicrophoneControls } = require('../lib/chat/room-microphone-controls');

function fixture({ current = true, enabled = true, allowed = true, mics = 3, micEnabled = false, roomMicLikesRequired = 25, initialSpeakers = [], members = ['sid-1', 'sid-2'] } = {}) {
  let requiredLikes = roomMicLikesRequired;
  const handlers = new Map(), events = [], states = [];
  const socketUsers = new Map([['sid-1', { name: 'Alice' }], ['sid-2', { name: 'Bob' }]]);
  const voiceSpeakers = new Map(initialSpeakers.length ? [['voice', new Map(initialSpeakers)]] : []);
  const roomSockets = new Map([['voice', new Set(members)]]);
  const socket = {
    data: { sid: 'sid-1', user: { name: 'Alice', room: 'voice' }, rooms: undefined },
    rooms: new Set(['voice']),
    on: (event, handler) => handlers.set(event, handler),
    emit: (event, payload) => events.push({ event, payload })
  };
  let roomKind = 'voice', roomMicEnabled = micEnabled;
  registerRoomMicrophoneControls(socket, {
    isCurrentSessionSocket: () => current,
    siteModuleEnabled: name => name === 'voiceRooms' && enabled,
    canRaiseRoomMic: () => allowed,
    getRoom: room => room === 'voice' && roomKind ? { id: room, kind: roomKind, micEnabled: roomMicEnabled, mics } : null,
    roomMicLikesRequired: () => requiredLikes,
    socketUsers,
    voiceSpeakers,
    roomSockets,
    displayName: name => `@${name}`,
    profile: () => ({ avatar: '/avatar.png' }),
    emitVoiceState: room => states.push(room),
    now: () => 1234
  });
  return { socket, handlers, events, states, socketUsers, voiceSpeakers, roomSockets, setRoomKind: value => { roomKind = value; }, setMicEnabled: value => { roomMicEnabled = value; }, setRequiredLikes: value => { requiredLikes = value; } };
}

test('valid mic request records the chosen seat and returns the current peer roster', () => {
  const state = fixture();
  state.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 1 });
  assert.deepEqual(state.voiceSpeakers.get('voice').get('sid-1'), {
    sid: 'sid-1', name: 'Alice', displayName: '@Alice', avatar: '/avatar.png', seatIndex: 1, at: 1234
  });
  assert.deepEqual(state.events[0], { event: 'voice-mic-granted', payload: { room: 'voice', peers: [{ sid: 'sid-2', name: 'Bob' }] } });
  assert.deepEqual(state.states, ['voice']);
});

test('stale sessions, disabled module, wrong room and non-voice rooms are rejected', () => {
  const stale = fixture({ current: false });
  stale.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 0 });
  assert.equal(stale.events.length, 0);

  const disabled = fixture({ enabled: false });
  disabled.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 0 });
  assert.equal(disabled.events[0].event, 'error-msg');

  const wrongRoom = fixture();
  wrongRoom.socket.data.user.room = 'public';
  wrongRoom.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 0 });
  assert.equal(wrongRoom.events.length, 0);

  const nonVoice = fixture();
  nonVoice.setRoomKind('public');
  nonVoice.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 0 });
  assert.match(nonVoice.events[0].payload.error, /غير مفعّل/);

  const enabledOnTextRoom = fixture({ micEnabled: true });
  enabledOnTextRoom.setRoomKind('public');
  enabledOnTextRoom.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 0 });
  assert.equal(enabledOnTextRoom.events[0].event, 'voice-mic-granted');
});

test('eligibility, seat bounds, occupied seats and room capacity produce explicit denials', () => {
  const denied = fixture({ allowed: false });
  denied.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 0 });
  assert.equal(denied.events[0].event, 'voice-mic-denied');
  assert.match(denied.events[0].payload.error, /25 إعجاب/);

  const invalid = fixture();
  invalid.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 3 });
  assert.match(invalid.events[0].payload.error, /مقعد المايك غير صالح/);

  const occupied = fixture({ initialSpeakers: [['sid-2', { sid: 'sid-2', seatIndex: 0 }]] });
  occupied.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 0 });
  assert.match(occupied.events[0].payload.error, /المقعد مشغول/);

  const full = fixture({ mics: 1, initialSpeakers: [['sid-2', { sid: 'sid-2', seatIndex: 7 }]] });
  full.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 0 });
  assert.match(full.events[0].payload.error, /اكتمل عدد المايكات/);
});

test('repeating the same seat is idempotent and moving seats requires lowering first', () => {
  const same = fixture({ initialSpeakers: [['sid-1', { sid: 'sid-1', seatIndex: 1 }]] });
  same.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 1 });
  assert.equal(same.events[0].event, 'voice-mic-granted');
  assert.equal(same.states.length, 0);

  const move = fixture({ initialSpeakers: [['sid-1', { sid: 'sid-1', seatIndex: 0 }]] });
  move.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 2 });
  assert.match(move.events[0].payload.error, /اخفض المايك أولاً/);
  assert.equal(move.states.length, 0);
});

test('lowering mic removes only the current speaker and emits room state', () => {
  const state = fixture({ initialSpeakers: [['sid-1', { sid: 'sid-1', seatIndex: 1 }], ['sid-2', { sid: 'sid-2', seatIndex: 2 }]] });
  state.handlers.get('request-mic')({ room: 'voice', raised: false });
  assert.equal(state.voiceSpeakers.get('voice').has('sid-1'), false);
  assert.equal(state.voiceSpeakers.get('voice').has('sid-2'), true);
  assert.deepEqual(state.events[0], { event: 'voice-mic-lowered', payload: { room: 'voice' } });
  assert.deepEqual(state.states, ['voice']);

  const empty = fixture();
  empty.handlers.get('request-mic')({ room: 'voice', raised: false });
  assert.equal(empty.events[0].event, 'voice-mic-lowered');
  assert.equal(empty.states.length, 0);
});

test('constructor rejects missing adapters and invalid room maps', () => {
  assert.throws(() => registerRoomMicrophoneControls(), /socket.on/);
  assert.throws(() => registerRoomMicrophoneControls({ on() {} }), /isCurrentSessionSocket/);
  assert.throws(() => registerRoomMicrophoneControls({ on() {} }, {
    isCurrentSessionSocket() {}, siteModuleEnabled() {}, canRaiseRoomMic() {}, getRoom() {}, displayName() {}, profile() {}, emitVoiceState() {},
    socketUsers: [], voiceSpeakers: new Map(), roomSockets: new Map(), roomMicLikesRequired: 1
  }), /socketUsers must be a Map/);
});

test('microphone denial reports the latest configured threshold', () => {
  const state = fixture({ allowed: false, roomMicLikesRequired: 25 });
  state.setRequiredLikes(75);
  state.handlers.get('request-mic')({ room: 'voice', raised: true, seatIndex: 0 });
  assert.match(state.events[0].payload.error, /75 إعجاب/);
});
