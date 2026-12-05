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
    }
  };
  const permissions = new Set(options.permissions || ['grant_likes', 'panel_access', 'profile_edit', 'avatar_delete', 'member_status_manage']);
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
    withChatPersistenceTransaction: work => work(),
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk unavailable'); },
    io: { emit: (...args) => events.push(args) },
    hasPermission: (_user, permission) => permissions.has(permission),
    level: likes => Math.floor(likes / 10),
    emitState: () => { state.stateEmits++; },
    removePublicUploadIfUnreferenced: path => removed.push(path),
    defaultStatus: () => 'متاح',
    roleOf: user => user?.role || 'member',
    env: {},
    db,
    logger: { error: (...args) => logs.push(args) }
  });

  async function invoke(method, path, { user = { name: 'moderator', role: 'admin' }, body = {}, params = {} } = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route registered: ' + method + ' ' + path);
    const req = { user, body, params };
    const result = { status: 200, body: null };
    const res = {
      status(code) { result.status = code; return this; },
      json(value) { result.body = value; return this; }
    };
    await handlers[handlers.length - 1](req, res);
    return result;
  }
  return { invoke, db, events, removed, logs, state };
}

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
