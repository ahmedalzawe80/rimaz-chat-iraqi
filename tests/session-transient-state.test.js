'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSessionTransientState } = require('../lib/chat/session-transient-state');

function fixture() {
  const sessions = new Map([['live', {}], ['pending', {}]]);
  const socketUsers = new Map([['live', {}]]);
  const sessionDisconnectTimers = new Map([['pending', {}]]);
  const callSignalWindows = new Map([['live', 1], ['pending', 2], ['orphan', 3]]);
  const voiceSignalWindows = new Map([['live', 4], ['orphan', 5]]);
  const welcomeSentSessions = new Set(['live', 'pending', 'orphan']);
  const cleared = [], pruned = [], completed = [];
  const chatMessagePolicy = {
    clearSession: sid => cleared.push(sid),
    pruneOrphanedSessions: (...args) => pruned.push(args)
  };
  const socketMessageRequests = { clearCompleted: sid => completed.push(sid) };
  const service = createSessionTransientState({
    sessions, socketUsers, sessionDisconnectTimers, callSignalWindows, voiceSignalWindows,
    welcomeSentSessions, chatMessagePolicy, socketMessageRequests
  });
  return { sessions, socketUsers, sessionDisconnectTimers, callSignalWindows, voiceSignalWindows, welcomeSentSessions, cleared, pruned, completed, service };
}

test('clearing a session removes all owned transient state and completed request records', () => {
  const state = fixture();
  assert.equal(state.service.clearSession('pending'), true);
  assert.deepEqual(state.completed, ['pending']);
  assert.deepEqual(state.cleared, ['pending']);
  assert.equal(state.callSignalWindows.has('pending'), false);
  assert.equal(state.voiceSignalWindows.has('pending'), false);
  assert.equal(state.welcomeSentSessions.has('pending'), false);
  assert.equal(state.sessions.has('pending'), true, 'transient cleanup does not delete durable session identity');
});

test('empty session IDs are safe no-ops', () => {
  const state = fixture();
  assert.equal(state.service.clearSession(''), false);
  assert.equal(state.service.clearCompletedSocketMessageRequests(null), false);
  assert.deepEqual(state.completed, []);
  assert.deepEqual(state.cleared, []);
});

test('orphan pruning delegates message policy and removes only disconnected transient windows', () => {
  const state = fixture();
  state.service.pruneOrphanedSessions();
  assert.equal(state.pruned.length, 1);
  assert.deepEqual(state.pruned[0], [state.sessions, state.socketUsers, state.sessionDisconnectTimers]);
  assert.deepEqual([...state.callSignalWindows.keys()], ['live']);
  assert.deepEqual([...state.voiceSignalWindows.keys()], ['live']);
  assert.deepEqual([...state.welcomeSentSessions], ['live', 'pending']);
});

test('constructor validates its collaborators', () => {
  assert.throws(() => createSessionTransientState(), /sessions/);
  const state = fixture();
  assert.throws(() => createSessionTransientState({
    sessions: state.sessions, socketUsers: state.socketUsers, sessionDisconnectTimers: state.sessionDisconnectTimers,
    callSignalWindows: state.callSignalWindows, voiceSignalWindows: state.voiceSignalWindows,
    welcomeSentSessions: state.welcomeSentSessions, socketMessageRequests: state.service
  }), /chatMessagePolicy/);
});
