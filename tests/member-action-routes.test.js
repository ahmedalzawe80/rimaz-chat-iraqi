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
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, '/api/admin/member-action');
  assert.equal(routes[0].handlers[0], noop);
  assert.equal(typeof routes[0].handlers.at(-1), 'function');
});
