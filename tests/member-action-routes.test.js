'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMemberActionRoutes } = require('../lib/admin/member-action-routes');

test('member-card action route is registered once behind the audited admin middleware', () => {
  const routes = [];
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const noop = () => {};
  const deps = {
    requireAdmin: noop, accountKey: String, keyName: String, hasPermission: () => true,
    getUser: () => null, getGuest: () => null, isOwnerName: () => false, isOwner: () => false,
    notifyOwnerProtectedAttempt: noop, denyHigherRankTarget: () => false,
    emitToUser: noop, removeFromChat: noop, withChatPersistenceTransaction: async fn => fn(),
    db: { globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {}, profiles: {} },
    io: { sockets: { sockets: new Map() }, emit: noop }, socketUsers: new Map(),
    socketClientIp: () => '', saveAsync: async () => {}, profile: () => ({}),
    level: () => 1, notify: async () => {}, displayName: String, roleOf: () => 'member',
    emitState: noop, crypto: require('node:crypto'), cleanName: String,
    denyBadgeForRank: () => false, socketBySession: () => null,
    removeSessionFromRoomRuntime: noop
  };
  registerMemberActionRoutes(app, deps);
  assert.equal(routes.length, 2);
  assert.equal(routes[0].path, '/api/admin/member-action');
  assert.equal(routes[1].path, '/api/admin/global-unban');
  assert.equal(routes[0].handlers[0], noop);
  assert.equal(typeof routes[0].handlers.at(-1), 'function');
});


test('member action resolves its permission once before executing the authorized action', async () => {
  const routes = [];
  const target = { name: 'member', likes: 0 };
  const permissionChecks = [];
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const noop = () => {};
  const deps = {
    requireAdmin: noop, accountKey: String, keyName: value => String(value).toLowerCase(),
    hasPermission: (_actor, permission) => { permissionChecks.push(permission); return true; },
    getUser: () => target, getGuest: () => null, isOwnerName: () => false, isOwner: () => false,
    notifyOwnerProtectedAttempt: noop, denyHigherRankTarget: () => false,
    emitToUser: noop, removeFromChat: noop, withChatPersistenceTransaction: async fn => fn(),
    db: { globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {}, profiles: {} },
    io: { sockets: { sockets: new Map() }, emit: noop }, socketUsers: new Map(),
    socketClientIp: () => '', saveAsync: async () => {}, profile: () => ({ notificationsOpen: false }),
    level: () => 1, notify: async () => {}, displayName: String, roleOf: () => 'member',
    emitState: noop, crypto: require('node:crypto'), cleanName: String,
    denyBadgeForRank: () => false, socketBySession: () => null,
    removeSessionFromRoomRuntime: noop
  };
  registerMemberActionRoutes(app, deps);
  const route = routes[0];
  const result = { statusCode: 200, body: null };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(body) { result.body = body; return this; }
  };
  await route.handlers.at(-1)({ user: { name: 'admin' }, body: { name: 'member', action: 'grant-like', amount: 2 } }, res);

  assert.equal(result.statusCode, 200);
  assert.equal(target.likes, 2);
  assert.deepEqual(permissionChecks, ['grant_likes']);
});


function globalUnbanHarness({ allowed = true, failSave = false, denyTarget = false, owner = false } = {}) {
  const routes = [];
  const db = {
    globalBans: { member: { name: 'member', until: 123 } },
    globalIpBans: { '192.0.2.1': { ip: '192.0.2.1', name: 'member', until: 123 } }
  };
  const state = { saves: 0, transactions: 0 };
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const noop = () => {};
  registerMemberActionRoutes(app, {
    requireAdmin: noop, accountKey: String, keyName: value => String(value || '').trim().toLowerCase(),
    hasPermission: () => allowed,
    getUser: () => null, getGuest: () => null, isOwnerName: () => false, isOwner: () => owner,
    notifyOwnerProtectedAttempt: noop, denyHigherRankTarget: (_actor, _name, res) => { if (!denyTarget) return false; res.status(403).json({ error: 'higher rank protected' }); return true; },
    emitToUser: noop, removeFromChat: noop,
    withChatPersistenceTransaction: async fn => { state.transactions++; return fn(); },
    db, io: { sockets: { sockets: new Map() }, emit: noop }, socketUsers: new Map(),
    socketClientIp: () => '', saveAsync: async () => { state.saves++; if (failSave) throw new Error('save failed'); },
    profile: () => ({}), level: () => 1, notify: async () => {}, displayName: String,
    roleOf: () => 'member', emitState: noop, crypto: require('node:crypto'), cleanName: String,
    denyBadgeForRank: () => false, socketBySession: () => null, removeSessionFromRoomRuntime: noop,
    normalizeIp: value => require('../lib/client-ip').normalizeIp(value),
    logger: { error: noop }
  });
  const route = routes.find(item => item.path === '/api/admin/global-unban');
  async function invoke(body, user = { name: 'admin' }) {
    const result = { statusCode: 200, body: null };
    const res = {
      status(code) { result.statusCode = code; return this; },
      json(payload) { result.body = payload; return this; }
    };
    await route.handlers.at(-1)({ user, body }, res);
    return result;
  }
  return { db, state, invoke };
}

test('global unban removes only the selected IP ban and keeps the associated name ban', async () => {
  const h = globalUnbanHarness();
  const result = await h.invoke({ name: 'member', ip: '::ffff:192.0.2.1' });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body, { ok: true, kind: 'ip', removed: true });
  assert.equal(Object.hasOwn(h.db.globalIpBans, '192.0.2.1'), false);
  assert.equal(Object.hasOwn(h.db.globalBans, 'member'), true);
  assert.equal(h.state.saves, 1);
  assert.equal(h.state.transactions, 1);
});

test('global unban removes only the selected name ban when no IP is supplied', async () => {
  const h = globalUnbanHarness();
  const result = await h.invoke({ name: ' MEMBER ' });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body, { ok: true, kind: 'name', removed: true });
  assert.equal(Object.hasOwn(h.db.globalBans, 'member'), false);
  assert.equal(Object.hasOwn(h.db.globalIpBans, '192.0.2.1'), true);
});

test('global unban rejects missing or malformed targets and requires global-ban permission', async () => {
  const h = globalUnbanHarness({ allowed: false });
  assert.equal((await h.invoke({ name: 'member' })).statusCode, 403);
  assert.equal(h.state.saves, 0);
  const allowed = globalUnbanHarness();
  assert.equal((await allowed.invoke({ name: '', ip: '' })).statusCode, 400);
  assert.equal((await allowed.invoke({ name: 'member', ip: 'not-an-ip' })).statusCode, 400);
  assert.equal(allowed.state.saves, 0);
});

test('global unban restores the original IP ban map when persistence fails', async () => {
  const h = globalUnbanHarness({ failSave: true });
  const original = h.db.globalIpBans;
  const result = await h.invoke({ name: 'member', ip: '192.0.2.1' });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.globalIpBans, original);
  assert.equal(Object.hasOwn(h.db.globalIpBans, '192.0.2.1'), true);
});


test('global unban respects higher-rank protection and limits orphan IP cleanup to the owner', async () => {
  const protectedTarget = globalUnbanHarness({ denyTarget: true });
  const denied = await protectedTarget.invoke({ name: 'member', ip: '192.0.2.1' });
  assert.equal(denied.statusCode, 403);
  assert.equal(protectedTarget.state.saves, 0);
  assert.equal(Object.hasOwn(protectedTarget.db.globalIpBans, '192.0.2.1'), true);

  const nonOwner = globalUnbanHarness();
  assert.equal((await nonOwner.invoke({ ip: '192.0.2.1' })).statusCode, 403);
  assert.equal(nonOwner.state.saves, 0);

  const owner = globalUnbanHarness({ owner: true });
  assert.equal((await owner.invoke({ ip: '192.0.2.1' }, { name: 'owner' })).statusCode, 200);
});
