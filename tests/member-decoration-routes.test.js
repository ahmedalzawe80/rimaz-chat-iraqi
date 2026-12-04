'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMemberDecorationRoutes } = require('../lib/admin/member-decoration-routes');
const { createCommittedSave } = require('../lib/persistence/database-async-saver');

function createHarness(overrides = {}) {
  const routes = [];
  const app = {};
  for (const method of ['get', 'post', 'put', 'delete']) {
    app[method] = (path, ...handlers) => routes.push({ method, path, handlers });
  }
  const noop = () => {};
  const definition = { id: 'member', name: 'عضو', level: 1 };
  const db = {
    rankArtCatalog: [{ id: 'art-1', name: 'شارة', image: '/uploads/art.png', mime: 'image/png' }],
    rankDefinitions: [definition],
    profiles: { target: {} }
  };
  const deps = {
    requireAdmin: noop, isOwner: () => false, hasPermission: () => true,
    canManageRankArt: () => true, RANK_PERMISSION_PROFILES: ['member'],
    rankDefinition: () => definition, db, cleanName: String,
    removeUploadedFile: noop, uploadSmallImage: { single: () => noop },
    validateUploadedContent: () => noop, crypto: { randomUUID: () => 'new-id' },
    withChatPersistenceTransaction: async fn => fn(), saveAsync: async () => true,
    logger: { error: noop }, io: { emit: noop }, removePublicUploadIfUnreferenced: noop,
    emitState: noop, uploadImage: { single: () => noop }, accountKey: String,
    getUser: () => ({ name: 'target', role: 'member' }), getGuest: () => null,
    isOwnerName: () => false, notifyOwnerProtectedAttempt: noop,
    denyHigherRankTarget: () => false, profile: () => db.profiles.target,
    ...overrides,
    saveAsync: createCommittedSave(overrides.saveAsync || (async () => true))
  };
  registerMemberDecorationRoutes(app, deps);
  return { routes, deps, db, definition };
}

function response() {
  return {
    statusCode: 200, body: null, headers: {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    set(name, value) { this.headers[name] = value; return this; }
  };
}

test('rank artwork, chat banners and member decoration endpoints are registered as one domain boundary', () => {
  const { routes } = createHarness();
  assert.deepEqual(routes.map(route => route.path), [
    '/api/admin/rank-art', '/api/admin/rank-art/upload', '/api/admin/rank-art/assign',
    '/api/admin/rank-art/:id', '/api/admin/chat-banners', '/api/admin/chat-banners/:rank',
    '/api/admin/chat-banners/:rank', '/api/admin/member-decoration'
  ]);
  assert.ok(routes.every(route => route.handlers.length > 0));
});

test('rank artwork listing retains the separate rank-art/member-decoration access policy', () => {
  const { routes } = createHarness({ canManageRankArt: () => false });
  const route = routes.find(item => item.path === '/api/admin/rank-art');
  const res = response();
  route.handlers[1]({ user: {} }, res);
  assert.equal(res.statusCode, 403);

  const allowed = createHarness({
    canManageRankArt: () => true,
    db: {
      rankArtCatalog: [{ id: 'art-1', name: 'شارة', image: '/uploads/art.png', mime: 'image/png' }],
      rankDefinitions: [{ id: 'member', name: 'عضو', artId: 'art-1', artUrl: '/uploads/art.png' }]
    }
  });
  const allowedRes = response();
  allowed.routes.find(item => item.path === '/api/admin/rank-art').handlers[1]({ user: {} }, allowedRes);
  assert.equal(allowedRes.statusCode, 200);
  assert.equal(allowedRes.headers['Cache-Control'], 'no-store');
  assert.equal(allowedRes.body.items.length, 1);
});

test('rank-art assignment restores the previous rank artwork when durable persistence fails', async () => {
  const definition = { id: 'member', artId: 'old-id', artUrl: '/uploads/old.png' };
  const { routes } = createHarness({
    rankDefinition: () => definition,
    saveAsync: async () => { throw new Error('disk full'); }
  });
  const route = routes.find(item => item.path === '/api/admin/rank-art/assign');
  const res = response();
  await route.handlers[1]({ user: {}, body: { rank: 'member', artId: 'art-1' } }, res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(definition, { id: 'member', artId: 'old-id', artUrl: '/uploads/old.png' });
});

test('member-decoration route remains protected by its dedicated permission before target mutation', async () => {
  const { routes } = createHarness({ hasPermission: () => false });
  const route = routes.find(item => item.path === '/api/admin/member-decoration');
  const res = response();
  await route.handlers[1]({ user: {}, body: { name: 'target', artId: 'art-1' } }, res);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body, { error: 'ما عندك صلاحية تخصيص زخرفة الأعضاء' });
});


test('rank-art assignment rolls back when async persistence reports a superseded snapshot', async () => {
  const definition = { id: 'member', artId: 'old-id', artUrl: '/uploads/old.png' };
  const events = [];
  const { routes } = createHarness({
    rankDefinition: () => definition,
    saveAsync: async () => false,
    io: { emit: (...args) => events.push(args) }
  });
  const route = routes.find(item => item.path === '/api/admin/rank-art/assign');
  const res = response();
  await route.handlers[1]({ user: {}, body: { rank: 'member', artId: 'art-1' } }, res);

  assert.equal(res.statusCode, 500);
  assert.deepEqual(definition, { id: 'member', artId: 'old-id', artUrl: '/uploads/old.png' });
  assert.deepEqual(events, []);
});


test('chat banner deletion requires chat_banners_manage', async () => {
  const { routes, definition } = createHarness({ hasPermission: () => false });
  definition.bannerUrl = '/uploads/banner.png';
  const route = routes.find(item => item.method === 'delete' && item.path === '/api/admin/chat-banners/:rank');
  const res = response();
  await route.handlers[1]({ user: {}, params: { rank: 'member' } }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(definition.bannerUrl, '/uploads/banner.png');
});
