'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerWallRoutes } = require('../lib/chat/wall-routes');

function setup(overrides = {}) {
  const routes = new Map();
  const events = [];
  const denied = { permission: '' };
  let saves = 0;
  const db = {
    wall: [
      { id: 'old', from: 'other', at: 10, text: 'old' },
      { id: 'new', from: 'other', at: 30, text: 'new' }
    ],
    wallReadAt: {},
    wallEnabled: true,
    ...overrides.db
  };
  const app = {
    get(path, ...handlers) { routes.set(`GET ${path}`, handlers); },
    post(path, ...handlers) { routes.set(`POST ${path}`, handlers); }
  };
  const deps = {
    requireAuth: (_req, _res, next) => next(),
    requireAdmin: (_req, _res, next) => next(),
    hasPermission: (_user, permission) => permission !== denied.permission,
    db,
    siteModuleEnabled: () => true,
    keyName: value => String(value || '').trim().toLowerCase(),
    withChatPersistenceTransaction: fn => fn(),
    saveAsync: async () => { saves++; },
    cleanName: value => String(value || '').trim(),
    crypto: { randomUUID: () => 'generated-id' },
    appendWallPost: async post => { db.wall.push(post); return []; },
    io: { emit: (...args) => events.push(args) },
    denyHigherRankTarget: () => false,
    isOwnerName: () => false,
    isOwner: () => false,
    getUser: () => null,
    getGuest: () => null,
    removePublicUploadIfUnreferenced: () => {},
    ...overrides.deps
  };
  registerWallRoutes(app, deps);
  function response() {
    return {
      statusCode: 200,
      headers: {},
      body: undefined,
      status(code) { this.statusCode = code; return this; },
      set(name, value) { this.headers[name] = value; return this; },
      json(value) { this.body = value; return this; }
    };
  }
  async function call(method, path, req = {}) {
    const handlers = routes.get(`${method} ${path}`);
    assert.ok(handlers, `Missing route ${method} ${path}`);
    const res = response();
    await handlers[handlers.length - 1]({ body: {}, query: {}, params: {}, ...req }, res);
    return res;
  }
  return { routes, events, db, deps, call, denied, get saves() { return saves; } };
}

test('registers the existing wall endpoints without changing their paths', () => {
  const { routes } = setup();
  assert.deepEqual([...routes.keys()], [
    'GET /api/wall/status',
    'GET /api/wall/unread',
    'POST /api/wall/read',
    'GET /api/wall',
    'POST /api/wall',
    'POST /api/wall/like',
    'POST /api/admin/wall/control'
  ]);
});

test('wall feed keeps the account creation-time boundary and no-store policy', async () => {
  const { call } = setup();
  const res = await call('GET', '/api/wall', { user: { name: 'member', created: 20 } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.deepEqual(res.body.map(post => post.id), ['new']);
});

test('wall posting validates text, persists the post, and emits the existing event', async () => {
  const { call, db, events } = setup();
  const invalid = await call('POST', '/api/wall', { user: { name: 'member' }, body: { text: '  ' } });
  assert.equal(invalid.statusCode, 400);
  assert.equal(db.wall.length, 2);

  const res = await call('POST', '/api/wall', { user: { name: 'member' }, body: { text: ' hello ' } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    id: 'generated-id', from: 'member', text: 'hello', media: null,
    at: res.body.at, likes: 0
  });
  assert.equal(db.wall.length, 3);
  assert.deepEqual(events, [['wall-new', res.body]]);
});

test('wall likes are idempotent and only the first like is persisted and broadcast', async () => {
  let saves = 0;
  const { call, db, events } = setup({ deps: { saveAsync: async () => { saves++; } } });
  const first = await call('POST', '/api/wall/like', { user: { name: 'member' }, body: { id: 'new' } });
  const second = await call('POST', '/api/wall/like', { user: { name: 'MEMBER' }, body: { id: 'new' } });
  assert.deepEqual(first.body, { ok: true, liked: true, likes: 1 });
  assert.deepEqual(second.body, { ok: true, liked: false, likes: 1 });
  assert.equal(saves, 1);
  assert.deepEqual(db.wall[1].likedBy, ['member']);
  assert.deepEqual(events, [['wall-like', { id: 'new', likes: 1 }]]);
});

test('failed wall read persistence restores the previous read marker', async () => {
  const { call, db } = setup({
    db: { wallReadAt: { member: 15 } },
    deps: { saveAsync: async () => { throw new Error('disk unavailable'); } }
  });
  const res = await call('POST', '/api/wall/read', {
    user: { name: 'member', created: 0 },
    body: { throughAt: 50 }
  });
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.error, 'تعذر تحديث قراءة الحائط');
  assert.equal(db.wallReadAt.member, 15);
});


test('each wall administration action requires its own permission before mutation', async () => {
  const h = setup();
  const actions = [
    ['stop', 'wall_stop'],
    ['restart', 'wall_restart'],
    ['clear', 'wall_clear'],
    ['delete-user', 'wall_delete_user']
  ];
  for (const [action, permission] of actions) {
    h.denied.permission = permission;
    const result = await h.call('POST', '/api/admin/wall/control', {
      user: { name: 'moderator' },
      body: { action, name: 'other' }
    });
    assert.equal(result.statusCode, 403, permission + ' must be required');
  }
  assert.equal(h.db.wall.length, 2);
  assert.equal(h.db.wallEnabled, true);
  assert.equal(h.saves, 0);
  assert.deepEqual(h.events, []);
});
