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
