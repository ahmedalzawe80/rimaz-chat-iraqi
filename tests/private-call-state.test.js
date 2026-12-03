'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPrivateCallState } = require('../lib/chat/private-call-state');

function fixture() {
  const activeCallPairs = new Map(), clearedTimers = [], events = [];
  const sockets = new Map([
    ['caller', { emit: (...args) => events.push(['caller', ...args]) }],
    ['callee', { emit: (...args) => events.push(['callee', ...args]) }],
    ['other', { emit: (...args) => events.push(['other', ...args]) }]
  ]);
  const state = createPrivateCallState({
    activeCallPairs,
    socketBySession: sid => sockets.get(sid) || null,
    clearTimeoutFn: timer => clearedTimers.push(timer)
  });
  return { activeCallPairs, clearedTimers, events, state };
}

test('clearing a pair cancels its timeout and is idempotent', () => {
  const f = fixture(), timeout = {};
  f.activeCallPairs.set('pair', { caller: 'caller', callee: 'callee', timeout });
  assert.equal(f.state.clearPair('pair'), true);
  assert.equal(f.state.clearPair('pair'), false);
  assert.deepEqual(f.clearedTimers, [timeout]);
  assert.equal(f.activeCallPairs.size, 0);
});

test('session cleanup clears every call involving the session and notifies only peers', () => {
  const f = fixture(), timeoutA = {}, timeoutB = {};
  f.activeCallPairs.set('a', { caller: 'caller', callee: 'callee', timeout: timeoutA });
  f.activeCallPairs.set('b', { caller: 'other', callee: 'caller', timeout: timeoutB });
  f.activeCallPairs.set('c', { caller: 'other', callee: 'callee', timeout: null });
  assert.equal(f.state.clearForSession('caller', 'Alice'), 2);
  assert.equal(f.activeCallPairs.has('c'), true);
  assert.deepEqual(f.clearedTimers, [timeoutA, timeoutB]);
  assert.deepEqual(f.events, [
    ['callee', 'call-ended', { from: 'Alice' }],
    ['other', 'call-ended', { from: 'Alice' }]
  ]);
});

test('session replacement clears an answered call even when the old socket disconnect is superseded', () => {
  const f = fixture(), timeout = {};
  f.activeCallPairs.set('pair', { caller: 'caller', callee: 'callee', answered: true, timeout: null });
  assert.equal(f.state.clearForSession('caller', 'Alice'), 1);
  assert.equal(f.activeCallPairs.size, 0);
  assert.deepEqual(f.events, [['callee', 'call-ended', { from: 'Alice' }]]);
  assert.deepEqual(f.clearedTimers, []);
});

test('constructor rejects invalid dependencies', () => {
  assert.throws(() => createPrivateCallState(), /activeCallPairs/);
  assert.throws(() => createPrivateCallState({ activeCallPairs: new Map() }), /socketBySession/);
});
