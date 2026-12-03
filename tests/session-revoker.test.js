'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSessionRevoker } = require('../lib/auth/session-revoker');

function fixture({ failSave = false } = {}) {
  const sessions = new Map([['sid-1', { name: 'member' }]]);
  const database = { sessions: { 'sid-1': { name: 'member' } } };
  const calls = { deferred: [], cleanup: [], errors: [] };
  const service = createSessionRevoker({
    sessions,
    getDatabase: () => database,
    saveAsync: async () => {
      if (failSave) throw new Error('disk unavailable');
    },
    scheduleDeferredMaintenanceSave: reason => calls.deferred.push(reason),
    schedulePrivateConversationCleanup: name => calls.cleanup.push(name),
    logger: { error: (...args) => calls.errors.push(args) }
  });
  return { sessions, database, calls, service };
}

test('revokes memory and durable session records before scheduling private cleanup', async () => {
  const state = fixture();
  assert.equal(await state.service.revokeUncommittedSession('sid-1', 'member'), true);
  assert.equal(state.sessions.has('sid-1'), false);
  assert.equal(Object.hasOwn(state.database.sessions, 'sid-1'), false);
  assert.deepEqual(state.calls.cleanup, ['member']);
  assert.deepEqual(state.calls.deferred, []);
});

test('keeps a failed revocation revoked in memory and schedules durable retry', async () => {
  const state = fixture({ failSave: true });
  await assert.rejects(
    state.service.revokeUncommittedSession('sid-1', 'member'),
    /disk unavailable/
  );
  assert.equal(state.sessions.has('sid-1'), false);
  assert.equal(Object.hasOwn(state.database.sessions, 'sid-1'), false);
  assert.deepEqual(state.calls.deferred, ['uncommitted session revocation']);
  assert.deepEqual(state.calls.cleanup, []);
  assert.equal(state.calls.errors.length, 1);
});

test('treats a missing session ID as a no-op', async () => {
  const state = fixture();
  assert.equal(await state.service.revokeUncommittedSession('', 'member'), false);
  assert.equal(state.sessions.has('sid-1'), true);
  assert.deepEqual(state.calls.cleanup, []);
});

test('requires persistence and cleanup collaborators', () => {
  assert.throws(() => createSessionRevoker(), /sessions/);
  assert.throws(() => createSessionRevoker({
    sessions: new Map(),
    getDatabase: () => ({}),
    saveAsync: async () => {},
    scheduleDeferredMaintenanceSave() {},
    schedulePrivateConversationCleanup: null
  }), /cleanup schedulers/);
});
