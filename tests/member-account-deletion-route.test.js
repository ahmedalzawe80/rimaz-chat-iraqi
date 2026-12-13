'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerAdminMemberProfileRoutes } = require('../lib/admin/member-profile-routes');
const { cloneDatabaseSnapshot } = require('../lib/persistence/database-snapshot');

function setup({ failSave = false, accountName = 'MemberA', accountType = 'member', proxyAccounts = false } = {}) {
  const account = { hash: 'hash', role: 'member', likes: 17 };
  const db = {
    users: accountType === 'member' ? { [accountName]: account } : {},
    guests: accountType === 'guest' ? { [accountName]: account } : {},
    profiles: { [accountName]: { avatar: '/uploads/member.png', rank: 'super-white' } },
    accountPermissions: { [accountName.toLowerCase()]: ['panel_access'] },
    memberNumbers: { [(accountType === 'guest' ? 'guest:' : 'member:') + accountName.toLowerCase()]: 10 },
    sessions: { sidA: { name: accountName, type: accountType } },
    messages: [{ id: 'owned', from: accountName, text: 'owned message' }],
    wall: [{ id: 'owned-post', from: accountName, text: 'owned post' }],
    wallLikes: { 'owned-post': ['MemberB'] },
    wallComments: { 'owned-post': [{ from: 'MemberB', text: 'comment' }] },
    wallReadAt: { [accountName.toLowerCase()]: 123 },
    notifications: { [accountName.toLowerCase()]: [{ from: 'MemberB', type: 'notice' }] },
    loginHistory: [{ name: accountName }],
    rankAudit: [{ member: accountName }],
    adminAuditLogs: [{ target: accountName }],
    subscriptions: [{ name: accountName }],
    privateMessages: [{ from: accountName, to: 'MemberB' }],
    privateRead: { [accountName.toLowerCase()]: { memberb: 123 } },
    privateHidden: { [accountName.toLowerCase()]: ['MemberB'] },
    ignored: { [accountName.toLowerCase()]: ['MemberB'] },
    lastLike: { '["membera","memberb"]': 100 }
  };
  if (proxyAccounts) {
    for (const field of ['users', 'guests']) {
      let records = db[field];
      Object.defineProperty(db, field, {
        enumerable: true,
        configurable: true,
        get() { return new Proxy(records, { deleteProperty: (target, key) => Reflect.deleteProperty(target, key) }); },
        set(value) { records = value; }
      });
    }
  }
  const sessions = new Map([['sidA', { name: accountName, type: accountType }]]);
  const socket = { events: [], disconnected: false, emit(event, payload) { this.events.push([event, payload]); }, disconnect() { this.disconnected = true; } };
  const socketUsers = new Map([['sidA', { name: accountName, type: accountType, room: 'public' }]]);
  const pendingMessageWrites = [{ message: { from: accountName, text: 'pending', media: { url: '/uploads/pending.png' } } }, { message: { from: 'MemberB', text: 'keep pending' } }];
  const privateMediaTicketStore = { tickets: new Map([['ticket-a', { account: accountName.toLowerCase(), filename: 'a.mp4' }]]), delete(token) { return this.tickets.delete(token); } };
  const calls = { events: [], removedPublic: [], removedPrivate: [], clearedSessions: [], clearedCalls: [], removedRooms: [], cancelledSessions: [], cancelledPrivate: [] };
  const app = {
    routes: new Map(),
    patch(path, ...handlers) { this.routes.set('PATCH ' + path, handlers); },
    post(path, ...handlers) { this.routes.set('POST ' + path, handlers); },
    delete(path, ...handlers) { this.routes.set('DELETE ' + path, handlers); }
  };
  registerAdminMemberProfileRoutes(app, {
    requireAdmin: (_req, _res, next) => next(),
    accountKey: value => value,
    keyName: value => String(value || '').trim().toLowerCase(),
    getUser: name => db.users[name] || null,
    getGuest: name => db.guests[name] || null,
    isOwnerName: name => String(name).toLowerCase() === 'owner',
    isOwner: user => String(user?.name || '').toLowerCase() === 'owner',
    denyHigherRankTarget: () => false,
    higherRankTargetError: () => false,
    notifyOwnerProtectedAttempt() {},
    cleanName: value => String(value || '').trim(),
    profile: name => db.profiles[name] || (db.profiles[name] = {}),
    db,
    bcrypt: { hash: async value => 'hash:' + value },
    withChatPersistenceTransaction: work => work(),
    saveAsync: async () => { if (failSave) throw new Error('disk unavailable'); return true; },
    io: { emit(event, payload) { calls.events.push([event, payload]); } },
    hasPermission: (_user, permission) => permission === 'member_account_delete',
    level: () => 1,
    emitState() { calls.events.push(['state']); },
    removePublicUploadIfUnreferenced(url) { calls.removedPublic.push(url); },
    removePrivateMediaIfUnreferenced(url) { calls.removedPrivate.push(url); },
    uploadImage: { single: () => (_req, _res, next) => next() },
    validateUploadedContent: () => (_req, _res, next) => next(),
    removeUploadedFile() {},
    defaultStatus: () => '(عضو جديد)',
    roleOf: user => String(user?.name || '').toLowerCase() === 'owner' ? 'owner' : 'member',
    sessions,
    socketUsers,
    socketBySession: sid => sid === 'sidA' ? socket : null,
    privateMediaTicketStore,
    pendingMessageWrites,
    clearSessionTransientState(sid) { calls.clearedSessions.push(sid); },
    clearActiveCallPairsForSession(sid) { calls.clearedCalls.push(sid); },
    removeSessionFromRoomRuntime(sid, room) { calls.removedRooms.push([sid, room]); },
    cancelSessionDisconnectCleanup(sid) { calls.cancelledSessions.push(sid); },
    cancelPrivateConversationCleanup(name) { calls.cancelledPrivate.push(name); },
    env: {},
    logger: { error() {} }
  });
  return { app, db, sessions, socketUsers, socket, privateMediaTicketStore, pendingMessageWrites, calls, accountName };
}

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

async function invokeDelete(state, body = { confirm: true }) {
  const handlers = state.app.routes.get('DELETE /api/admin/member-account/:name');
  const handler = handlers[handlers.length - 1];
  const res = response();
  await handler({ params: { name: state.accountName }, body, user: { name: 'Admin' } }, res);
  return res;
}

test('full account deletion commits all references, revokes sessions and removes only orphaned media', async () => {
  const state = setup();
  const res = await invokeDelete(state);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.deepEqual(state.db.users, {});
  assert.deepEqual(state.db.profiles, {});
  assert.deepEqual(state.db.messages, []);
  assert.deepEqual(state.db.wall, []);
  assert.deepEqual(state.db.privateMessages, []);
  assert.deepEqual(state.db.loginHistory, []);
  assert.deepEqual(state.db.rankAudit, []);
  assert.deepEqual(state.db.adminAuditLogs, []);
  assert.deepEqual(state.db.subscriptions, []);
  assert.deepEqual(state.db.sessions, {});
  assert.equal(state.sessions.has('sidA'), false);
  assert.equal(state.privateMediaTicketStore.tickets.size, 0);
  assert.equal(state.socket.disconnected, true);
  assert.deepEqual(state.calls.clearedSessions, ['sidA']);
  assert.deepEqual(state.calls.clearedCalls, ['sidA']);
  assert.deepEqual(state.calls.removedRooms, [['sidA', 'public']]);
  assert.deepEqual(state.calls.cancelledSessions, ['sidA']);
  assert.deepEqual(state.calls.cancelledPrivate, ['MemberA']);
  assert.deepEqual(state.calls.removedPublic.sort(), ['/uploads/member.png', '/uploads/pending.png'].sort());
  assert.deepEqual(state.pendingMessageWrites, [{ message: { from: 'MemberB', text: 'keep pending' } }]);
  assert.equal(state.calls.events.some(item => item[0] === 'member-account-deleted'), true);
});

test('failed persistence restores the complete database and session map without disconnecting', async () => {
  const state = setup({ failSave: true, proxyAccounts: true });
  const before = cloneDatabaseSnapshot(state.db);
  const res = await invokeDelete(state);
  assert.equal(res.statusCode, 500);
  assert.equal(JSON.stringify(state.db), JSON.stringify(before));
  assert.equal(typeof Object.getOwnPropertyDescriptor(state.db, 'users')?.get, 'function');
  assert.equal(typeof Object.getOwnPropertyDescriptor(state.db, 'guests')?.get, 'function');
  assert.deepEqual([...state.sessions], [['sidA', { name: 'MemberA', type: 'member' }]]);
  assert.equal(state.pendingMessageWrites.length, 2);
  assert.equal(state.socket.disconnected, false);
  assert.deepEqual(state.calls.removedPublic, []);
  assert.deepEqual(state.calls.removedPrivate, []);
});

test('deletion requires explicit confirmation and protects the owner', async () => {
  const state = setup();
  const noConfirm = await invokeDelete(state, {});
  assert.equal(noConfirm.statusCode, 400);
  assert.equal(state.db.users.MemberA.hash, 'hash');

  const owner = setup({ accountName: 'owner' });
  const ownerResult = await invokeDelete(owner);
  assert.equal(ownerResult.statusCode, 403);
  assert.equal(owner.db.users.owner.hash, 'hash');
});

test('guest deletion removes the guest account but leaves member accounts intact', async () => {
  const state = setup({ accountType: 'guest', accountName: 'Visitor' });
  const res = await invokeDelete(state);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(state.db.guests, {});
  assert.deepEqual(state.db.users, {});
  assert.equal(state.db.memberNumbers['guest:visitor'], undefined);
});
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerAdminMemberProfileRoutes } = require('../lib/admin/member-profile-routes');
const { cloneDatabaseSnapshot } = require('../lib/persistence/database-snapshot');

function setup({ failSave = false, accountName = 'MemberA', accountType = 'member', proxyAccounts = false } = {}) {
  const account = { hash: 'hash', role: 'member', likes: 17 };
  const db = {
    users: accountType === 'member' ? { [accountName]: account } : {},
    guests: accountType === 'guest' ? { [accountName]: account } : {},
    profiles: { [accountName]: { avatar: '/uploads/member.png', rank: 'super-white' } },
    accountPermissions: { [accountName.toLowerCase()]: ['panel_access'] },
    memberNumbers: { [(accountType === 'guest' ? 'guest:' : 'member:') + accountName.toLowerCase()]: 10 },
    sessions: { sidA: { name: accountName, type: accountType } },
    messages: [{ id: 'owned', from: accountName, text: 'owned message' }],
    wall: [{ id: 'owned-post', from: accountName, text: 'owned post' }],
    wallLikes: { 'owned-post': ['MemberB'] },
    wallComments: { 'owned-post': [{ from: 'MemberB', text: 'comment' }] },
    wallReadAt: { [accountName.toLowerCase()]: 123 },
    notifications: { [accountName.toLowerCase()]: [{ from: 'MemberB', type: 'notice' }] },
    loginHistory: [{ name: accountName }],
    rankAudit: [{ member: accountName }],
    adminAuditLogs: [{ target: accountName }],
    subscriptions: [{ name: accountName }],
    privateMessages: [{ from: accountName, to: 'MemberB' }],
    privateRead: { [accountName.toLowerCase()]: { memberb: 123 } },
    privateHidden: { [accountName.toLowerCase()]: ['MemberB'] },
    ignored: { [accountName.toLowerCase()]: ['MemberB'] },
    lastLike: { '["membera","memberb"]': 100 }
  };
  if (proxyAccounts) {
    for (const field of ['users', 'guests']) {
      let records = db[field];
      Object.defineProperty(db, field, {
        enumerable: true,
        configurable: true,
        get() { return new Proxy(records, { deleteProperty: (target, key) => Reflect.deleteProperty(target, key) }); },
        set(value) { records = value; }
      });
    }
  }
  const sessions = new Map([['sidA', { name: accountName, type: accountType }]]);
  const socket = { events: [], disconnected: false, emit(event, payload) { this.events.push([event, payload]); }, disconnect() { this.disconnected = true; } };
  const socketUsers = new Map([['sidA', { name: accountName, type: accountType, room: 'public' }]]);
  const pendingMessageWrites = [{ message: { from: accountName, text: 'pending', media: { url: '/uploads/pending.png' } } }, { message: { from: 'MemberB', text: 'keep pending' } }];
  const privateMediaTicketStore = { tickets: new Map([['ticket-a', { account: accountName.toLowerCase(), filename: 'a.mp4' }]]), delete(token) { return this.tickets.delete(token); } };
  const calls = { events: [], removedPublic: [], removedPrivate: [], clearedSessions: [], clearedCalls: [], removedRooms: [], cancelledSessions: [], cancelledPrivate: [] };
  const app = {
    routes: new Map(),
    patch(path, ...handlers) { this.routes.set('PATCH ' + path, handlers); },
    post(path, ...handlers) { this.routes.set('POST ' + path, handlers); },
    delete(path, ...handlers) { this.routes.set('DELETE ' + path, handlers); }
  };
  registerAdminMemberProfileRoutes(app, {
    requireAdmin: (_req, _res, next) => next(),
    accountKey: value => value,
    keyName: value => String(value || '').trim().toLowerCase(),
    getUser: name => db.users[name] || null,
    getGuest: name => db.guests[name] || null,
    isOwnerName: name => String(name).toLowerCase() === 'owner',
    isOwner: user => String(user?.name || '').toLowerCase() === 'owner',
    denyHigherRankTarget: () => false,
    higherRankTargetError: () => false,
    notifyOwnerProtectedAttempt() {},
    cleanName: value => String(value || '').trim(),
    profile: name => db.profiles[name] || (db.profiles[name] = {}),
    db,
    bcrypt: { hash: async value => 'hash:' + value },
    withChatPersistenceTransaction: work => work(),
    saveAsync: async () => { if (failSave) throw new Error('disk unavailable'); return true; },
    io: { emit(event, payload) { calls.events.push([event, payload]); } },
    hasPermission: (_user, permission) => permission === 'member_account_delete',
    level: () => 1,
    emitState() { calls.events.push(['state']); },
    removePublicUploadIfUnreferenced(url) { calls.removedPublic.push(url); },
    removePrivateMediaIfUnreferenced(url) { calls.removedPrivate.push(url); },
    uploadImage: { single: () => (_req, _res, next) => next() },
    validateUploadedContent: () => (_req, _res, next) => next(),
    removeUploadedFile() {},
    defaultStatus: () => '(عضو جديد)',
    roleOf: user => String(user?.name || '').toLowerCase() === 'owner' ? 'owner' : 'member',
    sessions,
    socketUsers,
    socketBySession: sid => sid === 'sidA' ? socket : null,
    privateMediaTicketStore,
    pendingMessageWrites,
    clearSessionTransientState(sid) { calls.clearedSessions.push(sid); },
    clearActiveCallPairsForSession(sid) { calls.clearedCalls.push(sid); },
    removeSessionFromRoomRuntime(sid, room) { calls.removedRooms.push([sid, room]); },
    cancelSessionDisconnectCleanup(sid) { calls.cancelledSessions.push(sid); },
    cancelPrivateConversationCleanup(name) { calls.cancelledPrivate.push(name); },
    env: {},
    logger: { error() {} }
  });
  return { app, db, sessions, socketUsers, socket, privateMediaTicketStore, pendingMessageWrites, calls, accountName };
}

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

async function invokeDelete(state, body = { confirm: true }) {
  const handlers = state.app.routes.get('DELETE /api/admin/member-account/:name');
  const handler = handlers[handlers.length - 1];
  const res = response();
  await handler({ params: { name: state.accountName }, body, user: { name: 'Admin' } }, res);
  return res;
}

test('full account deletion commits all references, revokes sessions and removes only orphaned media', async () => {
  const state = setup();
  const res = await invokeDelete(state);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.deepEqual(state.db.users, {});
  assert.deepEqual(state.db.profiles, {});
  assert.deepEqual(state.db.messages, []);
  assert.deepEqual(state.db.wall, []);
  assert.deepEqual(state.db.privateMessages, []);
  assert.deepEqual(state.db.loginHistory, []);
  assert.deepEqual(state.db.rankAudit, []);
  assert.deepEqual(state.db.adminAuditLogs, []);
  assert.deepEqual(state.db.subscriptions, []);
  assert.deepEqual(state.db.sessions, {});
  assert.equal(state.sessions.has('sidA'), false);
  assert.equal(state.privateMediaTicketStore.tickets.size, 0);
  assert.equal(state.socket.disconnected, true);
  assert.deepEqual(state.calls.clearedSessions, ['sidA']);
  assert.deepEqual(state.calls.clearedCalls, ['sidA']);
  assert.deepEqual(state.calls.removedRooms, [['sidA', 'public']]);
  assert.deepEqual(state.calls.cancelledSessions, ['sidA']);
  assert.deepEqual(state.calls.cancelledPrivate, ['MemberA']);
  assert.deepEqual(state.calls.removedPublic.sort(), ['/uploads/member.png', '/uploads/pending.png'].sort());
  assert.deepEqual(state.pendingMessageWrites, [{ message: { from: 'MemberB', text: 'keep pending' } }]);
  assert.equal(state.calls.events.some(item => item[0] === 'member-account-deleted'), true);
});

test('failed persistence restores the complete database and session map without disconnecting', async () => {
  const state = setup({ failSave: true, proxyAccounts: true });
  const before = cloneDatabaseSnapshot(state.db);
  const res = await invokeDelete(state);
  assert.equal(res.statusCode, 500);
  assert.equal(JSON.stringify(state.db), JSON.stringify(before));
  assert.equal(typeof Object.getOwnPropertyDescriptor(state.db, 'users')?.get, 'function');
  assert.equal(typeof Object.getOwnPropertyDescriptor(state.db, 'guests')?.get, 'function');
  assert.deepEqual([...state.sessions], [['sidA', { name: 'MemberA', type: 'member' }]]);
  assert.equal(state.pendingMessageWrites.length, 2);
  assert.equal(state.socket.disconnected, false);
  assert.deepEqual(state.calls.removedPublic, []);
  assert.deepEqual(state.calls.removedPrivate, []);
});

test('deletion requires explicit confirmation and protects the owner', async () => {
  const state = setup();
  const noConfirm = await invokeDelete(state, {});
  assert.equal(noConfirm.statusCode, 400);
  assert.equal(state.db.users.MemberA.hash, 'hash');

  const owner = setup({ accountName: 'owner' });
  const ownerResult = await invokeDelete(owner);
  assert.equal(ownerResult.statusCode, 403);
  assert.equal(owner.db.users.owner.hash, 'hash');
});

test('guest deletion removes the guest account but leaves member accounts intact', async () => {
  const state = setup({ accountType: 'guest', accountName: 'Visitor' });
  const res = await invokeDelete(state);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(state.db.guests, {});
  assert.deepEqual(state.db.users, {});
  assert.equal(state.db.memberNumbers['guest:visitor'], undefined);
});
