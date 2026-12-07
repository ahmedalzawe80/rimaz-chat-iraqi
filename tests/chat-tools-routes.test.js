'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerChatToolsRoutes } = require('../lib/admin/chat-tools-routes');

function harness(overrides = {}) {
  const routes = [];
  const app = {};
  for (const method of ['get', 'post', 'put']) app[method] = (path, ...handlers) => routes.push({ method, path, handlers });
  const noop = () => {};
  const state = { removed: [], uploadParses: 0, permissionAllowed: true, revokePermissionOnTransaction: false };
  const uploadMiddleware = () => (_req, _res, next) => { state.uploadParses++; next(); };
  const db = {
    chatShortcuts: [{ id: 's1', title: 'س١', text: 'سلام' }],
    customSmileys: [{ id: 'm1', icon: '🙂', name: 'ابتسامة', shortcut: 'ض١' }],
    giftCatalog: [{ id: 'g1' }], vipGiftCatalog: [{ id: 'v1' }]
  };
  const deps = {
    requireAuth: noop, requireAdmin: noop, db, hasPermission: () => state.permissionAllowed, siteModuleEnabled: () => true,
    uploadSmallImage: { single: uploadMiddleware }, validateUploadedContent: () => (_req, _res, next) => next(),
    removeUploadedFile: file => { if (file) state.removed.push(file.filename); }, crypto: { randomUUID: () => 'new-id' },
    withChatPersistenceTransaction: async fn => { if (state.revokePermissionOnTransaction) state.permissionAllowed = false; return fn(); }, saveAsync: async () => {},
    removePublicUploadIfUnreferenced: noop, logger: { error: noop }, ...overrides
  };
  registerChatToolsRoutes(app, deps);
  return { routes, db, deps, state };
}

function response() {
  return {
    statusCode: 200, body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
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

test('chat-tools read, smiley upload and catalog update routes are registered together', () => {
  const { routes } = harness();
  assert.deepEqual(routes.map(route => route.path), [
    '/api/chat-tools', '/api/admin/chat-tools/smiley-upload', '/api/admin/chat-tools'
  ]);
  assert.ok(routes.every(route => route.handlers.length > 0));
});

test('chat-tools read exposes gifts only when the account has the gifts permission', () => {
  const { routes } = harness({ hasPermission: (_user, permission) => permission === 'gifts' });
  const route = routes.find(item => item.path === '/api/chat-tools');
  const res = response();
  route.handlers[1]({ user: {} }, res);
  assert.equal(res.body.gifts.length, 1);
  assert.equal(res.body.vipGifts.length, 1);

  const hidden = harness({ hasPermission: () => false });
  const hiddenRes = response();
  hidden.routes.find(item => item.path === '/api/chat-tools').handlers[1]({ user: {} }, hiddenRes);
  assert.deepEqual(hiddenRes.body.gifts, []);
  assert.deepEqual(hiddenRes.body.vipGifts, []);
});

test('chat-tools read hides both gift catalogs when the site gift module is disabled', () => {
  const { routes } = harness({ siteModuleEnabled: () => false });
  const route = routes.find(item => item.path === '/api/chat-tools');
  const res = response();
  route.handlers[1]({ user: {} }, res);
  assert.deepEqual(res.body.gifts, []);
  assert.deepEqual(res.body.vipGifts, []);
  assert.equal(res.body.shortcuts.length, 1);
  assert.equal(res.body.smileys.length, 1);
});

test('chat-tools catalog update restores both catalogs when durable save fails', async () => {
  const { routes, db } = harness({ saveAsync: async () => { throw new Error('disk full'); } });
  const beforeShortcuts = db.chatShortcuts;
  const beforeSmileys = db.customSmileys;
  const route = routes.find(item => item.path === '/api/admin/chat-tools');
  const res = response();
  await route.handlers[1]({
    user: {},
    body: {
      shortcuts: [{ id: 's2', title: 'س٢', text: 'مرحبا' }],
      smileys: [{ id: 'm2', icon: '😄', name: 'فرح', shortcut: 'ف١' }]
    }
  }, res);
  assert.equal(res.statusCode, 500);
  assert.equal(db.chatShortcuts, beforeShortcuts);
  assert.equal(db.customSmileys, beforeSmileys);
});

test('chat-tools catalog update rechecks each changed capability inside the persistence lock', async () => {
  const h = harness();
  h.state.revokePermissionOnTransaction = true;
  const route = h.routes.find(item => item.path === '/api/admin/chat-tools');
  const beforeShortcuts = h.db.chatShortcuts;
  const beforeSmileys = h.db.customSmileys;
  const res = response();
  await route.handlers[1]({
    user: {},
    body: {
      shortcuts: [{ id: 's2', title: 'س٢', text: 'مرحبا' }],
      smileys: [{ id: 'm2', icon: '😄', name: 'فرح', shortcut: 'ف١' }]
    }
  }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(h.db.chatShortcuts, beforeShortcuts);
  assert.equal(h.db.customSmileys, beforeSmileys);
});

test('chat-tools refuses an accidental empty smiley catalog unless explicitly confirmed', async () => {
  const { routes, db } = harness();
  const route = routes.find(item => item.path === '/api/admin/chat-tools');
  const res = response();
  await route.handlers[1]({ user: {}, body: { shortcuts: db.chatShortcuts, smileys: [] } }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(db.customSmileys.length, 1);
});


test('smiley upload removes the file if smileys_manage is revoked during multipart parsing', async () => {
  let checks = 0;
  const h = harness({
    hasPermission: (_user, permission) => permission === 'smileys_manage' && ++checks === 1
  });
  const route = h.routes.find(item => item.path === '/api/admin/chat-tools/smiley-upload');
  const res = response();
  await runHandlers(route.handlers, 1, {
    user: {}, body: { name: 'new smiley', shortcut: 'ف١' },
    file: { filename: 'revoked-smiley.png', mimetype: 'image/png' }
  }, res);

  assert.equal(checks, 2);
  assert.equal(h.state.uploadParses, 1);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(h.state.removed, ['revoked-smiley.png']);
  assert.equal(h.db.customSmileys.length, 1);
});

test('smiley upload rechecks permission when its persistence transaction is dequeued', async () => {
  let checks = 0;
  const h = harness({
    hasPermission: (_user, permission) => permission === 'smileys_manage' && ++checks <= 2
  });
  const route = h.routes.find(item => item.path === '/api/admin/chat-tools/smiley-upload');
  const res = response();
  await runHandlers(route.handlers, 1, {
    user: {}, body: { name: 'new smiley', shortcut: 'ف٢' },
    file: { filename: 'queued-revoked-smiley.png', mimetype: 'image/png' }
  }, res);

  assert.equal(checks, 3);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(h.state.removed, ['queued-revoked-smiley.png']);
  assert.equal(h.db.customSmileys.length, 1);
});

test('smiley image upload checks smileys_manage before multipart processing', async () => {
  const { routes } = harness({ hasPermission: () => false });
  const route = routes.find(item => item.path === '/api/admin/chat-tools/smiley-upload');
  const res = response();
  let continued = false;
  await route.handlers[1]({ user: {} }, res, () => { continued = true; });
  assert.equal(res.statusCode, 403);
  assert.equal(continued, false);
});

test('chat-tools rejects duplicate shortcut titles on the server', async () => {
  const h = harness();
  const route = h.routes.find(item => item.path === '/api/admin/chat-tools');
  const previous = h.db.chatShortcuts;
  const res = response();
  await route.handlers[1]({ user: {}, body: {
    shortcuts: [
      { id: 's2', title: 'مرحبا', text: 'أهلاً' },
      { id: 's3', title: '  مرحبا  ', text: 'هلا' }
    ],
    smileys: h.db.customSmileys
  } }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(h.db.chatShortcuts, previous);
});

test('chat-tools rejects duplicate smiley shortcuts including Arabic and Persian digit variants', async () => {
  const h = harness();
  const route = h.routes.find(item => item.path === '/api/admin/chat-tools');
  const previous = h.db.customSmileys;
  const res = response();
  await route.handlers[1]({ user: {}, body: {
    shortcuts: h.db.chatShortcuts,
    smileys: [
      { id: 'm2', icon: '🙂', name: 'واحد', shortcut: 'ض١' },
      { id: 'm3', icon: '😄', name: 'اثنان', shortcut: 'ض۱' }
    ]
  } }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(h.db.customSmileys, previous);
});

test('chat-tools rejects duplicate identifiers before mutating either catalog', async () => {
  const h = harness();
  const route = h.routes.find(item => item.path === '/api/admin/chat-tools');
  const previousShortcuts = h.db.chatShortcuts;
  const previousSmileys = h.db.customSmileys;
  const res = response();
  await route.handlers[1]({ user: {}, body: {
    shortcuts: [
      { id: 'same', title: 'واحد', text: 'أ' },
      { id: 'same', title: 'اثنان', text: 'ب' }
    ],
    smileys: h.db.customSmileys
  } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(h.db.chatShortcuts, previousShortcuts);
  assert.equal(h.db.customSmileys, previousSmileys);
});


test('chat-tools treats internal whitespace variants as the same shortcut title', async () => {
  const h = harness();
  const route = h.routes.find(item => item.path === '/api/admin/chat-tools');
  const previous = h.db.chatShortcuts;
  const res = response();
  await route.handlers[1]({ user: {}, body: {
    shortcuts: [
      { id: 's2', title: 'رسالة   ترحيب', text: 'أهلاً' },
      { id: 's3', title: 'رسالة\tترحيب', text: 'هلا' }
    ],
    smileys: h.db.customSmileys
  } }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(h.db.chatShortcuts, previous);
});

test('smiley upload rejects Arabic/Persian digit aliases already used in the catalog', async () => {
  const h = harness();
  const route = h.routes.find(item => item.path === '/api/admin/chat-tools/smiley-upload');
  const res = response();
  await runHandlers(route.handlers, 1, {
    user: {}, body: { name: 'duplicate', shortcut: 'ض۱' },
    file: { filename: 'duplicate-smiley.png', mimetype: 'image/png' }
  }, res);

  assert.equal(res.statusCode, 409);
  assert.deepEqual(h.state.removed, ['duplicate-smiley.png']);
  assert.equal(h.db.customSmileys.length, 1);
  assert.equal(h.db.customSmileys[0].shortcut, 'ض١');
});
