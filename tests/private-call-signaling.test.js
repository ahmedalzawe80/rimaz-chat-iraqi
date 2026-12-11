'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerPrivateCallSignaling } = require('../lib/chat/private-call-signaling');

function fixture({ sid = 'caller', name = 'Caller', privateMediaLikesRequired = 500 } = {}) {
  let requiredLikes = privateMediaLikesRequired;
  let clock = 1000, authorized = true, enabled = true, mediaAllowed = true, current = true;
  const handlers = new Map(), events = [], timers = [], clearedTimers = [];
  const socket = {
    data: { sid, user: { name, room: 'public' } },
    emit: (event, payload) => events.push({ target: sid, event, payload }),
    on: (event, handler) => handlers.set(event, handler)
  };
  const peers = new Map([
    ['caller', { name: 'Caller', room: 'public', likes: 900 }],
    ['callee', { name: 'Callee', room: 'public', likes: 900 }]
  ]);
  const sockets = new Map([
    ['caller', socket],
    ['callee', { emit: (event, payload) => events.push({ target: 'callee', event, payload }) }]
  ]);
  const activeCallPairs = new Map(), voiceSpeakers = new Map();
  const pairKey = (a, b) => [a, b].sort().join('::');
  const clearPair = key => {
    const state = activeCallPairs.get(key);
    if (!state) return false;
    if (state.timeout) clearedTimers.push(state.timeout);
    state.timeout = null;
    return activeCallPairs.delete(key);
  };
  const timeout = (fn, delay) => {
    const timer = { fn, delay, unref() {} };
    timers.push(timer);
    return timer;
  };
  registerPrivateCallSignaling(socket, {
    isCurrentSessionSocket: () => current,
    siteModuleEnabled: key => key === 'videoCalls' && enabled,
    canMedia: () => mediaAllowed,
    allowCallSignal: () => authorized,
    validSessionDescription: (value, kind) => !!value && value.type === kind,
    validIceCandidate: value => !!value?.candidate,
    keyName: value => String(value || '').trim().toLowerCase(),
    socketUsers: peers,
    activeCallPairs,
    callPairKey: pairKey,
    clearActiveCallPair: clearPair,
    socketBySession: id => sockets.get(id),
    voiceSpeakers,
    displayName: value => value,
    profile: () => ({}),
    roleOf: () => 'member',
    vipActive: () => false,
    userLikes: () => 900,
    privateMediaLikesRequired: () => requiredLikes,
    now: () => clock,
    scheduleTimeout: timeout,
    cancelTimeout: timer => clearedTimers.push(timer)
  });
  return {
    socket, handlers, events, peers, sockets, activeCallPairs, voiceSpeakers, timers, clearedTimers,
    setClock: value => { clock = value; },
    setAuthorized: value => { authorized = value; },
    setEnabled: value => { enabled = value; },
    setMediaAllowed: value => { mediaAllowed = value; },
    setCurrent: value => { current = value; },
    setRequiredLikes: value => { requiredLikes = value; },
    setSocket: (id, user) => { socket.data.sid = id; socket.data.user = user; },
    pairKey
  };
}

test('valid caller offer creates a bounded-lifetime pair and sends the caller identity to the recipient', () => {
  const state = fixture();
  state.handlers.get('call-offer')({ to: 'Callee', video: true, offer: { type: 'offer', sdp: 'offer-sdp' } });
  const pair = state.activeCallPairs.get(state.pairKey('caller', 'callee'));
  assert.equal(pair.answered, false);
  assert.equal(pair.video, true);
  assert.equal(pair.created, 1000);
  assert.equal(pair.timeout.delay, 60000);
  assert.deepEqual(state.events[0], {
    target: 'callee',
    event: 'call-offer',
    payload: {
      from: 'Caller', fromDisplayName: 'Caller',
      fromProfile: { avatar: '', displayName: '', rank: '', rankUntil: 0, gifts: [], vipUntil: 0 },
      fromRole: 'member', fromVip: false, fromLikes: 900,
      offer: { type: 'offer', sdp: 'offer-sdp' }, video: true
    }
  });
});

test('offers enforce current session, video-call module, caller media threshold, rate limit, and SDP validation', () => {
  const state = fixture();
  state.setCurrent(false);
  state.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  state.setCurrent(true); state.setEnabled(false);
  state.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  state.setEnabled(true); state.setMediaAllowed(false);
  state.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  state.setMediaAllowed(true); state.setAuthorized(false);
  state.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  state.setAuthorized(true);
  state.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'answer' } });
  assert.equal(state.activeCallPairs.size, 0);
  assert.equal(state.events.length, 4);
  assert.equal(state.events[0].payload.error, 'المكالمات متوقفة من إدارة الموقع');
  assert.match(state.events[1].payload.error, /500 إعجاب/);
});

test('busy peers are rejected and stale unanswered pairs expire unless the callee is on a room mic', () => {
  const state = fixture();
  state.activeCallPairs.set('old-pair', { caller: 'caller', callee: 'other', created: 0, answered: false, timeout: null });
  state.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  assert.equal(state.events[0].event, 'call-failed');
  assert.equal(state.events[0].payload.error, 'أحد الطرفين مشغول باتصال آخر');

  state.activeCallPairs.clear();
  state.activeCallPairs.set('old-pair', { caller: 'other', callee: 'callee', created: 0, answered: false, timeout: null });
  state.peers.set('other', { name: 'Other', room: 'public' });
  state.voiceSpeakers.set('public', new Set(['callee']));
  state.handlers.get('call-offer')({ to: 'Caller', offer: { type: 'offer' } });
  assert.equal(state.activeCallPairs.has('old-pair'), true);
  assert.equal(state.events.at(-1).event, 'call-failed');
});

test('answer requires the original callee, live caller socket, fresh offer, and sender media permission', () => {
  const state = fixture();
  state.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  state.setSocket('callee', { name: 'Callee', room: 'public' });
  state.handlers.get('call-answer')({ to: 'Caller', answer: { type: 'answer', sdp: 'answer-sdp' } });
  const pair = state.activeCallPairs.get(state.pairKey('caller', 'callee'));
  assert.equal(pair.answered, true);
  assert.equal(pair.timeout, null);
  assert.equal(state.clearedTimers.length, 1);
  assert.equal(state.events.at(-2).event, 'call-answer-accepted');
  assert.equal(state.events.at(-1).event, 'call-answer');

  const denied = fixture();
  denied.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  denied.setSocket('callee', { name: 'Callee', room: 'public' });
  denied.setMediaAllowed(false);
  denied.handlers.get('call-answer')({ to: 'Caller', answer: { type: 'answer' } });
  assert.equal(denied.activeCallPairs.size, 0);
  assert.equal(denied.events.at(-2).payload.reason, 'sender-likes');
});

test('room-mic use blocks call answers; expired offers and missing caller sockets cannot be answered', () => {
  const state = fixture();
  state.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  state.setSocket('callee', { name: 'Callee', room: 'public' });
  state.voiceSpeakers.set('public', new Set(['callee']));
  state.handlers.get('call-answer')({ to: 'Caller', answer: { type: 'answer' } });
  assert.equal(state.events.at(-1).payload.reason, 'room-mic');
  state.voiceSpeakers.clear();
  state.setClock(121001);
  state.handlers.get('call-answer')({ to: 'Caller', answer: { type: 'answer' } });
  assert.equal(state.activeCallPairs.size, 0);
  assert.equal(state.events.at(-1).event, 'call-timeout');

  const missing = fixture();
  missing.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  missing.setSocket('callee', { name: 'Callee', room: 'public' });
  missing.sockets.delete('caller');
  missing.handlers.get('call-answer')({ to: 'Caller', answer: { type: 'answer' } });
  assert.equal(missing.activeCallPairs.size, 0);
});

test('timeout waits for a room-mic callee, then expires the call at the hard lifetime', () => {
  const state = fixture();
  state.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  const originalTimer = state.timers[0];
  state.voiceSpeakers.set('public', new Set(['callee']));
  originalTimer.fn();
  const retryTimer = state.timers[1];
  assert.equal(retryTimer.delay, 60000);
  state.setClock(121001);
  retryTimer.fn();
  assert.equal(state.activeCallPairs.size, 0);
  assert.deepEqual(state.events.slice(-2).map(item => item.event), ['call-timeout', 'call-timeout']);
});

test('reject, end, and ICE relay require the correct peer pair and authorization', () => {
  const state = fixture();
  state.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  state.setSocket('callee', { name: 'Callee', room: 'public' });
  state.handlers.get('call-reject')({ to: 'Caller', reason: 'declined' });
  assert.equal(state.activeCallPairs.size, 0);
  assert.equal(state.events.at(-1).event, 'call-rejected');
  assert.equal(state.events.at(-1).payload.reason, 'declined');

  const ended = fixture();
  ended.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  ended.handlers.get('call-end')({ to: 'Callee' });
  assert.equal(ended.activeCallPairs.size, 0);
  assert.equal(ended.events.at(-1).event, 'call-ended');

  const ice = fixture();
  ice.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer' } });
  ice.setSocket('callee', { name: 'Callee', room: 'public' });
  ice.handlers.get('call-answer')({ to: 'Caller', answer: { type: 'answer' } });
  ice.handlers.get('ice')({ to: 'Caller', candidate: { candidate: 'candidate:1' } });
  assert.equal(ice.events.at(-1).event, 'ice');
  ice.setAuthorized(false);
  ice.handlers.get('ice')({ to: 'Callee', candidate: { candidate: 'candidate:2' } });
  assert.equal(ice.events.at(-1).payload.candidate.candidate, 'candidate:1');
});

test('constructor rejects missing dependencies and invalid limits', () => {
  assert.throws(() => registerPrivateCallSignaling(), /socket.on/);
  assert.throws(() => registerPrivateCallSignaling({ on() {} }), /isCurrentSessionSocket/);
  const minimal = {
    isCurrentSessionSocket() {}, siteModuleEnabled() {}, canMedia() {}, allowCallSignal() {},
    validSessionDescription() {}, validIceCandidate() {}, keyName() {}, socketUsers: new Map(),
    activeCallPairs: new Map(), callPairKey() {}, clearActiveCallPair() {}, socketBySession() {},
    voiceSpeakers: new Map(), displayName() {}, profile() {}, roleOf() {}, vipActive() {}, userLikes() {}
  };
  assert.throws(() => registerPrivateCallSignaling({ on() {} }, { ...minimal, privateMediaLikesRequired: -1 }), /privateMediaLikesRequired/);
});

test('private call errors use the latest configured media threshold', () => {
  const state = fixture({ privateMediaLikesRequired: 500 });
  state.setMediaAllowed(false);
  state.setRequiredLikes(725);
  state.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer', sdp: 'offer-sdp' } });
  assert.match(state.events[0].payload.error, /725 إعجاب/);
});


test('private call answers and ends resolve the exact paired session when account names have duplicate sessions', () => {
  const answer = fixture();
  answer.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer', sdp: 'offer-sdp' } });
  // A second session with the caller's same account name is encountered first.
  answer.peers.delete('caller');
  answer.peers.set('caller-duplicate', { name: 'Caller', room: 'public' });
  answer.peers.set('caller', { name: 'Caller', room: 'public' });
  answer.sockets.set('caller-duplicate', { emit: (event, payload) => answer.events.push({ target: 'caller-duplicate', event, payload }) });
  answer.setSocket('callee', { name: 'Callee', room: 'public' });
  answer.handlers.get('call-answer')({ to: 'Caller', answer: { type: 'answer', sdp: 'answer-sdp' } });
  assert.equal(answer.activeCallPairs.get(answer.pairKey('caller', 'callee')).answered, true);
  assert.ok(answer.events.some(item => item.target === 'caller' && item.event === 'call-answer'));
  assert.equal(answer.events.some(item => item.target === 'caller-duplicate' && item.event === 'call-answer'), false);

  const ended = fixture();
  ended.handlers.get('call-offer')({ to: 'Callee', offer: { type: 'offer', sdp: 'offer-sdp' } });
  ended.peers.delete('callee');
  ended.peers.set('callee-duplicate', { name: 'Callee', room: 'public' });
  ended.peers.set('callee', { name: 'Callee', room: 'public' });
  ended.sockets.set('callee-duplicate', { emit: (event, payload) => ended.events.push({ target: 'callee-duplicate', event, payload }) });
  ended.handlers.get('call-end')({ to: 'Callee' });
  assert.equal(ended.activeCallPairs.size, 0);
  assert.ok(ended.events.some(item => item.target === 'callee' && item.event === 'call-ended'));
  assert.equal(ended.events.some(item => item.target === 'callee-duplicate' && item.event === 'call-ended'), false);
});
