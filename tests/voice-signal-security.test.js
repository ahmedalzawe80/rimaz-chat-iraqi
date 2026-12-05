'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createVoiceSignalSecurity } = require('../lib/chat/voice-signal-security');

test('private-call and room-voice signaling use independent per-session limits', () => {
  let now = 1000;
  const callSignalWindows = new Map();
  const voiceSignalWindows = new Map();
  const security = createVoiceSignalSecurity({ callSignalWindows, voiceSignalWindows, now: () => now });

  for (let index = 0; index < 35; index++) assert.equal(security.allowCallSignal('sid-a'), true);
  assert.equal(security.allowCallSignal('sid-a'), false);
  for (let index = 0; index < 500; index++) assert.equal(security.allowVoiceSignal('sid-a'), true);
  assert.equal(security.allowVoiceSignal('sid-a'), false);
  assert.equal(callSignalWindows.get('sid-a').count, 36);
  assert.equal(voiceSignalWindows.get('sid-a').count, 501);
});

test('signaling windows reset after ten seconds and remain isolated by session', () => {
  let now = 1000;
  const security = createVoiceSignalSecurity({ now: () => now });
  for (let index = 0; index < 35; index++) security.allowCallSignal('sid-a');
  assert.equal(security.allowCallSignal('sid-a'), false);
  assert.equal(security.allowCallSignal('sid-b'), true);
  now = 11001;
  assert.equal(security.allowCallSignal('sid-a'), true);
});

test('call-pair keys are stable regardless of peer ordering', () => {
  const security = createVoiceSignalSecurity();
  assert.equal(security.callPairKey('peer-a', 'peer-b'), 'peer-a::peer-b');
  assert.equal(security.callPairKey('peer-b', 'peer-a'), 'peer-a::peer-b');
  assert.equal(security.callPairKey(null, 'peer-a'), '::peer-a');
});

test('session descriptions enforce type, non-empty SDP, and size bounds', () => {
  const security = createVoiceSignalSecurity();
  assert.equal(security.validSessionDescription({ type: 'offer', sdp: 'v=0' }, 'offer'), true);
  assert.equal(security.validSessionDescription({ type: 'answer', sdp: 'v=0' }, 'offer'), false);
  assert.equal(security.validSessionDescription({ type: 'offer', sdp: '' }, 'offer'), false);
  assert.equal(security.validSessionDescription({ type: 'offer', sdp: 'x'.repeat(100001) }, 'offer'), false);
  assert.equal(security.validSessionDescription(null, 'offer'), false);
});

test('ICE candidates enforce candidate, mid, and username-fragment bounds', () => {
  const security = createVoiceSignalSecurity();
  assert.equal(security.validIceCandidate({ candidate: 'candidate:1' }), true);
  assert.equal(security.validIceCandidate({ candidate: '' }), false);
  assert.equal(security.validIceCandidate({ candidate: 'x'.repeat(4097) }), false);
  assert.equal(security.validIceCandidate({ candidate: 'candidate:1', sdpMid: 'x'.repeat(129) }), false);
  assert.equal(security.validIceCandidate({ candidate: 'candidate:1', usernameFragment: 'x'.repeat(257) }), false);
  assert.equal(security.validIceCandidate({ candidate: { value: 'candidate:1' } }), false);
  assert.equal(security.validIceCandidate({ candidate: 'candidate:1', sdpMid: 1 }), false);
  assert.equal(security.validIceCandidate({ candidate: 'candidate:1', usernameFragment: {} }), false);
  assert.equal(security.validIceCandidate({ candidate: 'candidate:1', sdpMLineIndex: -1 }), false);
  assert.equal(security.validIceCandidate({ candidate: 'candidate:1', sdpMLineIndex: 1.5 }), false);
  assert.equal(security.validIceCandidate({ candidate: 'candidate:1', sdpMid: null, sdpMLineIndex: 0, usernameFragment: 'abc' }), true);
  assert.equal(security.validIceCandidate(null), false);
});

test('invalid dependencies fail at construction', () => {
  assert.throws(() => createVoiceSignalSecurity({ callSignalWindows: {} }), /Maps/);
  assert.throws(() => createVoiceSignalSecurity({ now: 1 }), /now/);
});
