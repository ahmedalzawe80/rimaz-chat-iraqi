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
  assert.equal(fileReads, 1);
});


test('gift grant rejects permission revoked while waiting for the persistence transaction', async () => {
  const routes = [];
  let permissionChecks = 0, saves = 0, emitted = 0;
  const db = {
    profiles: {}, users: { member: { name: 'member' } }, guests: {},
    giftCatalog: [{ id: 'gift-1', name: 'هدية', icon: '🎁' }], vipGiftCatalog: []
  };
  const noop = () => {};
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  registerGiftRoutes(app, {
    requireAdmin: noop, requireAuth: noop, siteModuleEnabled: () => true,
    hasPermission: (_user, permission) => permission === 'gifts' && ++permissionChecks === 1,
    accountKey: value => String(value || '').toLowerCase(),
    denyHigherRankTarget: () => false, cleanName: value => String(value || ''),
    getUser: () => db.users.member, getGuest: () => null,
    isOwnerName: () => false, isOwner: () => false, keyName: value => String(value || '').toLowerCase(),
    db, crypto: { randomBytes: () => Buffer.alloc(8), randomUUID: () => 'gift-id' },
    denyBadgeForRank: () => false,
    withChatPersistenceTransaction: async callback => callback(),
    profile(name) { return db.profiles[name] ||= {}; },
    saveAsync: async () => { saves++; },
    emitToUser: noop, displayName: String, roleOf: () => 'member',
    io: { emit: () => { emitted++; } }, emitState: noop,
    uploadSmallImage: { single: () => noop }, validateUploadedContent: () => noop,
    fs: { promises: { readFile: async () => gif(2) } },
    path: { join: (...parts) => parts.join('/') }, UP_DIR: '/tmp',
    removeUploadedFile: noop, removePublicUploadIfUnreferenced: noop
  });
  const route = routes.find(item => item.path === '/api/admin/gift');
  const result = { statusCode: 200, body: null };
  const res = {
    status(code) { result.statusCode = code; return this; },
    json(body) { result.body = body; return this; }
  };
  await route.handlers.at(-1)({
    user: { name: 'admin' },
    body: { name: 'member', gift: 'هدية', giftId: 'gift-1', category: 'gift' }
  }, res);
  assert.equal(result.statusCode, 403);
  assert.equal(permissionChecks, 2);
  assert.deepEqual(db.profiles, {});
  assert.equal(saves, 0);
  assert.equal(emitted, 0);
});

test('gift grant rejects an exhausted daily rank quota before mutating or notifying the target', async () => {
  const routes = []; let saves = 0, notifications = 0, stateEvents = 0;
  const db = { profiles: { member: { gifts: [] } }, users: { member: { name: 'member' } }, guests: {}, giftCatalog: [{ id: 'gift-1', name: 'هدية', icon: '🎁' }], vipGiftCatalog: [] };
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  const noop = () => {};
  registerGiftRoutes(app, {
    requireAdmin: noop, requireAuth: noop, siteModuleEnabled: () => true, hasPermission: () => true,
    accountKey: value => String(value || '').toLowerCase(), denyHigherRankTarget: () => false, cleanName: value => String(value || ''),
    getUser: () => db.users.member, getGuest: () => null, isOwnerName: () => false, isOwner: () => false, keyName: value => String(value || '').toLowerCase(),
    db, crypto: { randomBytes: () => Buffer.alloc(8), randomUUID: () => 'gift-id' }, denyBadgeForRank: () => false,
    withChatPersistenceTransaction: async fn => fn(), profile: name => db.profiles[name], saveAsync: async () => { saves++; },
    consumeDailyRankQuota: () => ({ ok: false, quotaExceeded: true, limit: 3, used: 3 }),
    emitToUser: () => { notifications++; }, displayName: String, roleOf: () => 'member', io: { emit: () => { stateEvents++; } }, emitState: noop,
    uploadSmallImage: { single: () => noop }, validateUploadedContent: () => noop, fs: { promises: { readFile: async () => gif(2) } },
    path: { join: (...parts) => parts.join('/') }, UP_DIR: '/tmp', removeUploadedFile: noop, removePublicUploadIfUnreferenced: noop
  });
  const route = routes.find(item => item.path === '/api/admin/gift');
  const result = { statusCode: 200, body: null };
  const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
  await route.handlers.at(-1)({ user: { name: 'admin' }, body: { name: 'member', gift: 'هدية', giftId: 'gift-1' } }, res);
  assert.equal(result.statusCode, 429);
  assert.equal(saves, 0);
  assert.deepEqual(db.profiles.member.gifts, []);
  assert.equal(notifications, 0);
  assert.equal(stateEvents, 0);
});
test('gift catalog accepts a validated static PNG icon without applying animated-GIF frame rules', async () => {
  const routes = [];
  const db = { profiles: {}, users: {}, guests: {}, giftCatalog: [], vipGiftCatalog: [] };
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  registerGiftRoutes(app, {
    requireAdmin: () => {}, requireAuth: () => {}, siteModuleEnabled: () => true,
    hasPermission: () => true, accountKey: String, denyHigherRankTarget: () => false,
    cleanName: value => String(value || '').trim(), getUser: () => null, getGuest: () => null,
    isOwnerName: () => false, isOwner: () => false, keyName: String, db,
    crypto: { randomUUID: () => 'static-icon-id', randomBytes: () => Buffer.alloc(8) },
    denyBadgeForRank: () => false, withChatPersistenceTransaction: async fn => fn(),
    profile: () => ({}), saveAsync: async () => {}, emitToUser: () => {}, displayName: String,
    roleOf: () => 'member', io: { emit: () => {} }, emitState: () => {},
    uploadSmallImage: { single: () => () => {} }, validateUploadedContent: () => () => {},
    fs: { promises: { readFile: async () => { throw new Error('static icons must not be parsed as GIF'); } } },
    path: { join: (...parts) => parts.join('/') }, UP_DIR: '/uploads',
    removeUploadedFile: () => {}, removePublicUploadIfUnreferenced: () => {}
  });
  const route = routes.find(item => item.path === '/api/admin/gifts/catalog/upload');
  const result = { statusCode: 200, body: null };
  const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
  await route.handlers.at(-1)({
    user: { name: 'admin' }, body: { name: 'أيقونة فراشة', assetType: 'icon', category: 'gift' },
    file: { filename: 'butterfly.png', mimetype: 'image/png' }
  }, res);
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.gift.assetType, 'icon');
  assert.equal(result.body.gift.image, '/uploads/butterfly.png');
  assert.equal(db.giftCatalog.length, 1);
});


test('VIP gift grant coexists with an active super rank without replacing it', async () => {
  const routes = [];
  const now = Date.now();
  const db = {
    profiles: { Alice: { rank: 'super-red', rankUntil: now + 30 * 86400000, gifts: [{ id: 'kept-gift' }] } },
    users: { Alice: { name: 'Alice' } }, guests: {}, giftCatalog: [], vipGiftCatalog: []
  };
  const noop = () => {};
  const app = { post(path, ...handlers) { routes.push({ path, handlers }); } };
  registerGiftRoutes(app, {
    requireAdmin: noop, requireAuth: noop, siteModuleEnabled: () => true,
    hasPermission: (_user, permission) => permission === 'vip',
    accountKey: value => String(value || ''),
    denyHigherRankTarget: () => false, cleanName: value => String(value || ''),
    getUser: name => db.users[name] || null, getGuest: () => null,
    isOwnerName: () => false, isOwner: () => false, keyName: value => String(value || ''),
    db, crypto: { randomBytes: () => Buffer.alloc(8), randomUUID: () => 'vip-gift-id' },
    withChatPersistenceTransaction: async callback => callback(),
    profile(name) { return db.profiles[name] ||= {}; },
    saveAsync: async () => true, emitToUser: noop, displayName: value => value,
    roleOf: () => 'member', io: { emit: noop }, emitState: noop,
    uploadSmallImage: { single: () => noop }, validateUploadedContent: () => noop,
    fs: { promises: { readFile: async () => gif(1) } },
    path: { join: (...parts) => parts.join('/') }, UP_DIR: '/tmp',
    removeUploadedFile: noop, removePublicUploadIfUnreferenced: noop
  });
  const route = routes.find(item => item.path === '/api/admin/gift-vip');
  const result = { statusCode: 200, body: null };
  const res = { status(code) { result.statusCode = code; return this; }, json(body) { result.body = body; return this; } };
  await route.handlers.at(-1)({
    user: { name: 'admin' }, body: { name: 'Alice', durationDays: 14 }
  }, res);
  assert.equal(result.statusCode, 200);
  assert.equal(db.profiles.Alice.rank, 'super-red');
  assert.equal(db.profiles.Alice.rankUntil, now + 30 * 86400000);
  assert.equal(db.profiles.Alice.vipManualUntil, result.body.vipUntil);
  assert.deepEqual(db.profiles.Alice.gifts, [{ id: 'kept-gift' }]);
});


test('gift and VIP actions recheck target hierarchy inside the persistence transaction', async () => {
  for (const routePath of ['/api/admin/gift', '/api/admin/gift-vip', '/api/admin/vip/:name/revoke']) {
    const routes = [];
    let hierarchyChecks = 0, saves = 0, emits = 0;
    const originalProfile = routePath === '/api/admin/vip/:name/revoke'
      ? { vipManualUntil: Date.now() + 86400000, vipGrantedBy: 'owner' }
      : {};
    const db = {
      profiles: { member: originalProfile },
      users: { member: { name: 'member', role: 'member' } }, guests: {},
      giftCatalog: [{ id: 'gift-1', name: 'هدية', icon: '🎁' }], vipGiftCatalog: []
    };
    const noop = () => {};
    registerGiftRoutes({ post(path, ...handlers) { routes.push({ path, handlers }); } }, {
      requireAdmin: noop, requireAuth: noop, siteModuleEnabled: () => true,
      hasPermission: () => true, accountKey: value => String(value || ''),
      denyHigherRankTarget: () => false,
      higherRankTargetError: () => ++hierarchyChecks > 1,
      cleanName: value => String(value || ''), getUser: name => db.users[name] || null,
      getGuest: () => null, isOwnerName: () => false, isOwner: () => false,
      keyName: value => String(value || ''), db,
      crypto: { randomBytes: () => Buffer.alloc(8), randomUUID: () => 'gift-id' },
      withChatPersistenceTransaction: async callback => callback(),
      profile(name) { return db.profiles[name] ||= {}; },
      saveAsync: async () => { saves++; }, emitToUser: () => { emits++; },
      displayName: value => value, roleOf: () => 'member',
      io: { emit: () => { emits++; } }, emitState: () => { emits++; },
      uploadSmallImage: { single: () => noop }, validateUploadedContent: () => noop,
      fs: { promises: { readFile: async () => gif(2) } },
      path: { join: (...parts) => parts.join('/') }, UP_DIR: '/tmp',
      removeUploadedFile: noop, removePublicUploadIfUnreferenced: noop
    });
    const route = routes.find(item => item.path === routePath);
    const result = { statusCode: 200, body: null };
    const res = {
      status(code) { result.statusCode = code; return this; },
      json(body) { result.body = body; return this; }
    };
    const req = {
      user: { name: 'admin' }, body: { name: 'member', gift: 'هدية', giftId: 'gift-1', durationDays: 7 },
      params: { name: 'member' }
    };
    await route.handlers.at(-1)(req, res);
    assert.equal(result.statusCode, 403, routePath);
    assert.equal(saves, 0, routePath);
    assert.equal(emits, 0, routePath);
    if (routePath === '/api/admin/vip/:name/revoke') {
      assert.ok(db.profiles.member.vipManualUntil);
    } else {
      assert.deepEqual(db.profiles.member, originalProfile);
    }
  }
});
