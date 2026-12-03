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
