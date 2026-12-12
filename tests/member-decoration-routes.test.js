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
  const state = { removed: [], uploadParses: 0 };
  const uploadMiddleware = () => (_req, _res, next) => { state.uploadParses++; next(); };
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
    removeUploadedFile: file => { if (file) state.removed.push(file.filename); }, uploadSmallImage: { single: uploadMiddleware },
    validateUploadedContent: () => (_req, _res, next) => next(), crypto: { randomUUID: () => 'new-id' },
    withChatPersistenceTransaction: async fn => fn(), saveAsync: async () => true,
    logger: { error: noop }, io: { emit: noop }, removePublicUploadIfUnreferenced: noop,
    emitState: noop, uploadImage: { single: uploadMiddleware }, accountKey: String,
    getUser: () => ({ name: 'target', role: 'member' }), getGuest: () => null,
    isOwnerName: () => false, notifyOwnerProtectedAttempt: noop,
    denyHigherRankTarget: () => false, profile: () => db.profiles.target,
    ...overrides,
    saveAsync: createCommittedSave(overrides.saveAsync || (async () => true))
  };
  registerMemberDecorationRoutes(app, deps);
  return { routes, deps, db, definition, state };
}

async function runHandlers(handlers, start, req, res) {
  async function run(index) {
    if (index >= handlers.length) return;
    let called = false, nextPromise;
    const next = error => {
      if (error) throw error;
      called = true;
      nextPromise = run(index + 1);
      return nextPromise;
    };
    await handlers[index](req, res, next);
    if (called) await nextPromise;
  }
  await run(start);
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


test('rank-art upload removes the file if its permission is revoked during multipart parsing', async () => {
  let checks = 0;
  const h = createHarness({
    hasPermission: (_user, permission) => permission === 'rank_art_manage' && ++checks === 1
  });
  const route = h.routes.find(item => item.path === '/api/admin/rank-art/upload');
  const res = response();
  await runHandlers(route.handlers, 1, {
    user: { name: 'admin' }, body: { name: 'new art' },
    file: { filename: 'revoked-art.png', mimetype: 'image/png' }
  }, res);

  assert.equal(checks, 2);
  assert.equal(h.state.uploadParses, 1);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(h.state.removed, ['revoked-art.png']);
  assert.equal(h.db.rankArtCatalog.length, 1);
});

test('chat-banner upload removes the file if its permission is revoked during multipart parsing', async () => {
  let checks = 0;
  const h = createHarness({
    hasPermission: (_user, permission) => permission === 'chat_banners_manage' && ++checks === 1
  });
  const route = h.routes.find(item => item.method === 'post' && item.path === '/api/admin/chat-banners/:rank');
  const res = response();
  await runHandlers(route.handlers, 1, {
    user: { name: 'admin' }, params: { rank: 'member' }, body: {},
    file: { filename: 'revoked-banner.png', mimetype: 'image/png' }
  }, res);

  assert.equal(checks, 2);
  assert.equal(h.state.uploadParses, 1);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(h.state.removed, ['revoked-banner.png']);
  assert.equal(h.definition.bannerUrl, undefined);
});

test('rank-art upload rechecks permission when its persistence transaction is dequeued', async () => {
  let checks = 0;
  const h = createHarness({
    hasPermission: (_user, permission) => permission === 'rank_art_manage' && ++checks <= 2
  });
  const route = h.routes.find(item => item.path === '/api/admin/rank-art/upload');
  const res = response();
  await runHandlers(route.handlers, 1, {
    user: { name: 'admin' }, body: {},
    file: { filename: 'queued-revoked-art.png', mimetype: 'image/png' }
  }, res);

  assert.equal(checks, 3);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(h.state.removed, ['queued-revoked-art.png']);
  assert.equal(h.db.rankArtCatalog.length, 1);
});

test('chat-banner upload rechecks permission when its persistence transaction is dequeued', async () => {
  let checks = 0;
  const h = createHarness({
    hasPermission: (_user, permission) => permission === 'chat_banners_manage' && ++checks <= 2
  });
  const route = h.routes.find(item => item.method === 'post' && item.path === '/api/admin/chat-banners/:rank');
  const res = response();
  await runHandlers(route.handlers, 1, {
    user: { name: 'admin' }, params: { rank: 'member' }, body: {},
    file: { filename: 'queued-revoked-banner.png', mimetype: 'image/png' }
  }, res);

  assert.equal(checks, 3);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(h.state.removed, ['queued-revoked-banner.png']);
  assert.equal(h.definition.bannerUrl, undefined);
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




test('decoration mutations reject permissions revoked while waiting for persistence', async () => {
  const scenarios = [
    {
      path: '/api/admin/rank-art/assign',
      request: { body: { rank: 'member', artId: 'art-1' } },
      permission: 'rank_art_manage'
    },
    {
      path: '/api/admin/rank-art/:id',
      request: { params: { id: 'art-1' } },
      permission: 'rank_art_manage'
    },
    {
      path: '/api/admin/chat-banners/:rank',
      method: 'delete',
      request: { params: { rank: 'member' } },
      permission: 'chat_banners_manage',
      prepare(h) { h.definition.bannerUrl = '/uploads/banner.png'; }
    },
    {
      path: '/api/admin/member-decoration',
      request: { body: { name: 'target', artId: 'art-1' } },
      permission: 'member_decoration_manage'
    }
  ];

  for (const scenario of scenarios) {
    let checks = 0;
    const h = createHarness({
      hasPermission: (_user, permission) => permission === scenario.permission && ++checks === 1
    });
    scenario.prepare?.(h);
    const route = h.routes.find(item => item.path === scenario.path && (!scenario.method || item.method === scenario.method));
    const res = response();
    const previousCatalog = h.db.rankArtCatalog;
    const previousProfile = { ...h.db.profiles.target };
    const previousBanner = h.definition.bannerUrl;
    await route.handlers.at(-1)({ user: { name: 'admin' }, body: {}, params: {}, ...scenario.request }, res);
    assert.equal(res.statusCode, 403, scenario.path);
    assert.equal(checks, 2, scenario.path);
    assert.equal(h.db.rankArtCatalog, previousCatalog, scenario.path);
    assert.deepEqual(h.db.profiles.target, previousProfile, scenario.path);
    assert.equal(h.definition.bannerUrl, previousBanner, scenario.path);
  }
});

test('rank-art upload appends only the uploaded asset to the existing catalog', async () => {
  const h = createHarness();
  const route = h.routes.find(item => item.path === '/api/admin/rank-art/upload');
  const res = response();
  await runHandlers(route.handlers, 1, {
    user: { name: 'owner' }, body: { name: 'شارة جديدة' },
    file: { filename: 'new-art.png', mimetype: 'image/png' }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(h.db.rankArtCatalog.length, 2);
  assert.equal(h.db.rankArtCatalog[0].id, 'art-1');
  assert.equal(h.db.rankArtCatalog[1].id, 'new-id');
  assert.equal(h.db.rankArtCatalog[1].name, 'شارة جديدة');
  assert.equal(h.db.rankArtCatalog[1].image, '/uploads/new-art.png');
  assert.deepEqual(h.state.removed, []);
});

test('rank-art upload rolls back the catalog and removes the uploaded file when persistence fails', async () => {
  const h = createHarness({ saveAsync: async () => { throw new Error('disk full'); } });
  const before = structuredClone(h.db.rankArtCatalog);
  const route = h.routes.find(item => item.path === '/api/admin/rank-art/upload');
  const res = response();
  await runHandlers(route.handlers, 1, {
    user: { name: 'owner' }, body: { name: 'غير محفوظ' },
    file: { filename: 'failed-art.png', mimetype: 'image/png' }
  }, res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(h.db.rankArtCatalog, before);
  assert.deepEqual(h.state.removed, ['failed-art.png']);
});

test('rank-art deletion rolls back catalog, rank and member references when persistence fails', async () => {
  const h = createHarness({ saveAsync: async () => { throw new Error('disk full'); } });
  h.definition.artId = 'art-1';
  h.definition.artUrl = '/uploads/art.png';
  h.db.profiles.target = {
    rank: 'member', customDecorationId: 'art-1', customDecorationImage: '/uploads/art.png',
    customDecorationName: 'شارة', rankGrantedArt: '/uploads/art.png'
  };
  const beforeCatalog = structuredClone(h.db.rankArtCatalog);
  const beforeProfile = structuredClone(h.db.profiles.target);
  const route = h.routes.find(item => item.method === 'delete' && item.path === '/api/admin/rank-art/:id');
  const res = response();
  await route.handlers[1]({ user: {}, params: { id: 'art-1' } }, res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(h.db.rankArtCatalog, beforeCatalog);
  assert.equal(h.definition.artId, 'art-1');
  assert.equal(h.definition.artUrl, '/uploads/art.png');
  assert.deepEqual(h.db.profiles.target, beforeProfile);
});

test('rank-art deletion removes only the selected catalog asset and its references, never the rank or member', async () => {
  const removed = [];
  const h = createHarness({ removePublicUploadIfUnreferenced: path => removed.push(path) });
  h.definition.artId = 'art-1';
  h.definition.artUrl = '/uploads/art.png';
  h.db.profiles.target = {
    rank: 'member', customDecorationId: 'art-1', customDecorationImage: '/uploads/art.png',
    customDecorationName: 'شارة', rankGrantedArt: '/uploads/art.png'
  };
  const route = h.routes.find(item => item.method === 'delete' && item.path === '/api/admin/rank-art/:id');
  const res = response();
  await route.handlers[1]({ user: {}, params: { id: 'art-1' } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(h.db.rankArtCatalog, []);
  assert.equal(h.db.rankDefinitions.length, 1);
  assert.equal(h.definition.id, 'member');
  assert.equal(h.definition.artId, undefined);
  assert.equal(h.db.profiles.target.rank, 'member');
  assert.equal(h.db.profiles.target.customDecorationId, undefined);
  assert.deepEqual(removed, ['/uploads/art.png']);
});


test('member decoration rejects a target promoted above the actor while queued', async () => {
  const h = createHarness({ higherRankTargetError: () => true });
  const before = { ...h.db.profiles.target };
  const route = h.routes.find(item => item.path === '/api/admin/member-decoration');
  const res = response();
  await route.handlers.at(-1)({ user: { name: 'admin' }, body: { name: 'target', artId: 'art-1' } }, res);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(h.db.profiles.target, before);
});
