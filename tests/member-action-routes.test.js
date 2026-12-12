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


test('member action rechecks its permission inside the persistence transaction', async () => {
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
  assert.deepEqual(permissionChecks, ['grant_likes', 'grant_likes']);
});


test('member action rejects permission revoked while queued and performs no mutation', async () => {
  const routes = [];
  const target = { name: 'member', likes: 7 };
  let checks = 0, saves = 0, events = 0;
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const noop = () => {};
  registerMemberActionRoutes(app, {
    requireAdmin: noop, accountKey: String, keyName: value => String(value).toLowerCase(),
    hasPermission: (_actor, permission) => permission === 'grant_likes' && ++checks === 1,
    getUser: () => target, getGuest: () => null, isOwnerName: () => false, isOwner: () => false,
    notifyOwnerProtectedAttempt: noop, denyHigherRankTarget: () => false,
    emitToUser: noop, removeFromChat: noop, withChatPersistenceTransaction: async fn => fn(),
    db: { globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {}, profiles: {} },
    io: { sockets: { sockets: new Map() }, emit: () => { events++; } }, socketUsers: new Map(),
    socketClientIp: () => '', saveAsync: async () => { saves++; }, profile: () => ({ notificationsOpen: false }),
    level: () => 1, notify: async () => {}, displayName: String, roleOf: () => 'member',
    emitState: noop, crypto: require('node:crypto'), cleanName: String,
    denyBadgeForRank: () => false, socketBySession: () => null,
    removeSessionFromRoomRuntime: noop
  });
  const result = { statusCode: 200, body: null };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(body) { result.body = body; return this; }
  };
  await routes[0].handlers.at(-1)({
    user: { name: 'admin' }, body: { name: 'member', action: 'grant-like', amount: 5 }
  }, res);
  assert.equal(result.statusCode, 403);
  assert.equal(checks, 2);
  assert.equal(target.likes, 7);
  assert.equal(saves, 0);
  assert.equal(events, 0);
});

test('daily chat-kick quota is checked before removing a member from the chat', async () => {
  const routes = []; let saves = 0, removals = 0;
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const noop = () => {};
  registerMemberActionRoutes(app, {
    requireAdmin: noop, accountKey: value => String(value || '').toLowerCase(), keyName: value => String(value || '').toLowerCase(), hasPermission: () => true,
    getUser: () => ({ name: 'member' }), getGuest: () => null, isOwnerName: () => false, isOwner: () => false,
    notifyOwnerProtectedAttempt: noop, denyHigherRankTarget: () => false, emitToUser: noop, removeFromChat: () => { removals++; },
    withChatPersistenceTransaction: async fn => fn(), db: { globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {}, profiles: {} },
    io: { sockets: { sockets: new Map() }, emit: noop }, socketUsers: new Map(), socketClientIp: () => '',
    saveAsync: async () => { saves++; }, profile: () => ({}), level: () => 1, notify: async () => {}, displayName: String, roleOf: () => 'member',
    emitState: noop, crypto: require('node:crypto'), cleanName: String, denyBadgeForRank: () => false, socketBySession: () => null, removeSessionFromRoomRuntime: noop,
    consumeDailyRankQuota: () => ({ ok: false, quotaExceeded: true, limit: 2, used: 2 })
  });
  const result = { statusCode: 200, body: null };
  const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
  await routes[0].handlers.at(-1)({ user: { name: 'admin' }, body: { name: 'member', action: 'global-kick' } }, res);
  assert.equal(result.statusCode, 429);
  assert.equal(saves, 0);
  assert.equal(removals, 0);
});

test('failed daily chat-kick quota persistence rolls back and does not remove the member', async () => {
  const routes = []; let rollbacks = 0, removals = 0;
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const noop = () => {};
  registerMemberActionRoutes(app, {
    requireAdmin: noop, accountKey: value => String(value || '').toLowerCase(), keyName: value => String(value || '').toLowerCase(), hasPermission: () => true,
    getUser: () => ({ name: 'member' }), getGuest: () => null, isOwnerName: () => false, isOwner: () => false,
    notifyOwnerProtectedAttempt: noop, denyHigherRankTarget: () => false, emitToUser: noop, removeFromChat: () => { removals++; },
    withChatPersistenceTransaction: async fn => fn(), db: { globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {}, profiles: {} },
    io: { sockets: { sockets: new Map() }, emit: noop }, socketUsers: new Map(), socketClientIp: () => '',
    saveAsync: async () => { throw new Error('disk unavailable'); }, profile: () => ({}), level: () => 1, notify: async () => {}, displayName: String, roleOf: () => 'member',
    emitState: noop, crypto: require('node:crypto'), cleanName: String, denyBadgeForRank: () => false, socketBySession: () => null, removeSessionFromRoomRuntime: noop,
    consumeDailyRankQuota: () => ({ ok: true, rollback() { rollbacks++; } })
  });
  const result = { statusCode: 200, body: null };
  const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
  await routes[0].handlers.at(-1)({ user: { name: 'admin' }, body: { name: 'member', action: 'global-kick' } }, res);
  assert.equal(result.statusCode, 500);
  assert.equal(rollbacks, 1);
  assert.equal(removals, 0);
});
test('member-card gift quota rejection does not leave a newly-created profile', async () => {
  const routes = []; const db = { globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {}, profiles: {}, giftCatalog: [{ id: 'gift-1', name: 'هدية', icon: '🎁' }], vipGiftCatalog: {} };
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } }; const noop = () => {};
  registerMemberActionRoutes(app, {
    requireAdmin: noop, accountKey: value => String(value || '').toLowerCase(), keyName: value => String(value || '').toLowerCase(), hasPermission: () => true,
    getUser: () => ({ name: 'member', role: 'member' }), getGuest: () => null, isOwnerName: () => false, isOwner: () => false,
    notifyOwnerProtectedAttempt: noop, denyHigherRankTarget: () => false, emitToUser: noop, removeFromChat: noop, withChatPersistenceTransaction: async fn => fn(),
    db, io: { sockets: { sockets: new Map() }, emit: noop }, socketUsers: new Map(), socketClientIp: () => '', saveAsync: async () => {},
    profile(name) { return db.profiles[name] ||= {}; }, level: () => 1, notify: async () => {}, displayName: String, roleOf: () => 'member', emitState: noop,
    crypto: require('node:crypto'), cleanName: String, denyBadgeForRank: () => false, socketBySession: () => null, removeSessionFromRoomRuntime: noop,
    consumeDailyRankQuota: () => ({ ok: false, quotaExceeded: true, limit: 1, used: 1 })
  });
  const result = { statusCode: 200, body: null }; const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
  await routes[0].handlers.at(-1)({ user: { name: 'admin' }, body: { name: 'member', action: 'gift', giftId: 'gift-1' } }, res);
  assert.equal(result.statusCode, 429);
  assert.equal(Object.hasOwn(db.profiles, 'member'), false);
});

test('member-card room kick enforces and durably consumes the daily rank quota', async () => {
  const routes = [];
  const target = { name: 'member' };
  const roomUsers = new Map([['sid-member', { name: 'member', room: 'public' }]]);
  const socket = { data: { user: { name: 'member', room: 'public' } }, rooms: new Set(['public']), events: [], leave(room) { this.rooms.delete(room); }, emit(event, payload) { this.events.push({ event, payload }); } };
  let used = 0, saves = 0, removed = 0;
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const noop = () => {};
  registerMemberActionRoutes(app, {
    requireAdmin: noop, accountKey: value => String(value).toLowerCase(), keyName: value => String(value).toLowerCase(),
    hasPermission: (_actor, permission) => permission === 'kick_room',
    getUser: () => target, getGuest: () => null, isOwnerName: () => false, isOwner: () => false,
    notifyOwnerProtectedAttempt: noop, denyHigherRankTarget: () => false,
    emitToUser: noop, removeFromChat: noop, withChatPersistenceTransaction: async fn => fn(),
    db: { globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {}, profiles: {} },
    io: { sockets: { sockets: new Map() }, emit: noop }, socketUsers: roomUsers,
    socketClientIp: () => '', saveAsync: async () => { saves++; }, profile: () => ({}),
    level: () => 1, notify: async () => {}, displayName: String, roleOf: () => 'member',
    emitState: noop, crypto: require('node:crypto'), cleanName: String,
    denyBadgeForRank: () => false, socketBySession: () => socket,
    removeSessionFromRoomRuntime: () => { removed++; },
    consumeDailyRankQuota: (_actor, field) => {
      assert.equal(field, 'kickDaily');
      if (used >= 1) return { ok: false, limit: 1, used };
      used++;
      return { ok: true, unlimited: false, rollback() { used--; } };
    }
  });
  const invoke = async () => {
    const result = { statusCode: 200, body: null };
    const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
    await routes[0].handlers.at(-1)({ user: { name: 'admin' }, body: { name: 'member', action: 'kick', room: 'public' } }, res);
    return result;
  };
  const first = await invoke();
  assert.equal(first.statusCode, 200);
  assert.equal(used, 1);
  assert.equal(saves, 1);
  assert.equal(removed, 1);
  const second = await invoke();
  assert.equal(second.statusCode, 429);
  assert.equal(used, 1);
  assert.equal(removed, 1);
});

test('member-card room kick rolls back its quota when persistence fails', async () => {
  const routes = [];
  let used = 0, removed = 0;
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const noop = () => {};
  const socketUsers = new Map([['sid-member', { name: 'member', room: 'public' }]]);
  const socket = { data: { user: { name: 'member', room: 'public' } }, leave() {}, emit() {} };
  registerMemberActionRoutes(app, {
    requireAdmin: noop, accountKey: value => String(value).toLowerCase(), keyName: value => String(value).toLowerCase(),
    hasPermission: (_actor, permission) => permission === 'kick_room',
    getUser: () => ({ name: 'member' }), getGuest: () => null, isOwnerName: () => false, isOwner: () => false,
    notifyOwnerProtectedAttempt: noop, denyHigherRankTarget: () => false,
    emitToUser: noop, removeFromChat: noop, withChatPersistenceTransaction: async fn => fn(),
    db: { globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {}, profiles: {} },
    io: { sockets: { sockets: new Map() }, emit: noop }, socketUsers,
    socketClientIp: () => '', saveAsync: async () => { throw new Error('disk unavailable'); }, profile: () => ({}),
    level: () => 1, notify: async () => {}, displayName: String, roleOf: () => 'member',
    emitState: noop, crypto: require('node:crypto'), cleanName: String,
    denyBadgeForRank: () => false, socketBySession: () => socket,
    removeSessionFromRoomRuntime: () => { removed++; },
    consumeDailyRankQuota: () => { used++; return { ok: true, unlimited: false, rollback() { used--; } }; }
  });
  const result = { statusCode: 200, body: null };
  const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
  await routes[0].handlers.at(-1)({ user: { name: 'admin' }, body: { name: 'member', action: 'kick', room: 'public' } }, res);
  assert.equal(result.statusCode, 500);
  assert.equal(used, 0);
  assert.equal(removed, 0);
});


test('member-action VIP grant and catalog gift coexist with a super rank and preserve each other', async () => {
  const routes = [];
  const now = Date.now();
  const db = {
    globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {},
    profiles: { Alice: { rank: 'super-red', rankUntil: now + 30 * 86400000, gifts: [{ id: 'old-gift' }] } },
    users: { Alice: { name: 'Alice', role: 'member' } }, guests: {},
    giftCatalog: [{ id: 'gift-1', name: 'هدية', icon: '🎁' }], vipGiftCatalog: []
  };
  const noop = () => {};
  registerMemberActionRoutes({ post(path, ...handlers) { routes.push({ path, handlers }); } }, {
    requireAdmin: noop, accountKey: value => String(value || ''), keyName: value => String(value || ''),
    hasPermission: () => true, getUser: name => db.users[name] || null, getGuest: () => null,
    isOwnerName: () => false, isOwner: () => false, notifyOwnerProtectedAttempt: noop,
    denyHigherRankTarget: () => false, emitToUser: noop, removeFromChat: noop,
    withChatPersistenceTransaction: async fn => fn(), db,
    io: { sockets: { sockets: new Map() }, emit: noop }, socketUsers: new Map(),
    socketClientIp: () => '', saveAsync: async () => true,
    profile(name) { return db.profiles[name] ||= {}; }, level: () => 1, notify: async () => {},
    displayName: value => value, roleOf: () => 'member', emitState: noop,
    crypto: require('node:crypto'), cleanName: value => String(value || ''),
    socketBySession: () => null, removeSessionFromRoomRuntime: noop
  });
  const route = routes[0];
  const result = { statusCode: 200, body: null };
  const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
  await route.handlers.at(-1)({ user: { name: 'admin' }, body: { name: 'Alice', action: 'grant-vip' } }, res);
  assert.equal(result.statusCode, 200);
  assert.equal(db.profiles.Alice.rank, 'super-red');
  assert.deepEqual(db.profiles.Alice.gifts, [{ id: 'old-gift' }]);
  const vipUntil = db.profiles.Alice.vipManualUntil;
  assert.ok(vipUntil > now);

  result.statusCode = 200; result.body = null;
  await route.handlers.at(-1)({ user: { name: 'admin' }, body: { name: 'Alice', action: 'gift', giftId: 'gift-1' } }, res);
  assert.equal(result.statusCode, 200);
  assert.equal(db.profiles.Alice.rank, 'super-red');
  assert.equal(db.profiles.Alice.vipManualUntil, vipUntil);
  assert.equal(db.profiles.Alice.gifts.length, 1);
  assert.equal(db.profiles.Alice.gifts[0].giftId, 'gift-1');
  assert.equal(db.profiles.Alice.gifts[0].category, 'gift');
  assert.equal(db.profiles.Alice.gifts[0].from, 'admin');
});


test('member-card room kick does not consume quota for offline or wrong-room targets', async () => {
  for (const socketEntries of [
    [],
    [['sid-member', { name: 'member', room: 'another-room' }]],
    [['sid-member', { name: 'member', room: 'public' }]]
  ]) {
    const routes = [];
    const socketUsers = new Map(socketEntries);
    const liveSockets = new Map();
    let quotaCalls = 0, saves = 0, removals = 0, notices = 0;
    const noop = () => {};
    registerMemberActionRoutes({ post(path, ...handlers) { routes.push({ path, handlers }); } }, {
      requireAdmin: noop,
      accountKey: value => String(value || '').toLowerCase(),
      keyName: value => String(value || '').toLowerCase(),
      hasPermission: (_actor, permission) => permission === 'kick_room',
      getUser: () => ({ name: 'member', role: 'member' }),
      getGuest: () => null,
      isOwnerName: () => false,
      isOwner: () => false,
      notifyOwnerProtectedAttempt: noop,
      denyHigherRankTarget: () => false,
      emitToUser: () => { notices++; },
      removeFromChat: noop,
      withChatPersistenceTransaction: async fn => fn(),
      db: { globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {}, profiles: {} },
      io: { sockets: { sockets: new Map() }, emit: noop },
      socketUsers,
      socketClientIp: () => '',
      saveAsync: async () => { saves++; },
      profile: () => ({}),
      level: () => 1,
      notify: async () => {},
      displayName: String,
      roleOf: () => 'member',
      emitState: noop,
      crypto: require('node:crypto'),
      cleanName: String,
      socketBySession: sid => liveSockets.get(sid) || null,
      removeSessionFromRoomRuntime: () => { removals++; },
      consumeDailyRankQuota: () => { quotaCalls++; return { ok: true, unlimited: false, rollback() {} }; }
    });
    // The third case has a matching socketUsers entry but no live socket.
    if (socketEntries.length && socketEntries[0][1].room === 'public') {
      // Deliberately leave liveSockets empty to verify stale sessions are ignored.
    }
    const result = { statusCode: 200, body: null };
    const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
    await routes[0].handlers.at(-1)({
      user: { name: 'admin' },
      body: { name: 'member', action: 'kick', room: 'public' }
    }, res);
    assert.equal(result.statusCode, 404);
    assert.equal(quotaCalls, 0);
    assert.equal(saves, 0);
    assert.equal(removals, 0);
    assert.equal(notices, 0);
  }
});

test('member-card room kick processes every live session for the target in the requested room', async () => {
  const routes = [];
  const socketUsers = new Map([
    ['sid-one', { name: 'Member', room: 'public' }],
    ['sid-two', { name: 'member', room: 'public' }],
    ['sid-other-room', { name: 'member', room: 'private-room' }]
  ]);
  const removed = [];
  const sockets = new Map();
  for (const sid of ['sid-one', 'sid-two', 'sid-other-room']) {
    sockets.set(sid, {
      data: { user: { name: 'member', room: sid === 'sid-other-room' ? 'private-room' : 'public' } },
      leave() {},
      emit(event) { if (event === 'kicked') removed.push(sid); }
    });
  }
  let quotaCalls = 0, saves = 0;
  const noop = () => {};
  registerMemberActionRoutes({ post(path, ...handlers) { routes.push({ path, handlers }); } }, {
    requireAdmin: noop,
    accountKey: value => String(value || '').toLowerCase(),
    keyName: value => String(value || '').toLowerCase(),
    hasPermission: (_actor, permission) => permission === 'kick_room',
    getUser: () => ({ name: 'member', role: 'member' }),
    getGuest: () => null,
    isOwnerName: () => false,
    isOwner: () => false,
    notifyOwnerProtectedAttempt: noop,
    denyHigherRankTarget: () => false,
    emitToUser: noop,
    removeFromChat: noop,
    withChatPersistenceTransaction: async fn => fn(),
    db: { globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {}, profiles: {} },
    io: { sockets: { sockets: new Map() }, emit: noop },
    socketUsers,
    socketClientIp: () => '',
    saveAsync: async () => { saves++; },
    profile: () => ({}),
    level: () => 1,
    notify: async () => {},
    displayName: String,
    roleOf: () => 'member',
    emitState: noop,
    crypto: require('node:crypto'),
    cleanName: String,
    socketBySession: sid => sockets.get(sid) || null,
    removeSessionFromRoomRuntime: sid => removed.push('runtime:' + sid),
    consumeDailyRankQuota: () => { quotaCalls++; return { ok: true, unlimited: false, used: 1, rollback() {} }; }
  });
  const result = { statusCode: 200, body: null };
  const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
  await routes[0].handlers.at(-1)({
    user: { name: 'admin' },
    body: { name: 'member', action: 'kick', room: 'public' }
  }, res);
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.kicked, 2);
  assert.equal(quotaCalls, 1);
  assert.equal(saves, 1);
  assert.deepEqual(removed, ['runtime:sid-one', 'sid-one', 'runtime:sid-two', 'sid-two']);
  assert.equal(socketUsers.get('sid-other-room').room, 'private-room');
});


test('member-card likes, VIP and gift actions reject a higher-ranked target at commit time', async () => {
  for (const action of ['grant-like', 'grant-vip', 'gift']) {
    const routes = [];
    let saves = 0, emits = 0;
    const originalProfile = { vipManualUntil: 12345, gifts: [{ id: 'existing' }] };
    const target = { name: 'member', role: 'member', likes: 9 };
    const db = {
      globalBans: {}, globalIpBans: {}, roomBans: {}, roomMutes: {},
      profiles: { member: structuredClone(originalProfile) },
      giftCatalog: [{ id: 'gift-1', name: 'هدية', icon: '🎁' }], vipGiftCatalog: []
    };
    const noop = () => {};
    registerMemberActionRoutes({ post(path, ...handlers) { routes.push({ path, handlers }); } }, {
      requireAdmin: noop, accountKey: value => String(value || ''), keyName: value => String(value || ''),
      hasPermission: () => true, getUser: () => target, getGuest: () => null,
      isOwnerName: () => false, isOwner: () => false, notifyOwnerProtectedAttempt: noop,
      denyHigherRankTarget: () => false, higherRankTargetError: () => true,
      emitToUser: () => { emits++; }, removeFromChat: noop,
      withChatPersistenceTransaction: async callback => callback(), db,
      io: { sockets: { sockets: new Map() }, emit: () => { emits++; } },
      socketUsers: new Map(), socketClientIp: () => '', saveAsync: async () => { saves++; },
      profile(name) { return db.profiles[name] ||= {}; }, level: () => 1, notify: async () => {},
      displayName: String, roleOf: () => 'member', emitState: () => { emits++; },
      crypto: require('node:crypto'), cleanName: String,
      socketBySession: () => null, removeSessionFromRoomRuntime: noop
    });
    const result = { statusCode: 200, body: null };
    const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
    await routes[0].handlers.at(-1)({
      user: { name: 'admin' },
      body: { name: 'member', action, amount: 4, giftId: 'gift-1' }
    }, res);
    assert.equal(result.statusCode, 403, action);
    assert.equal(target.likes, 9, action);
    assert.deepEqual(db.profiles.member, originalProfile, action);
    assert.equal(saves, 0, action);
    assert.equal(emits, 0, action);
  }
});
