'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerPrivateMessageHandler } = require('../lib/chat/private-message-handler');

function makeHarness(overrides = {}) {
  const handlers = new Map();
  const state = {
    enabled: true,
    current: true,
    banned: false,
    connected: true,
    blocked: false,
    privateAllowed: true,
    allowClosed: false,
    failSave: false,
    saves: 0,
    clearedTimers: [],
    userEvents: [],
    socketEvents: [],
    cleanups: [],
    responses: [],
    transactionCalls: 0,
    now: 9000,
    id: 0
  };
  const db = { privateMessages: [], privateHidden: {}, ignored: {} };
  const socket = {
    data: { sid: 'sid-1', user: { name: 'alice', type: 'member' }, privateTypingTimer: 77, privateTypingTo: 'bob' },
    on(name, handler) { handlers.set(name, handler); },
    emit(name, payload) { state.socketEvents.push({ name, payload }); }
  };
  const users = new Set(['alice', 'bob', 'carol']);
  const dependencies = {
    isCurrentSessionSocket: () => state.current,
    siteModuleEnabled: name => name === 'privateChat' && state.enabled,
    globalBanned: () => state.banned,
    socketClientIp: () => '127.0.0.1',
    keyName: value => String(value || '').trim().toLowerCase(),
    accountKey: value => String(value || '').trim().toLowerCase(),
    getUser: name => users.has(String(name).toLowerCase()) ? { name } : null,
    getGuest: () => null,
    profile: name => ({ privateOpen: true, avatar: name + '.png' }),
    canMessageClosedPrivate: () => state.allowClosed,
    displayName: name => 'Display ' + name,
    allowPrivateMessage: () => state.privateAllowed,
    emitToUser: (name, event, payload) => state.userEvents.push({ name, event, payload }),
    db,
    async withChatPersistenceTransaction(callback) { state.transactionCalls++; return callback(); },
    async saveAsync() {
      state.saves++;
      if (state.failSave) throw new Error('disk unavailable');
    },
    removePrivateMediaIfUnreferenced: url => state.cleanups.push(url),
    executeSocketMessageRequest: async (sid, requestId, scope, callback, fingerprint) => {
      state.request = { sid, requestId, scope, fingerprint };
      return callback();
    },
    sendSocketMessageResponse: (target, acknowledge, result) => {
      state.responses.push(result);
      if (typeof acknowledge === 'function') acknowledge(result);
    },
    createId: () => 'message-' + (++state.id),
    now: () => state.now,
    clearTimeoutImpl: timer => state.clearedTimers.push(timer),
    roleOf: user => user.type,
    vipActive: name => name === 'bob',
    userLikes: user => user.name.length,
    hasConnectedSessionForUser: () => state.connected,
    blockedChatTerm: () => state.blocked,
    logger: { error() {} },
    ...overrides
  };
  registerPrivateMessageHandler(socket, dependencies);

  async function send(data = {}, acknowledge) {
    const handler = handlers.get('private-message');
    assert.equal(typeof handler, 'function');
    await handler(data, acknowledge);
    return state.responses.at(-1);
  }
  return { send, state, db, socket, users };
}

test('registers private-message once and sends a validated message to both participants', async () => {
  const h = makeHarness();
  const acknowledgements = [];
  const result = await h.send({ to: 'bob', text: ' hello ', requestId: 'req-1' }, value => acknowledgements.push(value));
  assert.equal(result.ok, true);
  assert.equal(result.messageId, 'message-1');
  assert.deepEqual(acknowledgements, [result]);
  assert.deepEqual(h.state.request, {
    sid: 'sid-1',
    requestId: 'req-1',
    scope: 'private',
    fingerprint: JSON.stringify(['bob', 'hello'])
  });
  assert.equal(h.db.privateMessages.length, 1);
  assert.equal(h.db.privateMessages[0].text, 'hello');
  const delivered = h.state.userEvents.find(event => event.event === 'private-message');
  assert.equal(delivered.name, 'bob');
  assert.equal(h.state.socketEvents[0].name, 'private-message');
});

test('rejects stale sessions, missing recipients, disabled private chat, and global bans', async () => {
  const stale = makeHarness(); stale.state.current = false;
  assert.equal((await stale.send({ to: 'bob', text: 'hi' })).ok, false);
  const missing = makeHarness();
  assert.match((await missing.send({ text: 'hi' })).error, /اختر العضو/);
  const disabled = makeHarness(); disabled.state.enabled = false;
  assert.equal((await disabled.send({ to: 'bob', text: 'hi' })).ok, false);
  const banned = makeHarness(); banned.state.banned = true;
  assert.equal((await banned.send({ to: 'bob', text: 'hi' })).ok, false);
});

test('rejects empty/blocked text, missing accounts, ignored senders, and offline recipients', async () => {
  const empty = makeHarness();
  assert.match((await empty.send({ to: 'bob', text: '  ' })).error, /اكتب رسالة/);
  const blocked = makeHarness({ blockedChatTerm: () => true });
  assert.match((await blocked.send({ to: 'bob', text: 'bad' })).error, /كلمة غير مسموح/);
  const unknown = makeHarness();
  assert.match((await unknown.send({ to: 'nobody', text: 'hi' })).error, /غير موجود/);
  const ignored = makeHarness();
  ignored.db.ignored.bob = ['alice'];
  assert.match((await ignored.send({ to: 'bob', text: 'hi' })).error, /بتجاهلك/);
  const offline = makeHarness(); offline.state.connected = false;
  assert.match((await offline.send({ to: 'bob', text: 'hi' })).error, /غير متصل/);
});

test('respects closed private inbox unless sender has the explicit override', async () => {
  const closed = makeHarness({ profile: () => ({ privateOpen: false }) });
  assert.match((await closed.send({ to: 'bob', text: 'hi' })).error, /أغلق/);
  const override = makeHarness({ profile: () => ({ privateOpen: false }), canMessageClosedPrivate: () => true });
  assert.equal((await override.send({ to: 'bob', text: 'hi' })).ok, true);
});

test('unhides both sides durably before sending and restores the original map on save failure', async () => {
  const h = makeHarness();
  h.db.privateHidden = { alice: ['bob', 'carol'], bob: ['alice'] };
  const result = await h.send({ to: 'bob', text: 'hello' });
  assert.equal(result.ok, true);
  assert.deepEqual(h.db.privateHidden, { alice: ['carol'], bob: [] });
  assert.equal(h.state.saves, 1);
  assert.equal(h.db.privateMessages.length, 1);

  const failing = makeHarness();
  const previous = { alice: ['bob'], bob: ['alice'] };
  failing.db.privateHidden = previous;
  failing.state.failSave = true;
  const failed = await failing.send({ to: 'bob', text: 'hello' });
  assert.equal(failed.ok, false);
  assert.equal(failing.db.privateHidden, previous);
  assert.equal(failing.db.privateMessages.length, 0);
  assert.equal(failing.state.userEvents.length, 0);
});

test('rate limiting happens after durable unhide and before message mutation or delivery', async () => {
  const h = makeHarness();
  h.db.privateHidden = { alice: ['bob'] };
  h.state.privateAllowed = false;
  const result = await h.send({ to: 'bob', text: 'hello' });
  assert.equal(result.ok, false);
  assert.deepEqual(h.db.privateHidden.alice, []);
  assert.equal(h.state.saves, 1);
  assert.equal(h.db.privateMessages.length, 0);
  assert.equal(h.state.userEvents.length, 0);
});

test('clears active typing state before delivering a private message', async () => {
  const h = makeHarness();
  await h.send({ to: 'bob', text: 'hello' });
  assert.deepEqual(h.state.clearedTimers, [77]);
  assert.equal(h.socket.data.privateTypingTimer, null);
  assert.equal(h.socket.data.privateTypingTo, '');
  assert.deepEqual(h.state.userEvents[0], {
    name: 'bob',
    event: 'private-typing',
    payload: { from: 'alice', typing: false }
  });
});

test('caps transient private history at 5,000 and cleans evicted media only when present', async () => {
  const h = makeHarness();
  h.db.privateMessages = Array.from({ length: 5000 }, (_, index) => ({
    id: String(index),
    media: index === 0 ? { url: '/api/private/media/old.mp4' } : undefined
  }));
  const result = await h.send({ to: 'bob', text: 'new' });
  assert.equal(result.ok, true);
  assert.equal(h.db.privateMessages.length, 5000);
  assert.equal(h.db.privateMessages[0].id, '1');
  assert.equal(h.db.privateMessages.at(-1).text, 'new');
  assert.deepEqual(h.state.cleanups, ['/api/private/media/old.mp4']);
});

test('caps private message text at 2,000 characters and never sends a failed write', async () => {
  const h = makeHarness();
  const result = await h.send({ to: 'bob', text: 'x'.repeat(2100) });
  assert.equal(result.ok, true);
  assert.equal(h.db.privateMessages[0].text.length, 2000);
});

test('private message sending is denied when the configured private-chat likes threshold is not met', async () => {
  const h = makeHarness({ canUsePrivateChat: () => false });
  const result = await h.send({ to: 'bob', text: 'hello' });
  assert.equal(result.ok, false);
  assert.match(result.error, /المحادثات الخاصة تتطلب/);
  assert.equal(h.db.privateMessages.length, 0);
  assert.equal(h.state.userEvents.length, 0);
});
