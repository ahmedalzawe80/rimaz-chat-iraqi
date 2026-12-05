'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDisconnectCleanupScheduler } = require('../lib/chat/disconnect-cleanup-scheduler');

function fixture(overrides = {}) {
  const tasks = [], errors = [], committed = [], sessions = new Map([['sid', { name: 'Guest' }]]);
  const scheduler = createDisconnectCleanupScheduler({
    isSessionEligible: sid => sessions.has(sid), isUserConnected: () => false,
    normalizeUserKey: value => String(value || '').trim().toLowerCase(),
    cleanupSession: async () => ({ committed: true }), cleanupPrivateConversation: async () => true,
    onSessionCommitted: (...args) => committed.push(args), onError: (...args) => errors.push(args),
    setTimeoutFn: (fn, delay) => { const timer = { fn, delay, unref() {} }; tasks.push(timer); return timer; },
    clearTimeoutFn: timer => { timer.cancelled = true; }, ...overrides
  });
  return { scheduler, tasks, errors, committed, sessions };
}

test('session cleanup waits for grace period and reports only committed cleanup', async () => {
  const state = fixture();
  assert.equal(state.scheduler.scheduleSession('sid', { name: 'Guest' }), true);
  assert.equal(state.tasks[0].delay, 300000);
  await state.tasks[0].fn();
  assert.deepEqual(state.committed, [['sid', { committed: true }]]);
  assert.equal(state.scheduler.sessionTimers.size, 0);
});

test('failed durable cleanup is retried without dropping session identity', async () => {
  let attempts = 0;
  const state = fixture({ cleanupSession: async () => ++attempts === 1 ? { error: new Error('disk') } : { committed: true } });
  state.scheduler.scheduleSession('sid', { name: 'Guest' });
  await state.tasks[0].fn();
  assert.equal(state.errors.length, 1);
  assert.equal(state.scheduler.sessionTimers.size, 1);
  await state.tasks[1].fn();
  assert.equal(attempts, 2);
  assert.equal(state.committed.length, 1);
});

test('rescheduling replaces prior timers and cancellation is idempotent', () => {
  const state = fixture();
  state.scheduler.scheduleSession('sid', { name: 'Guest' });
  const first = state.tasks[0];
  state.scheduler.scheduleSession('sid', { name: 'Guest' });
  assert.equal(first.cancelled, true);
  assert.equal(state.scheduler.cancelSession('sid'), true);
  assert.equal(state.scheduler.cancelSession('sid'), false);
  assert.equal(state.scheduler.sessionTimers.size, 0);
});

test('private cleanup retries save failures and skips work after reconnection', async () => {
  let connected = false, attempts = 0;
  const state = fixture({ isUserConnected: () => connected, cleanupPrivateConversation: async () => ++attempts > 1 });
  state.scheduler.schedulePrivate('Guest');
  await state.tasks[0].fn();
  assert.equal(state.scheduler.privateTimers.size, 1);
  connected = true;
  await state.tasks[1].fn();
  assert.equal(attempts, 1, 'a reconnect cancels the pending destructive cleanup');
  assert.equal(state.scheduler.privateTimers.size, 0);
});

test('constructor rejects invalid dependencies and delays', () => {
  assert.throws(() => createDisconnectCleanupScheduler(), /isSessionEligible/);
  assert.throws(() => createDisconnectCleanupScheduler({
    isSessionEligible(){}, isUserConnected(){}, cleanupSession(){}, cleanupPrivateConversation(){}, sessionGraceMs: -1
  }), /sessionGraceMs/);
});

test('a cancelled stale session callback cannot delete or execute ahead of its replacement', async () => {
  let cleanups = 0;
  const state = fixture({ cleanupSession: async () => { cleanups++; return { committed: true }; } });
  state.scheduler.scheduleSession('sid', { name: 'Guest' });
  const stale = state.tasks[0];
  state.scheduler.scheduleSession('sid', { name: 'Guest' });
  const current = state.tasks[1];
  await stale.fn();
  assert.equal(cleanups, 0);
  assert.equal(state.scheduler.sessionTimers.get('sid'), current);
  await current.fn();
  assert.equal(cleanups, 1);
});

test('a cancelled stale private callback cannot bypass reconnection or replace its newer timer', async () => {
  let cleanups = 0;
  const state = fixture({ cleanupPrivateConversation: async () => { cleanups++; return true; } });
  state.scheduler.schedulePrivate('Guest');
  const stale = state.tasks[0];
  state.scheduler.schedulePrivate('Guest');
  const current = state.tasks[1];
  await stale.fn();
  assert.equal(cleanups, 0);
  assert.equal(state.scheduler.privateTimers.get('guest'), current);
  await current.fn();
  assert.equal(cleanups, 1);
});


test('failed session cleanup does not retry after the user reconnects during persistence', async () => {
  let connected = false;
  const state = fixture({
    isUserConnected: () => connected,
    cleanupSession: async () => {
      connected = true;
      return { error: new Error('disk temporarily unavailable') };
    }
  });
  state.scheduler.scheduleSession('sid', { name: 'Guest' });
  await state.tasks[0].fn();
  assert.equal(state.errors.length, 1);
  assert.equal(state.scheduler.sessionTimers.size, 0);
  assert.equal(state.tasks.length, 1, 'no retry timer is created for a connected user');
});


test('reconnection invalidates an in-flight private cleanup lease', async () => {
  let releaseCleanup, cleanupGuard, cleanupStarted;
  const started = new Promise(resolve => { cleanupStarted = resolve; });
  const state = fixture({
    cleanupPrivateConversation: async (_name, isCurrent) => {
      cleanupGuard = isCurrent;
      cleanupStarted();
      await new Promise(resolve => { releaseCleanup = resolve; });
      return isCurrent();
    }
  });
  state.scheduler.schedulePrivate('Guest');
  const running = state.tasks[0].fn();
  await started;
  assert.equal(cleanupGuard(), true);
  assert.equal(state.scheduler.cancelPrivate('Guest'), true);
  assert.equal(cleanupGuard(), false);
  releaseCleanup();
  await running;
  assert.equal(state.scheduler.privateTimers.size, 0);
  assert.equal(state.tasks.length, 1);
});


test('private cleanup failure does not schedule a retry after the account reconnects', async () => {
  let connected = false;
  const state = fixture({
    isUserConnected: () => connected,
    cleanupPrivateConversation: async () => {
      connected = true;
      return false;
    }
  });
  state.scheduler.schedulePrivate('Guest');
  await state.tasks[0].fn();
  assert.equal(state.scheduler.privateTimers.size, 0);
  assert.equal(state.tasks.length, 1, 'reconnected account must not receive a destructive retry timer');
});
