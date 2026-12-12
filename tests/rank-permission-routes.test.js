'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerRankPermissionRoutes } = require('../lib/admin/rank-permission-routes');

function harness(overrides = {}) {
  const { db: dbOverrides = {}, ...routeOverrides } = overrides;
  const routes = new Map();
  const state = { allowed: true, ownPermissions: ['kick_room'], revokeDuringQueue: false, higherRankTarget: false, becomeHigherRankOnQueue: !!routeOverrides.becomeHigherRankOnQueue, saves: 0, transactions: 0, emitStateCalls: 0, events: [], logs: [] };
  const db = {
    rankDefinitions: [{ id: 'admin-full', name: 'مدير', permissions: ['kick_room'] }],
    accountPermissions: {},
    profiles: {}, subscriptionPlans: [], subscriptions: [], rankAudit: [],
    ...dbOverrides
  };
  const users = { member: { name: 'member' }, 'site-owner': { name: 'site-owner' } };
  const app = {
    get(path, ...handlers) { routes.set('GET ' + path, handlers); },
    put(path, ...handlers) { routes.set('PUT ' + path, handlers); },
    post(path, ...handlers) { routes.set('POST ' + path, handlers); },
    delete(path, ...handlers) { routes.set('DELETE ' + path, handlers); }
  };
  const rankDefinition = id => db.rankDefinitions.find(rank => rank.id === id) || null;
  registerRankPermissionRoutes(app, {
    requireAdmin: (_req, _res, next) => next(),
    isOwner: user => user?.owner === true,
    isOwnerName: name => name === 'site-owner',
    hasPermission: (_user, permission) => permission === 'permission_manage' && state.allowed,
    effectivePermissionsForUser: () => new Set(state.ownPermissions),
    higherRankTargetError: () => state.higherRankTarget,
    RANK_PERMISSION_PROFILES: ['admin-full', 'crown-gold'],
    getRankIds: () => db.rankDefinitions.map(rank => rank.id),
    rankDefinition,
    PERMISSION_CATALOG: { kick_room: {}, ban_room: {}, room_access_restricted: 'الدخول إلى الغرف الممتلئة والمغلقة', nickname_change: 'تغيير النك', profile_edit: 'تغيير النكات', member_nicknames_view: 'كشف النكات', member_points_manage: 'تعديل نقاط الأعضاء', member_banner_manage: 'إدارة بنر عضو محدد من بطاقة العضو', member_nicknames_log_clear: 'مسح سجل كشف الأسماء' },
    DEFAULT_RANK_PERMISSIONS: { 'admin-full': ['kick_room'] },
    DEFAULT_RANK_QUOTAS: { kickDaily: 1000, announcementsDaily: 1000, fixedRooms: 1000, giftsDaily: 1000 },
    crypto: { randomBytes: () => Buffer.from('0123456789abcdef', 'hex') },
    ALL_PERMISSION_KEYS: ['kick_room', 'ban_room', 'room_access_restricted', 'nickname_change', 'profile_edit', 'member_nicknames_view', 'member_points_manage', 'member_nicknames_log_clear', 'member_banner_manage'],
    db,
    getUser: name => users[name] || null,
    profile: () => ({ rank: 'admin-full' }),
    keyName: name => String(name).toLowerCase(),
    accountKey: name => String(name).toLowerCase(),
    isOwnerName: name => name === 'site-owner',
    withChatPersistenceTransaction: async callback => { state.transactions++; if (state.revokeDuringQueue) { state.allowed = false; state.ownPermissions = []; } if (state.becomeHigherRankOnQueue) state.higherRankTarget = true; return callback(); },
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk unavailable'); },
    emitState: () => { state.emitStateCalls++; },
    io: { emit: (...args) => state.events.push(args) },
    logger: { error: (...args) => state.logs.push(args) },
    ...routeOverrides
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


test('custom ranks can be created and included in the permission catalog', async () => {
  const h = harness();
  const created = await h.invoke('POST', '/api/admin/ranks', {
    user: { owner: true },
    body: {
      name: 'chatmaster', level: 9999, icon: '👑',
      permissions: ['kick_room'],
      quotas: { kickDaily: 25, announcementsDaily: 10, fixedRooms: 2, giftsDaily: 5 }
    }
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.body.rank.id, 'custom-0123456789abcdef');
  assert.deepEqual(created.body.rank.permissions, ['kick_room']);
  assert.deepEqual(created.body.rank.quotas, { kickDaily: 25, announcementsDaily: 10, fixedRooms: 2, giftsDaily: 5 });
  const permissions = await h.invoke('GET', '/api/admin/permissions', { user: { owner: true } });
  assert.ok(permissions.body.rankIds.includes(created.body.rank.id));
  assert.deepEqual(permissions.body.ranks[created.body.rank.id], ['kick_room']);
});

test('custom rank deletion requires a replacement and migrates live member, plan and subscription links', async () => {
  const custom = { id: 'custom-chatmaster', name: 'chatmaster', level: 9999, icon: '👑', permissions: ['kick_room'] };
  const h = harness({
    db: {
      rankDefinitions: [{ id: 'admin-full', name: 'مدير', permissions: [] }, custom],
      profiles: { Alice: { rank: custom.id, rankUntil: 123456, rankSubscriptionId: 'sub-1', rankGrantedName: custom.name } },
      subscriptionPlans: [{ id: 'plan-1', name: 'Custom plan', rankId: custom.id }],
      subscriptions: [{ id: 'sub-1', name: 'Alice', status: 'active', rankId: custom.id, rankName: custom.name, history: [{ rankId: custom.id }] }],
      virtualAccounts: [{ id: 'virtual-1', name: 'Helper', rankId: custom.id }],
      rankAudit: [{ member: 'Alice', rank: custom.id, rankName: custom.name }]
    }
  });
  const missingReplacement = await h.invoke('DELETE', '/api/admin/ranks/:id', {
    user: { owner: true }, params: { id: custom.id }, body: {}
  });
  assert.equal(missingReplacement.statusCode, 400);
  const deleted = await h.invoke('DELETE', '/api/admin/ranks/:id', {
    user: { owner: true }, params: { id: custom.id }, body: { replacementRankId: 'admin-full' }
  });
  assert.equal(deleted.statusCode, 200);
  assert.equal(h.db.rankDefinitions.some(rank => rank.id === custom.id), false);
  assert.equal(h.db.profiles.Alice.rank, 'admin-full');
  assert.equal(h.db.profiles.Alice.rankUntil, 123456);
  assert.equal(h.db.profiles.Alice.rankSubscriptionId, 'sub-1');
  assert.equal(h.db.subscriptionPlans[0].rankId, 'admin-full');
  assert.equal(h.db.subscriptions[0].rankId, 'admin-full');
  assert.equal(h.db.virtualAccounts[0].rankId, 'admin-full');
  assert.equal(h.db.subscriptions[0].history[0].rankId, custom.id, 'historical records remain unchanged');
  assert.equal(h.db.rankAudit[0].rank, custom.id, 'rank audit history remains unchanged');
});

test('failed custom rank deletion restores rank, member and subscription references', async () => {
  const custom = { id: 'custom-chatmaster', name: 'chatmaster', level: 9999, permissions: [] };
  const h = harness({
    db: {
      rankDefinitions: [{ id: 'admin-full', name: 'مدير', permissions: [] }, custom],
      profiles: { Alice: { rank: custom.id, rankUntil: 999 } },
      subscriptionPlans: [{ id: 'plan-1', rankId: custom.id }],
      subscriptions: [{ id: 'sub-1', name: 'Alice', status: 'active', rankId: custom.id }]
    }
  });
  h.state.failSave = true;
  const result = await h.invoke('DELETE', '/api/admin/ranks/:id', {
    user: { owner: true }, params: { id: custom.id }, body: { replacementRankId: 'admin-full' }
  });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.rankDefinitions.some(rank => rank.id === custom.id), true);
  assert.equal(h.db.profiles.Alice.rank, custom.id);
  assert.equal(h.db.subscriptionPlans[0].rankId, custom.id);
  assert.equal(h.db.subscriptions[0].rankId, custom.id);
});

test('rank metadata can only be edited by the owner and persists name, order and icon', async () => {
  const h = harness();
  const denied = await h.invoke('PUT', '/api/admin/ranks/:id', {
    user: { name: 'member' }, params: { id: 'admin-full' },
    body: { name: 'مدير عام', level: 9999, icon: '👑' }
  });
  assert.equal(denied.statusCode, 403);
  assert.equal(h.db.rankDefinitions[0].name, 'مدير');
  const saved = await h.invoke('PUT', '/api/admin/ranks/:id', {
    user: { owner: true }, params: { id: 'admin-full' },
    body: { name: 'مدير عام', level: 9999, icon: '👑' }
  });
  assert.equal(saved.statusCode, 200);
  assert.deepEqual(saved.body.rank, { id: 'admin-full', name: 'مدير عام', level: 9999, icon: '👑' });
  assert.deepEqual(
    { name: h.db.rankDefinitions[0].name, level: h.db.rankDefinitions[0].level, icon: h.db.rankDefinitions[0].icon },
    { name: 'مدير عام', level: 9999, icon: '👑' }
  );
  assert.equal(h.state.saves, 1);
  assert.equal(h.state.emitStateCalls, 1);
  assert.deepEqual(h.state.events, [
    ['rank-definitions-updated', { rank: 'admin-full' }],
    ['permissions-updated', { rank: 'admin-full' }]
  ]);
});

test('rank metadata rejects unknown ranks and invalid name, order or icon values', async () => {
  const h = harness();
  const owner = { owner: true };
  const cases = [
    [{ id: 'custom-rank' }, { name: 'رتبة', level: 100, icon: '★' }],
    [{ id: 'admin-full' }, { name: '', level: 100, icon: '★' }],
    [{ id: 'admin-full' }, { name: 'رتبة', level: 10000, icon: '★' }],
    [{ id: 'admin-full' }, { name: 'رتبة', level: 100, icon: '★'.repeat(17) }],
    [{ id: 'admin-full' }, { name: 'رتبة\nمخفية', level: 100, icon: '★' }],
    [{ id: 'admin-full' }, { name: 'رتبة', level: 100, icon: '★\u0000' }]
  ];
  for (const [params, body] of cases) {
    const result = await h.invoke('PUT', '/api/admin/ranks/:id', { user: owner, params, body });
    assert.ok([400, 404].includes(result.statusCode));
  }
  assert.equal(h.state.saves, 0);
  assert.equal(h.state.events.length, 0);
});

test('failed rank metadata persistence restores all previous fields and emits no update', async () => {
  const h = harness();
  const definition = h.db.rankDefinitions[0];
  const previous = { name: definition.name, level: definition.level, icon: definition.icon };
  h.state.failSave = true;
  const result = await h.invoke('PUT', '/api/admin/ranks/:id', {
    user: { owner: true }, params: { id: 'admin-full' },
    body: { name: 'مدير جديد', level: 9999, icon: '👑' }
  });
  assert.equal(result.statusCode, 500);
  assert.deepEqual({ name: definition.name, level: definition.level, icon: definition.icon }, previous);
  assert.equal(h.state.events.length, 0);
  assert.equal(h.state.emitStateCalls, 0);
  assert.equal(h.state.logs.length, 1);
});

test('rank permission reads require owner or exact permission_manage', async () => {
  const h = harness();
  assert.equal((await h.invoke('GET', '/api/admin/permissions')).statusCode, 200);
  h.state.allowed = false;
  assert.equal((await h.invoke('GET', '/api/admin/permissions')).statusCode, 403);
  assert.equal((await h.invoke('GET', '/api/admin/permissions', { user: { owner: true } })).statusCode, 200);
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

test('delegated account permission changes reject a member who becomes higher-ranked while queued', async () => {
  const h = harness({ becomeHigherRankOnQueue: true });
  const result = await h.invoke('PUT', '/api/admin/account-permissions/:name', {
    user: { name: 'manager' },
    params: { name: 'member' },
    body: { permissions: ['kick_room'] }
  });
  assert.equal(result.statusCode, 403);
  assert.deepEqual(h.db.accountPermissions, {});
  assert.equal(h.state.saves, 0);
  assert.deepEqual(h.state.events, []);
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


test('rank permission updates reject malformed permission collections without clearing saved access', async () => {
  for (const permissions of [undefined, null, 'kick_room', { kick_room: true }]) {
    const h = harness();
    const original = [...h.db.rankDefinitions[0].permissions];
    const body = { rank: 'admin-full' };
    if (permissions !== undefined) body.permissions = permissions;
    const result = await h.invoke('PUT', '/api/admin/permissions', { user: { owner: true }, body });
    assert.equal(result.statusCode, 400);
    assert.deepEqual(h.db.rankDefinitions[0].permissions, original);
    assert.equal(h.state.saves, 0);
    assert.equal(h.state.events.length, 0);
  }
});

test('account permission updates reject malformed permission collections without replacing overrides', async () => {
  for (const permissions of [undefined, null, 'kick_room', { kick_room: true }]) {
    const h = harness();
    h.db.accountPermissions.member = ['ban_room'];
    const original = [...h.db.accountPermissions.member];
    const body = {};
    if (permissions !== undefined) body.permissions = permissions;
    const result = await h.invoke('PUT', '/api/admin/account-permissions/:name', {
      user: { owner: true }, params: { name: 'member' }, body
    });
    assert.equal(result.statusCode, 400);
    assert.deepEqual(h.db.accountPermissions.member, original);
    assert.equal(h.state.saves, 0);
    assert.equal(h.state.events.length, 0);
  }
});

test('rank numeric quotas are validated and persisted with the rank definition', async () => {
  const h = harness();
  const quotas = { kickDaily: 25, announcementsDaily: 10, fixedRooms: 2, giftsDaily: 5 };
  const saved = await h.invoke('PUT', '/api/admin/ranks/:id', { user: { owner: true }, params: { id: 'admin-full' }, body: { name: 'مدير', level: 900, icon: '👑', quotas } });
  assert.equal(saved.statusCode, 200);
  assert.deepEqual(saved.body.rank.quotas, quotas);
  assert.deepEqual(h.db.rankDefinitions[0].quotas, quotas);
  for (const invalid of [{ ...quotas, kickDaily: -1 }, { ...quotas, announcementsDaily: 1.5 }, { ...quotas, fixedRooms: 1000000 }, { kickDaily: 1, announcementsDaily: 1, giftsDaily: 1 }]) {
    const result = await h.invoke('PUT', '/api/admin/ranks/:id', { user: { owner: true }, params: { id: 'admin-full' }, body: { name: 'مدير', level: 900, icon: '👑', quotas: invalid } });
    assert.equal(result.statusCode, 400);
  }
  assert.equal(h.state.saves, 1);
});

test('failed quota update restores the previous quota configuration', async () => {
  const h = harness();
  h.db.rankDefinitions[0].quotas = { kickDaily: 1000, announcementsDaily: 1000, fixedRooms: 1000, giftsDaily: 1000 };
  h.state.failSave = true;
  const result = await h.invoke('PUT', '/api/admin/ranks/:id', { user: { owner: true }, params: { id: 'admin-full' }, body: { name: 'مدير جديد', level: 999, icon: '★', quotas: { kickDaily: 1, announcementsDaily: 2, fixedRooms: 3, giftsDaily: 4 } } });
  assert.equal(result.statusCode, 500);
  assert.deepEqual(h.db.rankDefinitions[0].quotas, { kickDaily: 1000, announcementsDaily: 1000, fixedRooms: 1000, giftsDaily: 1000 });
});

test('restricted full and locked room access is part of the permission catalog', async () => {
  const h = harness();
  const result = await h.invoke('GET', '/api/admin/permissions', { user: { owner: true } });
  assert.ok(result.body.permissionKeys.includes('room_access_restricted'));
  assert.equal(result.body.catalog.room_access_restricted, 'الدخول إلى الغرف الممتلئة والمغلقة');
  assert.equal(result.body.permissionSchemaVersion, 22);
  assert.ok(result.body.permissionKeys.includes('nickname_change'));
  assert.equal(result.body.catalog.nickname_change, 'تغيير النك');
  assert.equal(result.body.catalog.profile_edit, 'تغيير النكات');
});

test('browser-linked nickname reveal is independently assignable as a rank capability', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/permissions', {
    user: { owner: true },
    body: { rank: 'admin-full', permissions: ['kick_room', 'member_nicknames_view'] }
  });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.permissions, ['kick_room', 'member_nicknames_view']);
  assert.deepEqual(h.db.rankDefinitions[0].permissions, ['kick_room', 'member_nicknames_view']);
});


test('nickname reveal permission uses the reference label', async () => {
  const h = harness();
  const result = await h.invoke('GET', '/api/admin/permissions', { user: { owner: true } });
  assert.ok(result.body.permissionKeys.includes('member_nicknames_view'));
  assert.equal(result.body.catalog.member_nicknames_view, 'كشف النكات');
  assert.equal(result.body.permissionSchemaVersion, 22);
});

test('member points editing is independently assignable and is not coupled to panel access', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/permissions', {
    user: { owner: true },
    body: { rank: 'admin-full', permissions: ['kick_room', 'member_points_manage'] }
  });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.permissions, ['kick_room', 'member_points_manage']);
  assert.deepEqual(h.db.rankDefinitions[0].permissions, ['kick_room', 'member_points_manage']);
});

test('nickname reveal log clear permission is independently assignable', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/permissions', {
    user: { owner: true },
    body: { rank: 'admin-full', permissions: ['kick_room', 'member_nicknames_log_clear'] }
  });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.permissions, ['kick_room', 'member_nicknames_log_clear']);
  assert.deepEqual(h.db.rankDefinitions[0].permissions, ['kick_room', 'member_nicknames_log_clear']);
});

test('member banner permission is independently assignable to a rank', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/permissions', {
    user: { owner: true },
    body: { rank: 'admin-full', permissions: ['kick_room', 'member_banner_manage'] }
  });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.permissions, ['kick_room', 'member_banner_manage']);
  assert.deepEqual(h.db.rankDefinitions[0].permissions, ['kick_room', 'member_banner_manage']);
});


test('rank permission save persists permissions and all four quotas in one atomic transaction', async () => {
  const h = harness({ db: { rankDefinitions: [{
    id: 'admin-full', name: 'مدير', permissions: ['kick_room'],
    quotas: { kickDaily: 1000, announcementsDaily: 1000, fixedRooms: 1000, giftsDaily: 1000 }
  }] } });
  const result = await h.invoke('PUT', '/api/admin/permissions', {
    user: { owner: true },
    body: {
      rank: 'admin-full',
      permissions: ['ban_room', 'kick_room'],
      quotas: { kickDaily: 25, announcementsDaily: 10, fixedRooms: 2, giftsDaily: 5 }
    }
  });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(h.db.rankDefinitions[0].permissions, ['ban_room', 'kick_room']);
  assert.deepEqual(h.db.rankDefinitions[0].quotas, { kickDaily: 25, announcementsDaily: 10, fixedRooms: 2, giftsDaily: 5 });
  assert.deepEqual(result.body.quotas, h.db.rankDefinitions[0].quotas);
  assert.equal(h.state.transactions, 1);
  assert.equal(h.state.saves, 1);
  assert.deepEqual(h.state.events, [
    ['permissions-updated', { rank: 'admin-full' }],
    ['rank-definitions-updated', { rank: 'admin-full' }]
  ]);
});

test('delegated permission managers cannot change owner-only rank quotas', async () => {
  const h = harness();
  const before = structuredClone(h.db.rankDefinitions[0]);
  const result = await h.invoke('PUT', '/api/admin/permissions', {
    user: { name: 'member' },
    body: {
      rank: 'admin-full', permissions: ['kick_room'],
      quotas: { kickDaily: 1, announcementsDaily: 1, fixedRooms: 1, giftsDaily: 1 }
    }
  });
  assert.equal(result.statusCode, 403);
  assert.deepEqual(h.db.rankDefinitions[0], before);
  assert.equal(h.state.saves, 0);
});

test('invalid rank quotas reject the entire permission save without changing either field', async () => {
  for (const quotas of [
    { kickDaily: -1, announcementsDaily: 1, fixedRooms: 1, giftsDaily: 1 },
    { kickDaily: 1, announcementsDaily: 1, fixedRooms: 1 },
    { kickDaily: 1.5, announcementsDaily: 1, fixedRooms: 1, giftsDaily: 1 }
  ]) {
    const h = harness();
    const before = structuredClone(h.db.rankDefinitions[0]);
    const result = await h.invoke('PUT', '/api/admin/permissions', {
      user: { owner: true },
      body: { rank: 'admin-full', permissions: ['ban_room'], quotas }
    });
    assert.equal(result.statusCode, 400);
    assert.deepEqual(h.db.rankDefinitions[0], before);
    assert.equal(h.state.saves, 0);
  }
});

test('failed combined rank permission and quota save restores both values and update timestamp', async () => {
  const h = harness({ db: { rankDefinitions: [{
    id: 'admin-full', name: 'مدير', permissions: ['kick_room'], updatedAt: 123,
    quotas: { kickDaily: 1000, announcementsDaily: 900, fixedRooms: 8, giftsDaily: 700 }
  }] } });
  const before = structuredClone(h.db.rankDefinitions[0]);
  h.state.failSave = true;
  const result = await h.invoke('PUT', '/api/admin/permissions', {
    user: { owner: true },
    body: {
      rank: 'admin-full', permissions: ['ban_room'],
      quotas: { kickDaily: 1, announcementsDaily: 2, fixedRooms: 3, giftsDaily: 4 }
    }
  });
  assert.equal(result.statusCode, 500);
  assert.deepEqual(h.db.rankDefinitions[0], before);
  assert.equal(h.state.events.length, 0);
});
