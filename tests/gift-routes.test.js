'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerGiftRoutes, countGifImageFrames } = require('../lib/admin/gift-routes');

function gif(frames = 1) {
  const header = Buffer.from('GIF89a', 'ascii');
  const logicalScreen = Buffer.from([1, 0, 1, 0, 0, 0, 0]);
  const image = Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 1, 0, 0]);
  return Buffer.concat([header, logicalScreen, ...Array.from({ length: frames }, () => image), Buffer.from([0x3b])]);
}

test('GIF frame counter accepts valid animated GIF structure and rejects malformed input', () => {
  assert.equal(countGifImageFrames(gif(1)), 1);
  assert.equal(countGifImageFrames(gif(2)), 2);
  assert.equal(countGifImageFrames(Buffer.from('not a gif')), 0);
  assert.equal(countGifImageFrames(gif(2).subarray(0, 20)), 0);
  assert.equal(countGifImageFrames(null), 0);
});

test('gift and VIP routes are registered behind the extracted domain boundary', () => {
  const routes = [];
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const noop = () => {};
  const deps = {
    requireAdmin: noop, requireAuth: noop, siteModuleEnabled: () => true,
    hasPermission: () => true, accountKey: String, denyHigherRankTarget: () => false,
    cleanName: String, getUser: () => ({}), getGuest: () => null,
    isOwnerName: () => false, isOwner: () => false, keyName: String, db: { profiles: {}, users: {}, guests: {} },
    crypto: { randomBytes: () => Buffer.alloc(8), randomUUID: () => 'id' },
    denyBadgeForRank: () => false, withChatPersistenceTransaction: async fn => fn(),
    profile: () => ({}), saveAsync: async () => {}, emitToUser: noop, displayName: String,
    roleOf: () => 'member', io: { emit: noop }, emitState: noop,
    uploadSmallImage: { single: () => noop }, validateUploadedContent: () => noop,
    fs: { promises: { readFile: async () => gif(2) } }, path: { join: (...parts) => parts.join('/') },
    UP_DIR: '/tmp', removeUploadedFile: noop, removePublicUploadIfUnreferenced: noop
  };
  registerGiftRoutes(app, deps);
  assert.deepEqual(routes.map(route => route.path), [
    '/api/admin/gift', '/api/admin/gift/delete', '/api/admin/gifts/catalog/upload',
    '/api/admin/gifts/catalog/delete', '/api/admin/gift-vip', '/api/admin/vip/:name/revoke'
  ]);
  assert.ok(routes.every(route => route.handlers.length > 0));
});

test('gift catalog upload removes the file if its permission is revoked during multipart parsing', async () => {
  const routes = [];
  const removed = [];
  let permissionChecks = 0, uploadParses = 0, fileReads = 0;
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const next = (_req, _res, callback) => callback();
  registerGiftRoutes(app, {
    requireAdmin: next,
    requireAuth: next,
    siteModuleEnabled: () => true,
    hasPermission: (_user, permission) => permission === 'gift_catalog_manage' && ++permissionChecks === 1,
    accountKey: String,
    denyHigherRankTarget: () => false,
    cleanName: String,
    getUser: () => ({}),
    getGuest: () => null,
    isOwnerName: () => false,
    isOwner: () => false,
    keyName: String,
    db: { profiles: {}, users: {}, guests: {}, giftCatalog: [], vipGiftCatalog: [] },
    crypto: { randomBytes: () => Buffer.alloc(8), randomUUID: () => 'gift-id' },
    denyBadgeForRank: () => false,
    withChatPersistenceTransaction: async callback => callback(),
    profile: () => ({}),
    saveAsync: async () => true,
    emitToUser: () => {},
    displayName: String,
    roleOf: () => 'member',
    io: { emit: () => {} },
    emitState: () => {},
    uploadSmallImage: { single: () => (_req, _res, callback) => { uploadParses++; callback(); } },
    validateUploadedContent: () => (_req, _res, callback) => callback(),
    fs: { promises: { readFile: async () => { fileReads++; return gif(2); } } },
    path: { join: (...parts) => parts.join('/') },
    UP_DIR: '/uploads',
    removeUploadedFile: file => { if (file) removed.push(file.filename); },
    removePublicUploadIfUnreferenced: () => {}
  });

  const route = routes.find(item => item.path === '/api/admin/gifts/catalog/upload');
  const req = {
    user: { name: 'admin' },
    body: { name: 'هدية جديدة', category: 'gift' },
    file: { filename: 'revoked-gift.gif', mimetype: 'image/gif' }
  };
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
  async function run(index) {
    if (index >= route.handlers.length) return;
    let called = false, nextPromise;
    const callback = error => {
      if (error) throw error;
      called = true;
      nextPromise = run(index + 1);
      return nextPromise;
    };
    await route.handlers[index](req, res, callback);
    if (called) await nextPromise;
  }
  await run(0);

  assert.equal(permissionChecks, 2);
  assert.equal(uploadParses, 1);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(removed, ['revoked-gift.gif']);
  assert.equal(fileReads, 0);
});

test('gift catalog upload rechecks permission when its persistence transaction is dequeued', async () => {
  const routes = [];
  const removed = [];
  let permissionChecks = 0, uploadParses = 0, fileReads = 0;
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const next = (_req, _res, callback) => callback();
  registerGiftRoutes(app, {
    requireAdmin: next,
    requireAuth: next,
    siteModuleEnabled: () => true,
    hasPermission: (_user, permission) => permission === 'gift_catalog_manage' && ++permissionChecks <= 2,
    accountKey: String,
    denyHigherRankTarget: () => false,
    cleanName: String,
    getUser: () => ({}),
    getGuest: () => null,
    isOwnerName: () => false,
    isOwner: () => false,
    keyName: String,
    db: { profiles: {}, users: {}, guests: {}, giftCatalog: [], vipGiftCatalog: [] },
    crypto: { randomBytes: () => Buffer.alloc(8), randomUUID: () => 'gift-id' },
    denyBadgeForRank: () => false,
    withChatPersistenceTransaction: async callback => callback(),
    profile: () => ({}),
    saveAsync: async () => true,
    emitToUser: () => {},
    displayName: String,
    roleOf: () => 'member',
    io: { emit: () => {} },
    emitState: () => {},
    uploadSmallImage: { single: () => (_req, _res, callback) => { uploadParses++; callback(); } },
    validateUploadedContent: () => (_req, _res, callback) => callback(),
    fs: { promises: { readFile: async () => { fileReads++; return gif(2); } } },
    path: { join: (...parts) => parts.join('/') },
    UP_DIR: '/uploads',
    removeUploadedFile: file => { if (file) removed.push(file.filename); },
    removePublicUploadIfUnreferenced: () => {}
  });

  const route = routes.find(item => item.path === '/api/admin/gifts/catalog/upload');
  const req = {
    user: { name: 'admin' },
    body: { name: 'هدية جديدة', category: 'gift' },
    file: { filename: 'queued-revoked-gift.gif', mimetype: 'image/gif' }
  };
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
  async function run(index) {
    if (index >= route.handlers.length) return;
    let called = false, nextPromise;
    const callback = error => {
      if (error) throw error;
      called = true;
      nextPromise = run(index + 1);
      return nextPromise;
    };
    await route.handlers[index](req, res, callback);
    if (called) await nextPromise;
  }
  await run(0);

  assert.equal(permissionChecks, 3);
  assert.equal(uploadParses, 1);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(removed, ['queued-revoked-gift.gif']);
  assert.equal(fileReads, 0);
});
