'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerRankPermissionRoutes } = require('../lib/admin/rank-permission-routes');

function harness(overrides = {}) {
  const routes = new Map();
  const state = { allowed: true, ownPermissions: ['kick_room'], revokeDuringQueue: false, saves: 0, transactions: 0, events: [], logs: [] };
  const db = {
    rankDefinitions: [{ id: 'admin-full', name: 'مدير', permissions: ['kick_room'] }],
    accountPermissions: {}
  };
  const users = { member: { name: 'member' }, 'site-owner': { name: 'site-owner' } };
  const app = {
    get(path, ...handlers) { routes.set('GET ' + path, handlers); },
    put(path, ...handlers) { routes.set('PUT ' + path, handlers); }
  };
  const rankDefinition = id => db.rankDefinitions.find(rank => rank.id === id) || null;
  registerRankPermissionRoutes(app, {
    requireAdmin: (_req, _res, next) => next(),
    isOwner: user => user?.owner === true,
    isOwnerName: name => name === 'site-owner',
    hasPermission: (_user, permission) => permission === 'permission_manage' && state.allowed,
    effectivePermissionsForUser: () => new Set(state.ownPermissions),
    RANK_PERMISSION_PROFILES: ['admin-full', 'crown-gold'],
    rankDefinition,
    PERMISSION_CATALOG: { kick_room: {}, ban_room: {} },
    DEFAULT_RANK_PERMISSIONS: { 'admin-full': ['kick_room'] },
    ALL_PERMISSION_KEYS: ['kick_room', 'ban_room'],
    db,
    getUser: name => users[name] || null,
    profile: () => ({ rank: 'admin-full' }),
    keyName: name => String(name).toLowerCase(),
    accountKey: name => String(name).toLowerCase(),
    isOwnerName: name => name === 'site-owner',
    withChatPersistenceTransaction: async callback => { state.transactions++; if (state.revokeDuringQueue) { state.allowed = false; state.ownPermissions = []; } return callback(); },
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk unavailable'); },
    io: { emit: (...args) => state.events.push(args) },
    logger: { error: (...args) => state.logs.push(args) },
    ...overrides
  });

  async function invoke(method, path, { user = {}, body = {}, params = {} } = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route should be registered');
    const req = { user, body, params };
    const result = { statusCode: 200, body: null };
    const res = {
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = value; return this; }
    };
    await handlers[handlers.length - 1](req, res);
    return result;
  }
  return { invoke, state, db };
}

test('rank permission reads require owner or exact permission_manage', async () => {
  const h = harness();
  assert.equal((await h.invoke('GET', '/api/admin/permissions')).statusCode, 200);
  h.state.allowed = false;
  assert.equal((await h.invoke('GET', '/api/admin/permissions')).statusCode, 403);
  assert.equal((await h.invoke('GET', '/api/admin/permissions', { user: { owner: true } })).statusCode, 200);
});

test('rank permission read includes only the configured rank visual metadata', async () => {
  const h = harness();
  h.db.rankDefinitions[0].icon = '👑';
  h.db.rankDefinitions[0].level = 100;
  const result = await h.invoke('GET', '/api/admin/permissions');
  assert.deepEqual(result.body.rankDefinitions, [
    { id: 'admin-full', name: 'مدير', icon: '👑', level: 100, artUrl: '' },
    { id: 'crown-gold', name: 'crown-gold', icon: '★', level: 0, artUrl: '' }
  ]);
});

test('rank permission update rejects a null request body without throwing', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/permissions', { body: null });
  assert.equal(result.statusCode, 400);
  assert.equal(h.state.saves, 0);
  assert.equal(h.state.events.length, 0);
});

test('rank permission updates reject unknown ranks, unknown keys and privilege escalation', async () => {
  const h = harness();
  assert.equal((await h.invoke('PUT', '/api/admin/permissions', { body: { rank: 'admin', permissions: [] } })).statusCode, 400);
  assert.equal((await h.invoke('PUT', '/api/admin/permissions', { body: { rank: 'admin-full', permissions: ['unknown'] } })).statusCode, 400);
  assert.equal((await h.invoke('PUT', '/api/admin/permissions', { body: { rank: 'admin-full', permissions: ['ban_room'] } })).statusCode, 403);
  const result = await h.invoke('PUT', '/api/admin/permissions', { user: { owner: true }, body: { rank: 'admin-full', permissions: ['ban_room', 'ban_room'] } });
  assert.deepEqual(result.body.permissions, ['ban_room']);
  assert.deepEqual(h.state.events[0], ['permissions-updated', { rank: 'admin-full' }]);
});

test('rank and account permission writes revalidate delegated authority after waiting in the persistence queue', async () => {
  const rank = harness();
  const originalRankPermissions = [...rank.db.rankDefinitions[0].permissions];
  rank.state.revokeDuringQueue = true;
  const rankResult = await rank.invoke('PUT', '/api/admin/permissions', {
    user: { name: 'member' },
    body: { rank: 'admin-full', permissions: ['kick_room'] }
  });
  assert.equal(rankResult.statusCode, 403);
  assert.deepEqual(rank.db.rankDefinitions[0].permissions, originalRankPermissions);
  assert.equal(rank.state.saves, 0);
  assert.equal(rank.state.events.length, 0);

  const account = harness();
  const originalAccountMap = account.db.accountPermissions;
  account.state.revokeDuringQueue = true;
  const accountResult = await account.invoke('PUT', '/api/admin/account-permissions/:name', {
    user: { name: 'member' },
    params: { name: 'member' },
    body: { permissions: ['kick_room'] }
  });
  assert.equal(accountResult.statusCode, 403);
  assert.equal(account.db.accountPermissions, originalAccountMap);
  assert.equal(account.state.saves, 0);
  assert.equal(account.state.events.length, 0);
});

test('account permissions protect the owner and allow exact overrides or inheritance reset', async () => {
  const h = harness();
  assert.equal((await h.invoke('GET', '/api/admin/account-permissions/:name', { params: { name: 'site-owner' } })).statusCode, 403);
  const saved = await h.invoke('PUT', '/api/admin/account-permissions/:name', { params: { name: 'member' }, body: { permissions: ['kick_room', 'kick_room'] } });
  assert.deepEqual(saved.body.permissions, ['kick_room']);
  assert.deepEqual(h.db.accountPermissions.member, ['kick_room']);
  const reset = await h.invoke('PUT', '/api/admin/account-permissions/:name', { params: { name: 'member' }, body: { inherit: true } });
  assert.equal(reset.body.customized, false);
  assert.equal(Object.hasOwn(h.db.accountPermissions, 'member'), false);
});

test('failed account permission persistence restores the original map and emits no event', async () => {
  const h = harness();
  const previous = h.db.accountPermissions;
  h.state.failSave = true;
  const result = await h.invoke('PUT', '/api/admin/account-permissions/:name', { params: { name: 'member' }, body: { permissions: ['kick_room'] } });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.accountPermissions, previous);
  assert.equal(h.state.events.length, 0);
  assert.equal(h.state.logs.length, 1);
});
