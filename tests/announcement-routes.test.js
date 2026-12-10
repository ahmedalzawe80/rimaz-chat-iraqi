'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerAnnouncementRoutes } = require('../lib/admin/announcement-routes');

function setup(overrides = {}) {
  const routes = new Map();
  const events = [];
  const logs = [];
  const removedMedia = [];
  const db = {
    announcements: [{ id: 'announcement-1' }],
    messages: [{ id: 'message-1', media: { url: '/uploads/a.jpg' } }, { id: 'keep' }]
  };
  const app = {
    post(path, ...handlers) { routes.set('POST ' + path, handlers); },
    delete(path, ...handlers) { routes.set('DELETE ' + path, handlers); }
  };
  const state = { published: [], expiry: [], permanent: [], removedAnnouncements: [], saves: 0 };
  const deps = {
    requireAdmin: (_req, _res, next) => next(),
    hasPermission: () => true,
    crypto: { randomUUID: () => 'generated-id' },
    db,
    displayName: name => 'Display ' + name,
    roleOf: user => user.role || 'member',
    profile: () => ({ avatar: 'avatar' }),
    publishAnnouncement: async (item, options) => {
      const authorize = item._rankQuotaAuthorize;
      if (Object.prototype.hasOwnProperty.call(item, '_rankQuotaAuthorize')) delete item._rankQuotaAuthorize;
      if (typeof authorize === 'function' && !authorize()) {
        const error = new Error('permission revoked');
        error.code = 'ANNOUNCEMENT_PERMISSION_REVOKED';
        throw error;
      }
      state.published.push({ item, options });
      return [{}];
    },
    scheduleAnnouncementExpiry: item => state.expiry.push(item),
    schedulePermanentAnnouncement: item => state.permanent.push(item),
    removeAnnouncement: async id => { state.removedAnnouncements.push(id); return [{}]; },
    withChatPersistenceTransaction: async callback => callback(),
    saveAsync: async () => { state.saves++; },
    removePublicUploadIfUnreferenced: url => removedMedia.push(url),
    io: { emit: (...args) => events.push(args) },
    logger: { error: (...args) => logs.push(args) },
    ...overrides
  };
  registerAnnouncementRoutes(app, deps);
  async function call(method, path, req = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'missing route ' + method + ' ' + path);
    let result = { statusCode: 200, body: null };
    const res = {
      status(code) { result.statusCode = code; return this; },
      json(body) { result.body = body; return this; }
    };
    await handlers[handlers.length - 1]({
      body: {}, params: {}, user: { name: 'admin', role: 'admin' }, ...req
    }, res);
    return result;
  }
  return { routes, db, state, events, logs, removedMedia, call, deps };
}

test('announcement routes reject a non-function authorization dependency during registration', () => {
  assert.throws(() => setup({ hasPermission: {} }), /hasPermission must be a function/);
});

test('registers the three existing administrative announcement and message endpoints', () => {
  const h = setup();
  assert.deepEqual([...h.routes.keys()], [
    'POST /api/admin/broadcast',
    'DELETE /api/admin/announcement/:id',
    'DELETE /api/admin/message/:id'
  ]);
});

test('temporary broadcast publishes once and schedules expiry only after publication', async () => {
  const h = setup();
  const result = await h.call('POST', '/api/admin/broadcast', {
    body: { text: '  مرحباً  ', duration: '5m' }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(h.state.published.length, 1);
  assert.equal(h.state.published[0].item.duration, '15m');
  assert.equal(h.state.published[0].item.text, 'مرحباً');
  assert.deepEqual(h.state.published[0].options, { register: true });
  assert.equal(Object.hasOwn(h.state.published[0].item, '_rankQuotaAuthorize'), false);
  assert.deepEqual(h.state.published[0].item._rankQuotaActor, { name: 'admin', role: 'admin' });
  assert.equal(h.state.expiry.length, 1);
  assert.equal(h.state.permanent.length, 0);
});

test('broadcast rejects permission revoked while waiting for the persistence transaction', async () => {
  let permissionChecks = 0;
  const h = setup({ hasPermission: () => ++permissionChecks === 1 });
  const result = await h.call('POST', '/api/admin/broadcast', {
    body: { text: 'لا تنشر بعد سحب الصلاحية', duration: '15m' }
  });
  assert.equal(permissionChecks, 2);
  assert.equal(result.statusCode, 403);
  assert.equal(h.state.published.length, 0);
  assert.equal(h.state.expiry.length, 0);
  assert.equal(h.state.permanent.length, 0);
});

test('permanent broadcast normalizes title and schedules repetition after publication', async () => {
  const h = setup();
  const result = await h.call('POST', '/api/admin/broadcast', {
    body: { text: 'إعلان', title: '  عنوان  ', duration: 'permanent' }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.announcement.title, 'عنوان');
  assert.equal(result.body.announcement.from, 'الإدارة');
  assert.equal(h.state.permanent.length, 1);
  assert.equal(h.state.expiry.length, 0);
});

test('empty or failed publication never schedules an announcement', async () => {
  const h = setup({ publishAnnouncement: async () => [] });
  assert.equal((await h.call('POST', '/api/admin/broadcast', { body: { text: ' ' } })).statusCode, 400);
  assert.equal((await h.call('POST', '/api/admin/broadcast', { body: { text: 'hello' } })).statusCode, 500);
  assert.equal(h.state.expiry.length + h.state.permanent.length, 0);
  assert.equal(h.logs.length, 1);
});

test('announcement deletion delegates its durable transaction and reports prior existence', async () => {
  const h = setup();
  const result = await h.call('DELETE', '/api/admin/announcement/:id', { params: { id: 'announcement-1' } });
  assert.deepEqual(result.body, { ok: true, removedMessages: 1, existed: true });
  assert.deepEqual(h.state.removedAnnouncements, ['announcement-1']);
});

test('failed announcement deletion returns an error without claiming success', async () => {
  const h = setup({ removeAnnouncement: async () => { throw new Error('disk unavailable'); } });
  const result = await h.call('DELETE', '/api/admin/announcement/:id', { params: { id: 'announcement-1' } });
  assert.equal(result.statusCode, 500);
  assert.equal(h.logs.length, 1);
});

test('message deletion persists before cleaning media and broadcasting', async () => {
  const h = setup();
  const result = await h.call('DELETE', '/api/admin/message/:id', { params: { id: 'message-1' } });
  assert.deepEqual(result.body, { ok: true });
  assert.deepEqual(h.db.messages.map(item => item.id), ['keep']);
  assert.deepEqual(h.removedMedia, ['/uploads/a.jpg']);
  assert.deepEqual(h.events, [['message-deleted', { id: 'message-1' }]]);
  assert.equal(h.state.saves, 1);
});

test('failed message deletion restores the exact message array and skips side effects', async () => {
  const previous = [{ id: 'message-1', media: { url: '/uploads/a.jpg' } }, { id: 'keep' }];
  const h = setup({ saveAsync: async () => { throw new Error('disk unavailable'); } });
  h.db.messages = previous;
  const result = await h.call('DELETE', '/api/admin/message/:id', { params: { id: 'message-1' } });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.messages, previous);
  assert.deepEqual(h.removedMedia, []);
  assert.deepEqual(h.events, []);
});


test('broadcast, announcement deletion and message deletion enforce separate permissions', async () => {
  const h = setup({ hasPermission: () => false });
  assert.equal((await h.call('POST', '/api/admin/broadcast', { body: { text: 'hello' } })).statusCode, 403);
  assert.equal((await h.call('DELETE', '/api/admin/announcement/:id', { params: { id: 'announcement-1' } })).statusCode, 403);
  assert.equal((await h.call('DELETE', '/api/admin/message/:id', { params: { id: 'message-1' } })).statusCode, 403);
  assert.equal(h.state.published.length, 0);
  assert.deepEqual(h.state.removedAnnouncements, []);
  assert.equal(h.state.saves, 0);
  assert.deepEqual(h.events, []);
});


test('message deletion rejects permission revoked while waiting for persistence', async () => {
  let checks = 0;
  const h = setup({
    hasPermission: (_user, permission) => permission === 'messages_delete' && ++checks === 1
  });
  const previous = h.db.messages;
  const result = await h.call('DELETE', '/api/admin/message/:id', { params: { id: 'message-1' } });
  assert.equal(result.statusCode, 403);
  assert.equal(checks, 2);
  assert.equal(h.db.messages, previous);
  assert.equal(h.state.saves, 0);
  assert.deepEqual(h.removedMedia, []);
  assert.deepEqual(h.events, []);
});

test('announcement quota rejection is returned as HTTP 429 and is never scheduled', async () => {
  const error = new Error('Daily announcement quota exceeded');
  error.code = 'RANK_QUOTA_EXCEEDED';
  error.quota = { limit: 5, used: 5 };
  const h = setup({ publishAnnouncement: async (item, options) => { assert.equal(item._rankQuotaActor.name, 'admin'); assert.deepEqual(options, { register: true }); throw error; } });
  const result = await h.call('POST', '/api/admin/broadcast', { body: { text: 'إعلان جديد' } });
  assert.equal(result.statusCode, 429);
  assert.equal(result.body.limit, 5);
  assert.equal(h.state.expiry.length + h.state.permanent.length, 0);
});