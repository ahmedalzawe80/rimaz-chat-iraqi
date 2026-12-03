'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSocketMessageRequestCache } = require('../lib/chat/socket-message-request-cache');

function makeCache(options = {}) {
  const sessions = new Map([['session-a', {}], ['session-b', {}]]);
  const requests = createSocketMessageRequestCache({
    sessions,
    hashPayload: value => 'hash:' + value,
    logger: { error() {} },
    ...options
  });
  requests.sessions = sessions;
  return requests;
}

test('same request and payload share one in-flight task; a conflicting payload is rejected', async () => {
  const requests = makeCache();
  let release;
  let executions = 0;
  const task = () => {
    executions++;
    return new Promise(resolve => { release = resolve; });
  };

  const first = requests.execute('session-a', 'request_001', 'public', task, 'payload');
  const retry = requests.execute('session-a', 'request_001', 'public', task, 'payload');
  const conflict = await requests.execute('session-a', 'request_001', 'public', task, 'different');

  assert.equal(conflict.ok, false);
  assert.match(conflict.error, /معرّف الطلب/);
  await Promise.resolve();
  assert.equal(executions, 1);
  release({ ok: true, value: 'saved' });
  assert.deepEqual(await first, { ok: true, value: 'saved' });
  assert.deepEqual(await retry, { ok: true, value: 'saved' });
  assert.equal(executions, 1);
});

test('public/private scopes remain independent and invalid IDs bypass caching', async () => {
  const requests = makeCache();
  let count = 0;
  const task = async () => ({ ok: true, count: ++count });

  assert.equal((await requests.execute('session-a', 'request_002', 'public', task, 'same')).count, 1);
  assert.equal((await requests.execute('session-a', 'request_002', 'private', task, 'same')).count, 2);
  assert.equal((await requests.execute('session-a', 'short', 'public', task, 'uncached')).count, 3);
  assert.equal(requests.cache.size, 2);
});

test('the cache refuses all-pending overflow and evicts a settled entry at capacity', async () => {
  const requests = makeCache({ maxEntries: 1 });
  let release;
  const first = requests.execute('session-a', 'request_003', 'public', () => new Promise(resolve => { release = resolve; }));
  await Promise.resolve();

  const overflow = await requests.execute('session-a', 'request_004', 'public', () => ({ ok: true }));
  assert.equal(overflow.ok, false);
  assert.match(overflow.error, /الخادم مشغول/);
  release({ ok: true });
  await first;

  assert.equal((await requests.execute('session-a', 'request_004', 'public', () => ({ ok: true })).then(x => x.ok)), true);
  assert.equal(requests.cache.size, 1);
});

test('expiry, session cleanup and in-flight protection retain the intended lifecycle', async () => {
  let now = 1000;
  const requests = makeCache({ now: () => now, ttlMs: 50 });
  await requests.execute('session-a', 'request_005', 'public', () => ({ ok: true }));
  const key = [...requests.cache.keys()][0];
  assert.equal(requests.cache.get(key).expiresAt, 1050);

  now = 1051;
  assert.equal(requests.pruneExpired(), 1);
  assert.equal(requests.cache.size, 0);

  let finish;
  const pending = requests.execute('session-b', 'request_006', 'public', () => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  requests.sessions.delete('session-b');
  requests.clearCompleted('session-b');
  const pendingKey = [...requests.cache.keys()][0];
  assert.equal(requests.cache.get(pendingKey).pending, true);
  finish({ ok: true });
  await pending;
  assert.equal(requests.cache.has(pendingKey), false);

  await requests.execute('session-a', 'request_007', 'public', () => ({ ok: true }));
  requests.clearCompleted('session-a');
  assert.equal(requests.cache.size, 0);
});

test('task failures become safe results and public/private latency is recorded', async () => {
  const errors = [];
  const latency = [];
  const requests = makeCache({
    now: () => 10,
    recordLatency: (scope, duration) => latency.push([scope, duration]),
    logger: { error: (...args) => errors.push(args) }
  });

  const result = await requests.execute('session-a', 'request_008', 'private', () => {
    throw new Error('internal failure');
  }, 'payload');

  assert.deepEqual(result, { ok: false, error: 'تعذر إرسال الرسالة، حاول مرة أخرى' });
  assert.equal(errors.length, 1);
  assert.deepEqual(latency, [['private', 0]]);
});

test('pending requests do not expire or allow duplicate execution while persistence is delayed', async () => {
  let now = 1000;
  const requests = makeCache({ now: () => now, ttlMs: 50 });
  let executions = 0;
  let release;
  const task = () => {
    executions++;
    return new Promise(resolve => { release = resolve; });
  };

  const first = requests.execute('session-a', 'request_009', 'public', task, 'same-payload');
  await Promise.resolve();
  now = 10_000;

  assert.equal(requests.pruneExpired(), 0);
  const retry = requests.execute('session-a', 'request_009', 'public', task, 'same-payload');
  await Promise.resolve();
  assert.equal(executions, 1);

  release({ ok: true, id: 'one-message' });
  assert.deepEqual(await first, { ok: true, id: 'one-message' });
  assert.deepEqual(await retry, { ok: true, id: 'one-message' });
  assert.equal(requests.cache.size, 1);
  assert.equal(requests.cache.get('session-a:public:request_009').pending, false);
  assert.equal(requests.cache.get('session-a:public:request_009').expiresAt, 10_050);
});

test('invalid cache dependencies and limits fail at construction', () => {
  assert.throws(() => createSocketMessageRequestCache(), /sessions/);
  assert.throws(() => createSocketMessageRequestCache({ sessions: new Map() }), /hashPayload/);
  assert.throws(
    () => createSocketMessageRequestCache({ sessions: new Map(), hashPayload() {}, maxEntries: 0 }),
    /maxEntries/
  );
});
