'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerPrivateConversationRoutes } = require('../lib/chat/private-conversation-routes');

function makeHarness(overrides = {}) {
  const routes = new Map();
  const state = { enabled: true, saves: 0, failSave: false, now: 5000, cleaned: [], online: ['bob'] };
  const db = {
    privateMessages: [
      { id: '1', from: 'alice', to: 'bob', text: 'hello', at: 1000, media: { url: '/api/private/media/a.mp4' } },
      { id: '2', from: 'bob', to: 'alice', text: 'reply', at: 2000 },
      { id: '3', from: 'carol', to: 'alice', text: 'secret', at: 3000 },
      { id: '4', from: 'dave', to: 'erin', text: 'unrelated', at: 4000 }
    ],
    privateRead: { alice: { bob: 900 }, bob: { alice: 800 } },
    privateHidden: {}
  };
  const app = {
    get(route, ...handlers) { routes.set('GET ' + route, handlers); },
    post(route, ...handlers) { routes.set('POST ' + route, handlers); }
  };
  const users = new Set(['alice', 'bob', 'carol', 'dave', 'erin']);
  const dependencies = {
    requireAuth(req, res, next) { req.user = req.testUser || { name: 'alice' }; next(); },
    siteModuleEnabled: name => name === 'privateChat' && state.enabled,
    db,
    keyName: value => String(value || '').trim().toLowerCase(),
    cleanName: value => String(value || '').trim(),
    getUser: name => users.has(String(name).toLowerCase()) ? { name } : null,
    getGuest: () => null,
    displayName: name => 'Display ' + name,
    profile: name => ({ avatar: name + '.png' }),
    roleOf: sender => sender.type,
    vipActive: name => name === 'bob',
    userLikes: sender => sender.name.length,
    getOnlineUsers: () => state.online.map(name => ({ name })),
    withChatPersistenceTransaction: callback => callback(),
    async saveAsync() {
      state.saves++;
      if (state.failSave) throw new Error('disk unavailable');
    },
    removePrivateMediaIfUnreferenced: url => state.cleaned.push(url),
    now: () => state.now,
    logger: { error() {} },
    ...overrides
  };
  registerPrivateConversationRoutes(app, dependencies);

  async function invoke(method, route, { user, params = {}, query = {}, body = {} } = {}) {
    const handlers = routes.get(method + ' ' + route);
    assert.ok(handlers, 'route should be registered: ' + method + ' ' + route);
    const req = { params, query, body, testUser: user };
    const result = { statusCode: 200, headers: {}, body: null };
    const res = {
      set(name, value) {
        if (typeof name === 'object') Object.assign(result.headers, name);
        else result.headers[name] = value;
        return this;
      },
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = value; return this; }
    };
    let index = 0;
    const next = async () => {
      const handler = handlers[index++];
      if (handler) return handler(req, res, next);
    };
    await next();
    return result;
  }
  return { invoke, state, db, routes };
}

const HISTORY = '/api/private/history';
const READ = '/api/private/read';
const READ_ALL = '/api/private/read-all';
const HIDE = '/api/private/hide';
const CONTACTS = '/api/private/contacts';

test('registers the five private conversation routes behind authentication', () => {
  const h = makeHarness();
  assert.equal(h.routes.size, 5);
  for (const route of [HISTORY, READ, READ_ALL, HIDE, CONTACTS]) {
    assert.equal(typeof h.routes.get((route === HISTORY || route === CONTACTS ? 'GET ' : 'POST ') + route)?.[0], 'function');
  }
});

test('history returns only the selected two-person conversation with enriched sender details', async () => {
  const h = makeHarness();
  const result = await h.invoke('GET', HISTORY, { query: { to: 'bob' } });
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.deepEqual(result.body.map(item => item.id), ['1', '2']);
  assert.equal(result.body[0].fromDisplayName, 'Display alice');
  assert.deepEqual(result.body[1].profile, { avatar: 'bob.png' });
  assert.equal(result.body[1].role, 'member');
  assert.equal(result.body[1].vip, true);
  assert.equal(result.body[1].likes, 3);
});

test('an unrelated authenticated account cannot read another pair private conversation history', async () => {
  const h = makeHarness();
  const result = await h.invoke('GET', HISTORY, {
    user: { name: 'carol' },
    query: { to: 'bob' }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.deepEqual(result.body, []);
});

test('history rejects missing recipient and every route respects the private-chat module switch', async () => {
  const h = makeHarness();
  assert.equal((await h.invoke('GET', HISTORY)).statusCode, 400);
  h.state.enabled = false;
  for (const [method, route] of [['GET', HISTORY], ['POST', READ], ['POST', READ_ALL], ['POST', HIDE], ['GET', CONTACTS]]) {
    const result = await h.invoke(method, route, { query: { to: 'bob' }, body: { from: 'bob', name: 'bob' } });
    assert.equal(result.statusCode, 403, route);
  }
});

test('read receipt commits a bounded cursor and restores the original map on save failure', async () => {
  const h = makeHarness();
  const result = await h.invoke('POST', READ, { body: { from: 'bob' } });
  assert.equal(result.statusCode, 200);
  assert.equal(h.db.privateRead.alice.bob, 5000);
  assert.equal(h.state.saves, 1);

  const failing = makeHarness();
  const previous = failing.db.privateRead;
  failing.state.failSave = true;
  const failed = await failing.invoke('POST', READ, { body: { from: 'bob' } });
  assert.equal(failed.statusCode, 500);
  assert.equal(failing.db.privateRead, previous);
});

test('read receipt validates contact existence and read-all uses latest inbound timestamps', async () => {
  const h = makeHarness();
  assert.equal((await h.invoke('POST', READ, { body: { from: 'nobody' } })).statusCode, 404);
  assert.equal((await h.invoke('POST', READ, { body: {} })).statusCode, 400);
  const all = await h.invoke('POST', READ_ALL);
  assert.equal(all.statusCode, 200);
  assert.equal(h.db.privateRead.alice.bob, 2000);
  assert.equal(h.db.privateRead.alice.carol, 3000);
});

test('read-all rolls back when persistence fails', async () => {
  const h = makeHarness();
  const previous = h.db.privateRead;
  h.state.failSave = true;
  const result = await h.invoke('POST', READ_ALL);
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.privateRead, previous);
});

test('hide removes only the selected pair, clears reciprocal read cursors, and cleans media after commit', async () => {
  const h = makeHarness();
  const result = await h.invoke('POST', HIDE, { body: { name: 'bob' } });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(h.db.privateHidden.alice, ['bob']);
  assert.equal(h.db.privateRead.alice.bob, undefined);
  assert.equal(h.db.privateRead.bob.alice, undefined);
  assert.deepEqual(h.db.privateMessages.map(message => message.id), ['3', '4']);
  assert.deepEqual(h.state.cleaned, ['/api/private/media/a.mp4']);
});

test('hide rolls back all database roots and does not clean media when persistence fails', async () => {
  const h = makeHarness();
  const messages = h.db.privateMessages, hidden = h.db.privateHidden, read = h.db.privateRead;
  h.state.failSave = true;
  const result = await h.invoke('POST', HIDE, { body: { name: 'bob' } });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.privateMessages, messages);
  assert.equal(h.db.privateHidden, hidden);
  assert.equal(h.db.privateRead, read);
  assert.deepEqual(h.state.cleaned, []);
});

test('hide validates self/unknown targets and enforces the 500-contact cap', async () => {
  const h = makeHarness();
  assert.equal((await h.invoke('POST', HIDE, { body: { name: 'alice' } })).statusCode, 400);
  assert.equal((await h.invoke('POST', HIDE, { body: { name: 'unknown' } })).statusCode, 404);
  h.db.privateHidden.alice = Array.from({ length: 500 }, (_, index) => 'hidden-' + index);
  assert.equal((await h.invoke('POST', HIDE, { body: { name: 'bob' } })).statusCode, 400);
});

test('contacts hide deleted conversations, count unread inbound messages, and expose online state', async () => {
  const h = makeHarness();
  h.db.privateHidden.alice = ['carol'];
  const result = await h.invoke('GET', CONTACTS);
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.deepEqual(result.body, [{
    name: 'bob',
    profile: { avatar: 'bob.png' },
    online: true,
    last: 'reply',
    at: 2000,
    unread: 1
  }]);
});

test('private conversation routes deny history, contacts and receipts below the configured likes threshold', async () => {
  const h = makeHarness({ canUsePrivateChat: () => false });
  assert.equal((await h.invoke('GET', HISTORY, { query: { to: 'bob' } })).statusCode, 403);
  assert.equal((await h.invoke('GET', CONTACTS)).statusCode, 403);
  assert.equal((await h.invoke('POST', READ, { body: { from: 'bob' } })).statusCode, 403);
  assert.equal(h.state.saves, 0);
});
