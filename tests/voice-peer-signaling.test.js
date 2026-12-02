'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerVoicePeerSignaling } = require('../lib/chat/voice-peer-signaling');

function fixture() {
  let clock = 1000, pruned = 0, authorized = true, enabled = true;
  const handlers = new Map(), events = [], room = 'voice-room';
  const socket = {
    data: { sid: 'speaker', user: { name: 'Speaker', room } },
    rooms: new Set([room]),
    on: (event, handler) => handlers.set(event, handler),
    emit: (event, payload) => events.push({ target: 'speaker', event, payload })
  };
  const targetSocket = { emit: (event, payload) => events.push({ target: 'listener', event, payload }) };
  const voiceSpeakers = new Map([[room, new Map([['speaker', { sid: 'speaker' }]])]]);
  const roomSockets = new Map([[room, new Set(['speaker', 'listener'])]]);
  const socketUsers = new Map([['speaker', { name: 'Speaker', room }], ['listener', { name: 'Listener', room }]]);
  const activeVoicePairs = new Map();
  registerVoicePeerSignaling(socket, {
    isCurrentSessionSocket: candidate => candidate === socket,
    siteModuleEnabled: name => name === 'voiceRooms' && enabled,
    allowVoiceSignal: () => authorized,
    validSessionDescription: (value, type) => !!value && value.type === type,
    validIceCandidate: value => !!value && value.candidate,
    voiceSpeakers, roomSockets, socketUsers,
    pruneActiveVoicePairs: () => { pruned++; },
    voiceRoomPairKey: (r, a, b) => `${r}::${[a,b].sort().join(':')}`,
    activeVoicePairs, maxActivePairs: 2, pairTtlMs: 100,
    socketBySession: sid => sid === 'listener' ? targetSocket : sid === 'speaker' ? socket : null,
    now: () => clock
  });
  return {
    socket, handlers, events, voiceSpeakers, roomSockets, socketUsers, activeVoicePairs,
    get pruned() { return pruned; },
    setClock: value => { clock = value; },
    setAuthorized: value => { authorized = value; },
    setEnabled: value => { enabled = value; },
    setSpeaker: value => value ? voiceSpeakers.get(room).set('speaker', { sid: 'speaker' }) : voiceSpeakers.get(room).delete('speaker'),
    room
  };
}

test('authorized active speaker offer creates a bounded room pair and relays to a same-room listener', () => {
  const state = fixture();
  state.handlers.get('voice-peer-offer')({ room: state.room, to: 'listener', offer: { type: 'offer' } });
  assert.equal(state.pruned, 1);
  assert.equal(state.activeVoicePairs.size, 1);
  const pair = [...state.activeVoicePairs.values()][0];
  assert.deepEqual({ room: pair.room, a: pair.a, b: pair.b, offerer: pair.offerer, created: pair.created }, {
    room: state.room, a: 'speaker', b: 'listener', offerer: 'speaker', created: 1000
  });
  assert.equal(state.events[0].event, 'voice-peer-offer');
  assert.equal(state.events[0].target, 'listener');
});

test('offer is rejected for listeners, cross-room peers, disabled module, and rate-limited sessions', () => {
  const state = fixture();
  state.setSpeaker(false);
  state.handlers.get('voice-peer-offer')({ room: state.room, to: 'listener', offer: { type: 'offer' } });
  assert.equal(state.activeVoicePairs.size, 0);
  state.setSpeaker(true);
  state.socketUsers.get('listener').room = 'other-room';
  state.handlers.get('voice-peer-offer')({ room: state.room, to: 'listener', offer: { type: 'offer' } });
  assert.equal(state.activeVoicePairs.size, 0);
  state.socketUsers.get('listener').room = state.room;
  state.setEnabled(false);
  state.handlers.get('voice-peer-offer')({ room: state.room, to: 'listener', offer: { type: 'offer' } });
  assert.equal(state.activeVoicePairs.size, 0);
  state.setEnabled(true);
  state.setAuthorized(false);
  state.handlers.get('voice-peer-offer')({ room: state.room, to: 'listener', offer: { type: 'offer' } });
  assert.equal(state.activeVoicePairs.size, 0);
});

test('answer and ICE are relayed only for the unexpired authorized pair', () => {
  const state = fixture();
  state.handlers.get('voice-peer-offer')({ room: state.room, to: 'listener', offer: { type: 'offer' } });
  // The answer originates from the listener socket, while the speaker remains
  // the authorized microphone owner for the negotiation.
  state.socket.data.sid = 'listener';
  state.socket.data.user = { name: 'Listener', room: state.room };
  state.handlers.get('voice-peer-answer')({ room: state.room, to: 'speaker', answer: { type: 'answer' } });
  state.socket.data.sid = 'speaker';
  state.socket.data.user = { name: 'Speaker', room: state.room };
  state.handlers.get('voice-peer-ice')({ room: state.room, to: 'listener', candidate: { candidate: 'candidate:1' } });
  assert.deepEqual(state.events.map(item => item.event), ['voice-peer-offer', 'voice-peer-answer', 'voice-peer-ice']);
  state.setClock(1200);
  state.handlers.get('voice-peer-ice')({ room: state.room, to: 'listener', candidate: { candidate: 'candidate:2' } });
  assert.equal(state.events.length, 3);
});

test('pair capacity blocks new negotiations', () => {
  const state = fixture();
  state.activeVoicePairs.set('other-1', { room: 'other', a: 'x', b: 'y' });
  state.activeVoicePairs.set('other-2', { room: 'other', a: 'x', b: 'z' });
  state.handlers.get('voice-peer-offer')({ room: state.room, to: 'listener', offer: { type: 'offer' } });
  assert.equal(state.activeVoicePairs.size, 2);
  assert.equal(state.events.length, 0);
});

test('constructor rejects missing dependencies and invalid limits', () => {
  assert.throws(() => registerVoicePeerSignaling(), /socket.on/);
  assert.throws(() => registerVoicePeerSignaling({ on() {} }), /isCurrentSessionSocket/);
  const minimal = {
    isCurrentSessionSocket() {}, siteModuleEnabled() {}, allowVoiceSignal() {},
    validSessionDescription() {}, validIceCandidate() {}, voiceSpeakers: new Map(),
    roomSockets: new Map(), socketUsers: new Map(), pruneActiveVoicePairs() {},
    voiceRoomPairKey() {}, activeVoicePairs: new Map(), socketBySession() {}
  };
  assert.throws(() => registerVoicePeerSignaling({ on() {} }, { ...minimal, maxActivePairs: 0 }), /maxActivePairs/);
});
