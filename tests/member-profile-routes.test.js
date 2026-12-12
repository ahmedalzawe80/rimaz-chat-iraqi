'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerAdminMemberProfileRoutes } = require('../lib/admin/member-profile-routes');

function harness(options = {}) {
  const routes = new Map();
  const events = [];
  const removed = [];
  const logs = [];
  const state = { failSave: false, saves: 0, stateEmits: 0, ownerProtected: [] };
  const db = {
    users: { alice: { likes: 12, points: 3 }, owner: { role: 'owner', likes: 50, points: 10 } },
    guests: { guest: { likes: 2, points: 1 } },
    profiles: {
      alice: { displayName: 'Alice old', nameColor: '#111111', avatar: '/uploads/alice.webp' },
      owner: { avatar: '/uploads/owner.webp' }
    },
    sessions: { 'alice-session': { name: 'alice', type: 'member' } }
  };
  const permissions = new Set(options.permissions || ['grant_likes', 'panel_access', 'profile_edit', 'avatar_delete', 'member_status_manage']);
  const sessions = new Map(options.sessions || [['alice-session', { name: 'alice', type: 'member' }]]);
  const socketUsers = new Map(options.socketUsers || [['alice-session', { name: 'alice', room: 'public' }]]);
  const sockets = new Map();
  const socketEvents = [];
  for (const sid of socketUsers.keys()) sockets.set(sid, { connected: true, emit: (...args) => socketEvents.push([sid, ...args]), disconnect: force => socketEvents.push([sid, 'disconnect', force]) });
  const pass = (_req, _res, next) => next();
  const app = {
    patch(path, ...handlers) { routes.set('PATCH ' + path, handlers); },
    delete(path, ...handlers) { routes.set('DELETE ' + path, handlers); },
    post(path, ...handlers) { routes.set('POST ' + path, handlers); }
  };
  registerAdminMemberProfileRoutes(app, {
    requireAdmin: pass,
    accountKey: value => String(value || '').trim().toLowerCase(),
    keyName: value => String(value || '').trim().toLowerCase(),
    cleanName: value => String(value || '').trim(),
    getUser: name => db.users[String(name).toLowerCase()] || null,
    getGuest: name => db.guests[String(name).toLowerCase()] || null,
    isOwnerName: name => String(name).toLowerCase() === 'owner',
    isOwner: user => user?.role === 'owner',
    denyHigherRankTarget: () => false,
    notifyOwnerProtectedAttempt: (_user, action) => state.ownerProtected.push(action),
    profile(name) { return db.profiles[name] ||= {}; },
    withChatPersistenceTransaction: work => { if (options.revokePermissionOnQueue) permissions.delete(options.revokePermissionOnQueue); if (options.becomeHigherRankOnQueue) options.higherRankTarget = true; return work(); },
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk unavailable'); },
    io: { emit: (...args) => events.push(args), sockets: { sockets } },
    hasPermission: (_user, permission) => permissions.has(permission),
    level: likes => Math.floor(likes / 10),
    emitState: () => { state.stateEmits++; },
    removePublicUploadIfUnreferenced: path => removed.push(path),
    uploadImage: { single: () => pass },
    validateUploadedContent: () => pass,
    removeUploadedFile: file => removed.push('/uploads/' + file.filename),
    defaultStatus: () => 'متاح',
    roleOf: user => user?.role || 'member',
    sessions, socketUsers, socketBySession: sid => sockets.get(sid) || null,
    bcrypt: { hash: async (password, rounds) => 'bcrypt:' + rounds + ':' + password },
    env: {},
    db,
    logger: { error: (...args) => logs.push(args) }
  });

  async function invoke(method, path, { user = { name: 'moderator', role: 'admin' }, body = {}, params = {}, file = null } = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route registered: ' + method + ' ' + path);
    const req = { user, body, params, file };
    const result = { status: 200, body: null };
    const res = {
      status(code) { result.status = code; return this; },
      json(value) { result.body = value; return this; }
    };
    await handlers[handlers.length - 1](req, res);
    return result;
  }
  return { invoke, db, events, removed, logs, state, sessions, socketUsers, socketEvents };
}


test('member banner upload has a dedicated permission, protects owner, commits before cleanup, and rolls back failures', async () => {
  const denied = harness({ permissions: [] });
  const deniedResult = await denied.invoke('POST', '/api/admin/member-banner/:name', { params: { name: 'alice' }, file: { filename: 'new.webp' } });
  assert.equal(deniedResult.status, 403);
  assert.deepEqual(denied.removed, ['/uploads/new.webp']);

  const h = harness({ permissions: ['member_banner_manage'] });
  const owner = await h.invoke('POST', '/api/admin/member-banner/:name', { params: { name: 'owner' }, file: { filename: 'owner.webp' } });
  assert.equal(owner.status, 403);
  assert.equal(h.db.profiles.owner.banner, undefined);

  h.db.profiles.alice.banner = '/uploads/alice-banner.webp';
  const saved = await h.invoke('POST', '/api/admin/member-banner/:name', { params: { name: 'alice' }, file: { filename: 'new.webp' } });
  assert.equal(saved.status, 200);
  assert.equal(h.db.profiles.alice.banner, '/uploads/new.webp');
  assert.deepEqual(h.removed, ['/uploads/owner.webp', '/uploads/alice-banner.webp']);
  assert.equal(h.db.profiles.alice.avatar, '/uploads/alice.webp', 'replacing a banner must never delete the member avatar');
  assert.equal(h.events.at(-1)[0], 'profile-changed');

  const failed = harness({ permissions: ['member_banner_manage'] });
  failed.state.failSave = true;
  const result = await failed.invoke('POST', '/api/admin/member-banner/:name', { params: { name: 'alice' }, file: { filename: 'failed.webp' } });
  assert.equal(result.status, 500);
  assert.equal(failed.db.profiles.alice.banner, '', 'failed replacement restores the existing empty banner value');
  assert.deepEqual(failed.removed, ['/uploads/failed.webp']);
  assert.equal(failed.events.length, 0);
});

test('member banner deletion uses its own permission and removes media only after durable save', async () => {
  const h = harness({ permissions: ['member_banner_manage'] });
  h.db.profiles.alice.banner = '/uploads/alice-banner.webp';
  const result = await h.invoke('DELETE', '/api/admin/member-banner/:name', { params: { name: 'alice' } });
  assert.equal(result.status, 200);
  assert.equal(h.db.profiles.alice.banner, '');
  assert.deepEqual(h.removed, ['/uploads/alice-banner.webp']);

  const failed = harness({ permissions: ['member_banner_manage'] });
  failed.db.profiles.alice.banner = '/uploads/alice-banner.webp';
  failed.state.failSave = true;
  const failure = await failed.invoke('DELETE', '/api/admin/member-banner/:name', { params: { name: 'alice' } });
  assert.equal(failure.status, 500);
  assert.equal(failed.db.profiles.alice.banner, '/uploads/alice-banner.webp');
  assert.deepEqual(failed.removed, []);
});

test('admin profile edits validate colors and broadcast only after durable commit', async () => {
  const h = harness();
  const result = await h.invoke('PATCH', '/api/admin/profile/:name', {
    params: { name: 'alice' },
    body: { displayName: 'Alice new', nameColor: '#abcdef' }
  });
  assert.equal(result.status, 200);
  assert.equal(h.db.profiles.alice.displayName, 'Alice new');
  assert.equal(h.events[0][0], 'profile-changed');
  assert.equal(h.events.length, 1);
  const invalid = await h.invoke('PATCH', '/api/admin/profile/:name', {
    params: { name: 'alice' }, body: { fontColor: 'red' }
  });
  assert.equal(invalid.status, 400);
  assert.equal(h.state.saves, 1);
});

test('admin profile save failure restores the complete previous profile and emits nothing', async () => {
  const h = harness();
  const before = { ...h.db.profiles.alice };
  h.state.failSave = true;
  const result = await h.invoke('PATCH', '/api/admin/profile/:name', {
    params: { name: 'alice' }, body: { displayName: 'Changed' }
  });
  assert.equal(result.status, 500);
  assert.deepEqual(h.db.profiles.alice, before);
  assert.equal(h.events.length, 0);
});

test('admin cannot edit the owner profile and the attempt is audited', async () => {
  const h = harness();
  const result = await h.invoke('PATCH', '/api/admin/profile/:name', {
    params: { name: 'owner' }, body: { displayName: 'Hijack' }
  });
  assert.equal(result.status, 403);
  assert.deepEqual(h.state.ownerProtected, ['تغيير زخرفة اسمك']);
  assert.equal(h.state.saves, 0);
});

test('member stats enforce permission and range before saving', async () => {
  const h = harness({ permissions: ['grant_likes'] });
  const denied = await h.invoke('PATCH', '/api/admin/member-stats/:name', {
    params: { name: 'alice' }, body: { field: 'points', value: 20 }
  });
  assert.equal(denied.status, 403);
  const invalid = await h.invoke('PATCH', '/api/admin/member-stats/:name', {
    params: { name: 'alice' }, body: { field: 'likes', value: 1000001 }
  });
  assert.equal(invalid.status, 400);
  assert.equal(h.state.saves, 0);
});

test('member stats revalidate the exact permission after waiting for persistence', async () => {
  const h = harness({ permissions: ['grant_likes'], revokePermissionOnQueue: 'grant_likes' });
  const result = await h.invoke('PATCH', '/api/admin/member-stats/:name', {
    params: { name: 'alice' }, body: { field: 'likes', value: 99 }
  });
  assert.equal(result.status, 403);
  assert.equal(h.db.users.alice.likes, 12);
  assert.equal(h.state.saves, 0);
  assert.deepEqual(h.events, []);
  assert.equal(h.state.stateEmits, 0);
});

test('member stats reject a recipient who becomes higher-ranked while waiting for persistence', async () => {
  const h = harness({ becomeHigherRankOnQueue: true });
  const result = await h.invoke('PATCH', '/api/admin/member-stats/:name', {
    params: { name: 'alice' }, body: { field: 'likes', value: 99 }
  });
  assert.equal(result.status, 403);
  assert.equal(h.db.users.alice.likes, 12);
  assert.equal(h.state.saves, 0);
  assert.deepEqual(h.events, []);
  assert.equal(h.state.stateEmits, 0);
});

test('member stats rollback failed saves and emit only after commit', async () => {
  const h = harness();
  h.state.failSave = true;
  const failed = await h.invoke('PATCH', '/api/admin/member-stats/:name', {
    params: { name: 'alice' }, body: { field: 'likes', value: 99 }
  });
  assert.equal(failed.status, 500);
  assert.equal(h.db.users.alice.likes, 12);
  assert.equal(h.events.length, 0);
  h.state.failSave = false;
  const success = await h.invoke('PATCH', '/api/admin/member-stats/:name', {
    params: { name: 'alice' }, body: { field: 'likes', value: 99 }
  });
  assert.equal(success.status, 200);
  assert.equal(h.db.users.alice.likes, 99);
  assert.equal(h.events[0][0], 'likes-changed');
  assert.equal(h.state.stateEmits, 1);
});

test('admin avatar deletion preserves the owner and cleans old media only after commit', async () => {
  const h = harness();
  const denied = await h.invoke('DELETE', '/api/admin/avatar/:name', { params: { name: 'owner' } });
  assert.equal(denied.status, 403);
  assert.equal(h.removed.length, 0);
  const success = await h.invoke('DELETE', '/api/admin/avatar/:name', { params: { name: 'alice' } });
  assert.equal(success.status, 200);
  assert.equal(h.db.profiles.alice.avatar, '');
  assert.deepEqual(h.removed, ['/uploads/alice.webp']);
});

test('failed avatar deletion restores the previous image and keeps its file', async () => {
  const h = harness();
  h.state.failSave = true;
  const result = await h.invoke('DELETE', '/api/admin/avatar/:name', { params: { name: 'alice' } });
  assert.equal(result.status, 500);
  assert.equal(h.db.profiles.alice.avatar, '/uploads/alice.webp');
  assert.equal(h.removed.length, 0);
});

test('admin status updates enforce owner and hierarchy protections and roll back', async () => {
  const h = harness();
  const denied = await h.invoke('POST', '/api/admin/profile/status', {
    body: { name: 'owner', status: 'hidden' }
  });
  assert.equal(denied.status, 403);
  h.state.failSave = true;
  const failed = await h.invoke('POST', '/api/admin/profile/status', {
    body: { name: 'alice', status: 'Busy' }
  });
  assert.equal(failed.status, 500);
  assert.equal(h.db.profiles.alice.status, undefined);
  assert.equal(h.events.length, 0);
  h.state.failSave = false;
  const success = await h.invoke('POST', '/api/admin/profile/status', {
    body: { name: 'alice', status: 'Busy' }
  });
  assert.equal(success.status, 200);
  assert.equal(success.body.status, 'Busy');
  assert.equal(h.events[0][0], 'profile-changed');
});


test('profile edit, avatar deletion and status updates each require their own permission', async () => {
  const h = harness({ permissions: ['grant_likes', 'panel_access'] });
  assert.equal((await h.invoke('PATCH', '/api/admin/profile/:name', { params: { name: 'alice' }, body: { displayName: 'Changed' } })).status, 403);
  assert.equal((await h.invoke('DELETE', '/api/admin/avatar/:name', { params: { name: 'alice' } })).status, 403);
  assert.equal((await h.invoke('POST', '/api/admin/profile/status', { body: { name: 'alice', status: 'Busy' } })).status, 403);
  assert.equal(h.state.saves, 0);
  assert.deepEqual(h.events, []);
  assert.deepEqual(h.removed, []);
});

test('admin member privacy preferences require separate permissions and persist', async () => {
  const h = harness({ permissions: ['private_chat_manage'] });
  const forbidden = await h.invoke('PATCH', '/api/admin/member-preferences/:name', {
    params: { name: 'alice' }, body: { notificationsOpen: false }
  });
  assert.equal(forbidden.status, 403);
  const saved = await h.invoke('PATCH', '/api/admin/member-preferences/:name', {
    params: { name: 'alice' }, body: { privateOpen: false }
  });
  assert.equal(saved.status, 200);
  assert.equal(h.db.profiles.alice.privateOpen, false);
  assert.equal(h.events.at(-1)[0], 'profile-changed');
});

test('admin member privacy preferences protect owner and roll back failed saves', async () => {
  const h = harness({ permissions: ['private_chat_manage', 'member_notifications_manage'] });
  const owner = await h.invoke('PATCH', '/api/admin/member-preferences/:name', {
    params: { name: 'owner' }, body: { privateOpen: false }
  });
  assert.equal(owner.status, 403);
  h.state.failSave = true;
  const failed = await h.invoke('PATCH', '/api/admin/member-preferences/:name', {
    params: { name: 'alice' }, body: { notificationsOpen: false }
  });
  assert.equal(failed.status, 500);
  assert.equal(h.db.profiles.alice.notificationsOpen, undefined);
});

test('member account lock requires its own permission and protects the owner', async () => {
  const denied = harness({ permissions: ['profile_edit'] });
  assert.equal((await denied.invoke('PATCH', '/api/admin/member-account/:name', {
    params: { name: 'alice' }, body: { locked: true }
  })).status, 403);

  const protectedOwner = harness({ permissions: ['member_account_lock'] });
  assert.equal((await protectedOwner.invoke('PATCH', '/api/admin/member-account/:name', {
    params: { name: 'owner' }, body: { locked: true }
  })).status, 403);
  assert.equal(protectedOwner.db.users.owner.adminLocked, undefined);
});

test('locking a member commits lock state, revokes every session, and disconnects active sockets', async () => {
  const h = harness({ permissions: ['member_account_lock'] });
  const result = await h.invoke('PATCH', '/api/admin/member-account/:name', {
    params: { name: 'alice' }, body: { locked: true }
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.locked, true);
  assert.equal(result.body.revokedSessions, 1);
  assert.equal(h.db.users.alice.adminLocked, true);
  assert.equal(h.sessions.has('alice-session'), false);
  assert.equal(h.db.sessions['alice-session'], undefined);
  assert.deepEqual(h.socketEvents, [
    ['alice-session', 'kicked', { global: true, banned: false, reason: 'account-locked' }],
    ['alice-session', 'disconnect', true]
  ]);
});

test('failed member account lock save restores the account and all session records without disconnecting', async () => {
  const h = harness({ permissions: ['member_account_lock'] });
  h.state.failSave = true;
  const result = await h.invoke('PATCH', '/api/admin/member-account/:name', {
    params: { name: 'alice' }, body: { locked: true }
  });
  assert.equal(result.status, 500);
  assert.equal(h.db.users.alice.adminLocked, undefined);
  assert.equal(h.sessions.has('alice-session'), true);
  assert.equal(h.db.sessions['alice-session'].name, 'alice');
  assert.deepEqual(h.socketEvents, []);
});

test('unlocking a member restores future login eligibility without creating a session', async () => {
  const h = harness({ permissions: ['member_account_lock'] });
  h.db.users.alice.adminLocked = true;
  const result = await h.invoke('PATCH', '/api/admin/member-account/:name', {
    params: { name: 'alice' }, body: { locked: false }
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.locked, false);
  assert.equal(h.db.users.alice.adminLocked, false);
  assert.equal(h.socketEvents.length, 0);
});

test('member password reset requires its own permission, protects owner, and validates length', async () => {
  const denied = harness({ permissions: ['member_account_lock'] });
  assert.equal((await denied.invoke('PATCH', '/api/admin/member-password/:name', {
    params: { name: 'alice' }, body: { newPassword: 'new-password-123' }
  })).status, 403);

  const protectedOwner = harness({ permissions: ['member_password_reset'] });
  assert.equal((await protectedOwner.invoke('PATCH', '/api/admin/member-password/:name', {
    params: { name: 'owner' }, body: { newPassword: 'new-password-123' }
  })).status, 403);

  const invalid = harness({ permissions: ['member_password_reset'] });
  assert.equal((await invalid.invoke('PATCH', '/api/admin/member-password/:name', {
    params: { name: 'alice' }, body: { newPassword: 'short' }
  })).status, 400);
  assert.equal(invalid.state.saves, 0);
});

test('member password reset hashes new password, revokes sessions, and disconnects active sockets', async () => {
  const h = harness({ permissions: ['member_password_reset'] });
  h.db.users.alice.hash = 'old-hash';
  const result = await h.invoke('PATCH', '/api/admin/member-password/:name', {
    params: { name: 'alice' }, body: { newPassword: 'new-password-123' }
  });
  assert.equal(result.status, 200);
  assert.equal(h.db.users.alice.hash, 'bcrypt:12:new-password-123');
  assert.ok(h.db.users.alice.passwordChangedAt > 0);
  assert.equal(h.sessions.has('alice-session'), false);
  assert.equal(h.db.sessions['alice-session'], undefined);
  assert.deepEqual(h.socketEvents, [
    ['alice-session', 'kicked', { global: true, banned: false, reason: 'password-reset' }],
    ['alice-session', 'disconnect', true]
  ]);
});

test('failed member password reset restores hash, credential version, and sessions without disconnecting', async () => {
  const h = harness({ permissions: ['member_password_reset'] });
  h.db.users.alice.hash = 'old-hash';
  h.db.users.alice.passwordChangedAt = 123;
  h.state.failSave = true;
  const result = await h.invoke('PATCH', '/api/admin/member-password/:name', {
    params: { name: 'alice' }, body: { newPassword: 'new-password-123' }
  });
  assert.equal(result.status, 500);
  assert.equal(h.db.users.alice.hash, 'old-hash');
  assert.equal(h.db.users.alice.passwordChangedAt, 123);
  assert.equal(h.sessions.has('alice-session'), true);
  assert.equal(h.db.sessions['alice-session'].name, 'alice');
  assert.deepEqual(h.socketEvents, []);
});

test('member reconnect requires its own permission and only targets connected non-owner members', async () => {
  const denied = harness({ permissions: ['member_account_lock'] });
  assert.equal((await denied.invoke('POST', '/api/admin/member-reconnect/:name', {
    params: { name: 'alice' }, body: { name: 'alice' }
  })).status, 403);

  const owner = harness({ permissions: ['member_reconnect'] });
  assert.equal((await owner.invoke('POST', '/api/admin/member-reconnect/:name', {
    params: { name: 'owner' }, body: { name: 'owner' }
  })).status, 403);

  const h = harness({ permissions: ['member_reconnect'] });
  const result = await h.invoke('POST', '/api/admin/member-reconnect/:name', {
    params: { name: 'alice' }, body: { name: 'alice' }
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.requested, 1);
  assert.deepEqual(h.socketEvents, [['alice-session', 'admin-force-reconnect', { requestedAt: h.socketEvents[0][2].requestedAt }]]);
  assert.equal(h.sessions.has('alice-session'), true);
  assert.equal(h.db.sessions['alice-session'].name, 'alice');
});

test('member reconnect reports offline targets without mutating their sessions', async () => {
  const h = harness({ permissions: ['member_reconnect'], socketUsers: [] });
  const result = await h.invoke('POST', '/api/admin/member-reconnect/:name', {
    params: { name: 'alice' }, body: { name: 'alice' }
  });
  assert.equal(result.status, 409);
  assert.equal(h.sessions.has('alice-session'), true);
  assert.deepEqual(h.socketEvents, []);
});

test('global reconnect is owner-only and requests reconnect for every active socket without revoking sessions', async () => {
  const denied = harness({ permissions: ['member_reconnect'] });
  const deniedResult = await denied.invoke('POST', '/api/admin/reconnect-all', { user: { name: 'moderator', role: 'admin' } });
  assert.equal(deniedResult.status, 403);
  assert.deepEqual(denied.socketEvents, []);

  const h = harness({ permissions: ['member_reconnect'], socketUsers: [
    ['alice-session', { name: 'alice', room: 'public' }],
    ['guest-session', { name: 'guest', room: 'room-1' }]
  ] });
  const result = await h.invoke('POST', '/api/admin/reconnect-all', { user: { name: 'owner', role: 'owner' } });
  assert.equal(result.status, 200);
  assert.equal(result.body.requested, 2);
  assert.deepEqual(h.socketEvents.map(event => event.slice(0, 2)), [
    ['alice-session', 'admin-force-reconnect'],
    ['guest-session', 'admin-force-reconnect']
  ]);
  assert.equal(h.sessions.has('alice-session'), true);
  assert.equal(h.db.sessions['alice-session'].name, 'alice');
});

test('member points require a dedicated permission and panel_access alone cannot change them', async () => {
  const panelOnly = harness({ permissions: ['panel_access'] });
  const denied = await panelOnly.invoke('PATCH', '/api/admin/member-stats/:name', {
    params: { name: 'alice' }, body: { field: 'points', value: 20 }
  });
  assert.equal(denied.status, 403);
  assert.equal(panelOnly.db.users.alice.points, 3);
  assert.equal(panelOnly.state.saves, 0);

  const allowed = harness({ permissions: ['member_points_manage'] });
  const saved = await allowed.invoke('PATCH', '/api/admin/member-stats/:name', {
    params: { name: 'alice' }, body: { field: 'points', value: 20 }
  });
  assert.equal(saved.status, 200);
  assert.equal(allowed.db.users.alice.points, 20);
  assert.equal(allowed.events[0][0], 'member-stats-changed');
  const likesDenied = await allowed.invoke('PATCH', '/api/admin/member-stats/:name', {
    params: { name: 'alice' }, body: { field: 'likes', value: 99 }
  });
  assert.equal(likesDenied.status, 403);
});
