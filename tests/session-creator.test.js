'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSessionCreator } = require('../lib/auth/session-creator');

function fixture({ failSave = false } = {}) {
  const sessions = new Map();
  const database = { sessions: {} };
  const calls = { cancelled: [], cleanup: [], saves: 0, errors: [] };
  const service = createSessionCreator({
    sessions,
    getDatabase: () => database,
    randomBytes: size => {
      assert.equal(size, 24);
      return { toString: encoding => encoding === 'hex' ? 'session-id' : '' };
    },
    getMemberNumber: (name, type) => name === 'member' && type === 'member' ? 17 : 0,
    now: () => 123456,
    cancelPrivateConversationCleanup: name => calls.cancelled.push(name),
    schedulePrivateConversationCleanup: name => calls.cleanup.push(name),
    saveAsync: async () => {
      calls.saves++;
      if (failSave) throw new Error('disk unavailable');
    },
    logger: { error: (...args) => calls.errors.push(args) }
  });
  return { sessions, database, calls, service };
}

test('creates and durably saves a session with normalized visibility flags', async () => {
  const state = fixture();
  const id = await state.service.createSession('member', 'member', { hidden: 1, ghost: 0 });
  assert.equal(id, 'session-id');
  assert.deepEqual(state.sessions.get(id), {
    name: 'member', type: 'member', memberNumber: 17,
    created: 123456, hidden: true, ghost: false, credentialVersion: 0
  });
  assert.equal(state.database.sessions[id], state.sessions.get(id));
  assert.deepEqual(state.calls.cancelled, ['member']);
  assert.equal(state.calls.saves, 1);
  assert.deepEqual(state.calls.cleanup, []);
});

test('rolls back memory and durable state and schedules cleanup when persistence fails', async () => {
  const state = fixture({ failSave: true });
  await assert.rejects(state.service.createSession('member', 'member'), /disk unavailable/);
  assert.equal(state.sessions.has('session-id'), false);
  assert.equal(Object.hasOwn(state.database.sessions, 'session-id'), false);
  assert.deepEqual(state.calls.cancelled, ['member']);
  assert.deepEqual(state.calls.cleanup, ['member']);
  assert.equal(state.calls.errors.length, 1);
});

test('uses default visibility when omitted', async () => {
  const state = fixture();
  await state.service.createSession('member', 'member');
  assert.equal(state.sessions.get('session-id').hidden, false);
  assert.equal(state.sessions.get('session-id').ghost, false);
});

test('rejects missing collaborators during construction', () => {
  assert.throws(() => createSessionCreator(), /sessions Map/);
  assert.throws(() => createSessionCreator({
    sessions: new Map(), getDatabase: () => ({ sessions: {} }),
    randomBytes: () => Buffer.alloc(24), getMemberNumber: () => 1,
    cancelPrivateConversationCleanup() {}, schedulePrivateConversationCleanup() {},
    saveAsync: null
  }), /saveAsync/);
});
