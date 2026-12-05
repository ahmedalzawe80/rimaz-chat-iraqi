'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPrivateMediaTicketStore } = require('../lib/chat/private-media-tickets');

function makeStore(options = {}) {
  let sequence = 0;
  return createPrivateMediaTicketStore({
    randomBytes: () => Buffer.alloc(32, ++sequence),
    ...options
  });
}

test('tickets are random, account-bound, filename-bound and reusable', () => {
  const store = makeStore();
  const first = store.issue('clip.mp4', 'alice', 1000);

  assert.equal(first.reused, false);
  assert.match(first.token, /^[a-f0-9]{64}$/);
  assert.equal(first.ticket.account, 'alice');
  assert.equal(first.ticket.filename, 'clip.mp4');
  assert.equal(first.ticket.expiresAt, 901000);

  const reused = store.issue('clip.mp4', 'alice', 2000);
  assert.equal(reused.token, first.token);
  assert.equal(reused.reused, true);
  assert.equal(reused.ticket.expiresAt, 902000);

  assert.notEqual(store.issue('clip.mp4', 'bob', 2000).token, first.token);
  assert.equal(store.get(first.token).account, 'alice');
});

test('tickets enforce per-account/global capacity and remove expired entries', () => {
  const store = makeStore({ maxTickets: 3, maxPerAccount: 2, ttlMs: 100 });
  store.issue('a', 'alice', 0);
  store.issue('b', 'alice', 0);

  assert.equal(store.issue('c', 'alice', 0).error, 'account-limit');
  store.issue('c', 'bob', 0);
  assert.equal(store.issue('d', 'carol', 0).error, 'global-limit');

  assert.equal(store.prune(101), 3);
  assert.equal(store.tickets.size, 0);
  assert.equal(store.issue('fresh', 'carol', 102).error, undefined);
});

test('same-file reuse refreshes TTL before capacity checks and explicit cleanup works', () => {
  const store = makeStore({ maxTickets: 1, maxPerAccount: 1, ttlMs: 100 });
  const first = store.issue('same', 'alice', 10);
  const again = store.issue('same', 'alice', 50);

  assert.equal(again.token, first.token);
  assert.equal(again.ticket.expiresAt, 150);
  assert.equal(store.issue('other', 'bob', 50).error, 'global-limit');

  assert.equal(store.delete(first.token), true);
  assert.equal(store.get(first.token), undefined);
  store.issue('new', 'bob', 50);
  store.clear();
  assert.equal(store.tickets.size, 0);
});

test('the injected clock controls default issue and expiry-prune timestamps', () => {
  let now = 1000;
  const store = createPrivateMediaTicketStore({
    randomBytes: () => Buffer.alloc(32, 9),
    now: () => now,
    ttlMs: 50
  });

  const issued = store.issue('clip.mp4', 'alice');
  assert.equal(issued.ticket.expiresAt, 1050);
  now = 1051;
  assert.equal(store.prune(), 1);
  assert.equal(store.get(issued.token), undefined);
});

test('invalid ticket-store dependencies and limits fail closed', () => {
  assert.throws(() => createPrivateMediaTicketStore(), /randomBytes/);
  assert.throws(
    () => createPrivateMediaTicketStore({ randomBytes() {}, now: 1 }),
    /now/
  );
  assert.throws(
    () => createPrivateMediaTicketStore({ randomBytes() {}, maxTickets: 0 }),
    /maxTickets/
  );
  assert.throws(
    () => createPrivateMediaTicketStore({ randomBytes: () => Buffer.alloc(4) }).issue('f', 'a', 0),
    /32 bytes/
  );
});
