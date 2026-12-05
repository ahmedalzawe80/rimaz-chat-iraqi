'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerLikeRoutes } = require('../lib/profile/like-routes');

function harness(overrides = {}) {
  const routes = new Map();
  const state = {
    saves: 0, transactions: 0, failSave: false, owner: false,
    permission: true, denyTarget: false, notificationsOpen: true,
    now: 20000, events: [], notifications: [], logs: []
  };
  const db = { lastLike: {} };
  const users = new Map([
    ['member', { name: 'member', role: 'member', likes: 9 }],
    ['target', { name: 'target', role: 'member', likes: 399 }],
    ['owner', { name: 'owner', role: 'owner', likes: 100 }]
  ]);
  const guests = new Map([['guest', { name: 'guest', role: 'guest', likes: 4 }]]);
  const app = { post(path, ...handlers) { routes.set(path, handlers); } };
  const dependencies = {
    requireAuth(req, res, next) { req.user = req.testUser || req.user || { name: 'member', role: 'member' }; return next(); },
    requireAdmin(req, res, next) { req.user = req.testUser || req.user || { name: 'member', role: 'member' }; return next(); },
    hasPermission: () => state.permission,
    accountKey: value => String(value || '').trim().toLowerCase(),
    cleanName: value => String(value || '').trim(),
    denyHigherRankTarget: () => state.denyTarget,
    getUser: name => users.get(String(name).toLowerCase()) || null,
    getGuest: name => guests.get(String(name).toLowerCase()) || null,
    isOwnerName: name => name === 'owner',
    isOwner: user => state.owner || user?.role === 'owner',
    keyName: value => String(value || '').trim().toLowerCase(),
    db,
    async withChatPersistenceTransaction(callback) { state.transactions++; return callback(); },
    async saveAsync() {
      state.saves++;
      if (state.failSave) throw new Error('disk unavailable');
    },
    displayName: name => 'Display ' + name,
    profile: () => ({ notificationsOpen: state.notificationsOpen }),
    async notify(name, item) { state.notifications.push({ name, item }); return true; },
    emitToUser: (...args) => state.events.push(['user', ...args]),
    io: { emit: (...args) => state.events.push(['io', ...args]) },
    level: likes => Math.max(1, Math.floor(likes / 100) + 1),
    now: () => state.now,
    logger: { error: (...args) => state.logs.push(args) },
    ...overrides
  };
  registerLikeRoutes(app, dependencies);

  async function call(path, { body = {}, user } = {}) {
    const handlers = routes.get(path);
    assert.ok(handlers, 'route should be registered: ' + path);
    const result = { statusCode: 200, body: null };
    const res = {
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = value; return this; }
    };
    const req = { body, testUser: user };
    let index = 0;
    const next = async () => {
      const handler = handlers[index++];
      if (handler) return handler(req, res, next);
    };
    await next();
    return result;
  }
  return { routes, state, db, users, guests, call };
}

test('registers the like, admin grant, and admin reset endpoints', () => {
  const h = harness();
  assert.deepEqual([...h.routes.keys()], ['/api/like', '/api/admin/grant-like', '/api/admin/reset-likes']);
});

test('member likes increment and notify at the 400-like unlock threshold', async () => {
  const h = harness();
  const result = await h.call('/api/like', { body: { to: 'target' } });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.likes, 400);
  assert.equal(h.users.get('target').likes, 400);
  assert.equal(h.state.saves, 1);
  assert.equal(h.state.notifications.length, 2);
  assert.equal(h.state.notifications[0].item.type, 'like-received');
  assert.equal(h.state.notifications[1].item.type, 'unlock');
  assert.equal(h.state.events.at(-1)[1], 'likes-changed');
});

test('member likes enforce the ten-second rate limit and owners can bypass it', async () => {
  const h = harness();
  h.db.lastLike[JSON.stringify(['member', 'target'])] = 15000;
  const limited = await h.call('/api/like', { body: { to: 'target' } });
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.body.remaining, 5);
  const owner = await h.call('/api/like', { user: { name: 'owner', role: 'owner' }, body: { to: 'target' } });
  assert.equal(owner.statusCode, 200);
});

test('like rate-limit keys remain distinct when account names contain the old delimiter', async () => {
  const h = harness();
  h.users.set('c', { name: 'c', role: 'member', likes: 0 });
  h.users.set('b::c', { name: 'b::c', role: 'member', likes: 0 });

  const first = await h.call('/api/like', {
    user: { name: 'a::b', role: 'member' },
    body: { to: 'c' }
  });
  const second = await h.call('/api/like', {
    user: { name: 'a', role: 'member' },
    body: { to: 'b::c' }
  });

  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.equal(Object.keys(h.db.lastLike).length, 2);
});

test('member like rejects invalid recipients and respects closed notification preferences', async () => {
  const h = harness();
  assert.equal((await h.call('/api/like', { body: {} })).statusCode, 400);
  assert.equal((await h.call('/api/like', { body: { to: 'missing' } })).statusCode, 404);
  h.state.notificationsOpen = false;
  const result = await h.call('/api/like', { body: { to: 'guest' } });
  assert.equal(result.statusCode, 200);
  assert.equal(h.guests.get('guest').likes, 5);
  assert.equal(h.state.notifications.length, 0);
  assert.equal(h.state.events.length, 1);
});

test('failed member-like persistence restores both likes and last-like timestamp', async () => {
  const h = harness();
  const previousLikes = h.users.get('target').likes;
  h.state.failSave = true;
  const result = await h.call('/api/like', { body: { to: 'target' } });
  assert.equal(result.statusCode, 500);
  assert.equal(h.users.get('target').likes, previousLikes);
  assert.equal(h.db.lastLike[JSON.stringify(['member', 'target'])], undefined);
  assert.equal(h.state.events.length, 0);
});

test('admin grants are bounded, protect owner targets, and notify only after commit', async () => {
  const h = harness();
  const result = await h.call('/api/admin/grant-like', { body: { name: 'target', amount: 999999 } });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.amount, 100000);
  assert.equal(h.users.get('target').likes, 100399);
  assert.equal(h.state.events[0][1], 'likes-changed');
  assert.equal(h.state.notifications.length, 1);

  const protectedTarget = await h.call('/api/admin/grant-like', { body: { name: 'owner', amount: 1 } });
  assert.equal(protectedTarget.statusCode, 403);
});

test('admin grant and reset restore counts when durable persistence fails', async () => {
  const grant = harness(); grant.state.failSave = true;
  assert.equal((await grant.call('/api/admin/grant-like', { body: { name: 'target', amount: 2 } })).statusCode, 500);
  assert.equal(grant.users.get('target').likes, 399);

  const reset = harness(); reset.state.failSave = true;
  assert.equal((await reset.call('/api/admin/reset-likes', { body: { name: 'target' } })).statusCode, 500);
  assert.equal(reset.users.get('target').likes, 399);
});

test('reset requires explicit permission and protects owner accounts', async () => {
  const h = harness(); h.state.permission = false;
  assert.equal((await h.call('/api/admin/reset-likes', { body: { name: 'target' } })).statusCode, 403);
  h.state.permission = true;
  assert.equal((await h.call('/api/admin/reset-likes', { body: { name: 'owner' } })).statusCode, 403);
  assert.equal((await h.call('/api/admin/reset-likes', { body: { name: 'target' } })).statusCode, 200);
});


test('admin like grants require the dedicated grant_likes permission', async () => {
  const h = harness();
  h.state.permission = false;
  const before = h.users.get('target').likes;
  const result = await h.call('/api/admin/grant-like', { body: { name: 'target', amount: 10 } });
  assert.equal(result.statusCode, 403);
  assert.equal(h.users.get('target').likes, before);
  assert.equal(h.state.saves, 0);
  assert.equal(h.state.events.length, 0);
  assert.equal(h.state.notifications.length, 0);
});
