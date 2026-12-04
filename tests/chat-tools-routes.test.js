'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerChatToolsRoutes } = require('../lib/admin/chat-tools-routes');

function harness(overrides = {}) {
  const routes = [];
  const app = {};
  for (const method of ['get', 'post', 'put']) app[method] = (path, ...handlers) => routes.push({ method, path, handlers });
  const noop = () => {};
  const db = {
    chatShortcuts: [{ id: 's1', title: 'س١', text: 'سلام' }],
    customSmileys: [{ id: 'm1', icon: '🙂', name: 'ابتسامة', shortcut: 'ض١' }],
    giftCatalog: [{ id: 'g1' }], vipGiftCatalog: [{ id: 'v1' }]
  };
  const deps = {
    requireAuth: noop, requireAdmin: noop, db, hasPermission: () => true,
    uploadSmallImage: { single: () => noop }, validateUploadedContent: () => noop,
    removeUploadedFile: noop, crypto: { randomUUID: () => 'new-id' },
    withChatPersistenceTransaction: async fn => fn(), saveAsync: async () => {},
    removePublicUploadIfUnreferenced: noop, logger: { error: noop }, ...overrides
  };
  registerChatToolsRoutes(app, deps);
  return { routes, db, deps };
}

function response() {
  return {
    statusCode: 200, body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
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

test('chat-tools refuses an accidental empty smiley catalog unless explicitly confirmed', async () => {
  const { routes, db } = harness();
  const route = routes.find(item => item.path === '/api/admin/chat-tools');
  const res = response();
  await route.handlers[1]({ user: {}, body: { shortcuts: db.chatShortcuts, smileys: [] } }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(db.customSmileys.length, 1);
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
