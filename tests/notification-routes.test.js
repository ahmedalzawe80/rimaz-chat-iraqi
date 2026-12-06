'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerNotificationRoutes } = require('../lib/profile/notification-routes');

function harness(overrides = {}) {
  const routes = new Map();
  const events = [];
  const logs = [];
  const db = { notifications: { member: [
    { id: 'old', at: 10 }, { id: 'new', at: 30 }
  ] } };
  const state = { canNotice: true, targetExists: true, notificationsOpen: true, saves: 0, transactions: 0 };
  const app = {
    get(path, ...handlers) { routes.set('GET ' + path, handlers); },
    post(path, ...handlers) { routes.set('POST ' + path, handlers); }
  };
  const dependencies = {
    requireAuth: (_req, _res, next) => next(),
    NOTICE_LIKES_REQUIRED: 400,
    canNotice: () => state.canNotice,
    cleanName: value => String(value || '').trim(),
    accountKey: value => String(value || '').trim().toLowerCase(),
    getUser: () => state.targetExists ? { name: 'target' } : null,
    getGuest: () => null,
    profile: () => ({ notificationsOpen: state.notificationsOpen }),
    isOwner: user => user.name === 'owner',
    notify: async (_name, item) => { state.notice = item; return state.notifyResult === undefined ? true : state.notifyResult; },
    emitToUser: (...args) => events.push(args),
    db,
    withChatPersistenceTransaction: async callback => { state.transactions++; return callback(); },
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk unavailable'); },
    logger: { error: (...args) => logs.push(args) },
    ...overrides.dependencies
  };
  registerNotificationRoutes(app, dependencies);

  async function call(method, path, req = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route should be registered');
    const result = { statusCode: 200, body: null, headers: {} };
    const res = {
      status(code) { result.statusCode = code; return this; },
      set(name, value) { result.headers[name] = value; return this; },
      json(value) { result.body = value; return this; }
    };
    await handlers[handlers.length - 1]({
      user: { name: 'member', created: 20 }, body: {}, query: {}, ...req
    }, res);
    return result;
  }
  return { routes, events, logs, db, state, call };
}

test('registers the three notification endpoints under their existing paths', () => {
  const h = harness();
  assert.deepEqual([...h.routes.keys()], [
    'POST /api/notify', 'GET /api/notifications', 'POST /api/notifications/read'
  ]);
});

test('notice sending preserves eligibility, target privacy, text bounds, and event payload', async () => {
  const h = harness();
  assert.equal((await h.call('POST', '/api/notify', { user: { name: 'member' }, body: { to: 'target', text: ' hello ' } })).statusCode, 200);
  assert.deepEqual(h.state.notice, { type: 'notice', from: 'member', text: 'hello', forceDelivery: false });
  assert.deepEqual(h.events, [['target', 'notification', { from: 'member', text: 'hello' }, { force: false }]]);

  h.state.canNotice = false;
  assert.equal((await h.call('POST', '/api/notify', { body: { to: 'target', text: 'hello' } })).statusCode, 403);
  h.state.canNotice = true;
  h.state.targetExists = false;
  assert.equal((await h.call('POST', '/api/notify', { body: { to: 'missing', text: 'hello' } })).statusCode, 404);
  h.state.targetExists = true;
  h.state.notificationsOpen = false;
  assert.equal((await h.call('POST', '/api/notify', { body: { to: 'target', text: 'hello' } })).statusCode, 403);
  assert.equal((await h.call('POST', '/api/notify', { user: { name: 'owner' }, body: { to: 'target', text: 'hello' } })).statusCode, 200);
  assert.deepEqual(h.events.at(-1), ['target', 'notification', { from: 'owner', text: 'hello' }, { force: true }]);
  h.state.notificationsOpen = true;
  const deliveredBeforeQueueSkip = h.events.length;
  h.state.notifyResult = null;
  const preferenceClosedWhileQueued = await h.call('POST', '/api/notify', { body: { to: 'target', text: 'hello' } });
  assert.equal(preferenceClosedWhileQueued.statusCode, 403);
  assert.equal(h.events.length, deliveredBeforeQueueSkip);
  h.state.notifyResult = undefined;
  assert.equal((await h.call('POST', '/api/notify', { body: { to: 'target', text: ' ' } })).statusCode, 400);
});

test('notice save failure returns the existing error without broadcasting', async () => {
  const h = harness({ dependencies: { notify: async () => false } });
  const result = await h.call('POST', '/api/notify', { body: { to: 'target', text: 'hello' } });
  assert.equal(result.statusCode, 500);
  assert.deepEqual(h.events, []);
});

test('notification feed is private, no-store, creation-time filtered, and capped at fifty', async () => {
  const h = harness();
  h.db.notifications.member = Array.from({ length: 60 }, (_, index) => ({ id: index, at: index + 1 }));
  const result = await h.call('GET', '/api/notifications', { user: { name: 'member', created: 20 } });
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(result.body.length, 41);
  assert.equal(result.body[0].id, 19);
  assert.equal(result.body.at(-1).id, 59);
});

test('notification read-all clears state only after serialized save and restores it on failure', async () => {
  const h = harness();
  const previous = h.db.notifications.member;
  const success = await h.call('POST', '/api/notifications/read');
  assert.deepEqual(success.body, { ok: true });
  assert.deepEqual(h.db.notifications.member, []);
  assert.equal(h.state.transactions, 1);
  assert.equal(h.state.saves, 1);

  h.db.notifications.member = previous;
  h.state.failSave = true;
  const failure = await h.call('POST', '/api/notifications/read');
  assert.equal(failure.statusCode, 500);
  assert.equal(h.db.notifications.member, previous);
  assert.equal(h.logs.length, 1);
});

test('read-all removes a newly created empty key again if persistence fails', async () => {
  const h = harness();
  delete h.db.notifications.member;
  h.state.failSave = true;
  const result = await h.call('POST', '/api/notifications/read');
  assert.equal(result.statusCode, 500);
  assert.equal(Object.hasOwn(h.db.notifications, 'member'), false);
});

test('constructor rejects missing notification persistence and required adapters', () => {
  assert.throws(() => registerNotificationRoutes(), /requireAuth/);
  assert.throws(() => registerNotificationRoutes({ get() {}, post() {} }, {
    requireAuth() {}, canNotice() {}, cleanName() {}, accountKey() {}, getUser() {},
    getGuest() {}, profile() {}, isOwner() {}, notify() {}, emitToUser() {},
    withChatPersistenceTransaction() {}, saveAsync() {}, db: {}
  }), /db.notifications/);
});

test('notice denial reports the latest configured likes threshold', async () => {
  const h = harness({ dependencies: { canNotice: () => false, getNoticeLikesRequired: () => 275 } });
  const result = await h.call('POST', '/api/notify', { body: { to: 'target', text: 'hello' } });
  assert.equal(result.statusCode, 403);
  assert.match(result.body.error, /275 إعجاب/);
});
