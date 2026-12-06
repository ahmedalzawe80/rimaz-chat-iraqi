'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMediaUploadRoute } = require('../lib/chat/media-upload-routes');

function harness(overrides = {}) {
  const routes = new Map();
  const events = [];
  const emissions = [];
  const state = { logs: [], saves: 0, moved: [], syncedFiles: [], syncedDirectories: [], removedUploads: [], removedPrivate: [], failSave: false };
  const db = {
    privateHidden: { bob: ['alice', 'other'], alice: ['bob'] },
    privateMessages: [],
    ignored: {},
    wallEnabled: true,
    ...overrides.db
  };
  const app = {
    post(route, ...handlers) { routes.set(route, handlers); }
  };
  const upload = { single: field => {
    assert.equal(field, 'file');
    return (_req, _res, next) => next();
  } };
  const deps = {
    requireAuth: (_req, _res, next) => next(),
    upload,
    validateUploadedContent: category => {
      assert.equal(category, 'media');
      return (_req, _res, next) => next();
    },
    cleanName: value => String(value || '').trim(),
    siteModuleEnabled: () => true,
    globalBanned: () => false,
    requestClientIp: () => '127.0.0.1',
    canMedia: () => true,
    privateMediaLikesRequired: 10,
    canUploadWallMedia: () => true,
    wallMediaLikesRequired: 500,
    db,
    getUser: name => String(name).toLowerCase() === 'bob' ? { name: 'Bob', role: 'member' } : null,
    getGuest: () => null,
    profile: () => ({ privateOpen: true }),
    canMessageClosedPrivate: () => false,
    displayName: name => name,
    keyName: value => String(value || '').trim().toLowerCase(),
    hasConnectedSessionForUser: () => true,
    fs: { renameSync: (from, to) => state.moved.push([from, to]) },
    path: require('node:path'),
    privateMediaDirectory: '/data/private-media',
    uploadDirectory: '/data/uploads',
    syncFileAndDirectory: (...args) => state.syncedFiles.push(args),
    syncDirectory: value => state.syncedDirectories.push(value),
    removeUploadedFile: file => state.removedUploads.push(file?.path),
    removePrivateMediaIfUnreferenced: value => state.removedPrivate.push(value),
    crypto: { randomUUID: () => 'media-id' },
    roleOf: () => 'member',
    vipActive: () => false,
    userLikes: () => 20,
    withChatPersistenceTransaction: callback => callback(),
    saveAsync: async () => {
      state.saves++;
      if (state.failSave) throw new Error('disk unavailable');
    },
    emitToUser: (...args) => emissions.push(args),
    appendWallPost: async post => { state.wallPost = post; return []; },
    io: { emit: (...args) => events.push(args) },
    logger: { error: (...args) => state.logs.push(args) },
    now: () => 1234,
    ...overrides.deps
  };
  registerMediaUploadRoute(app, deps);

  async function invoke(req) {
    const handlers = routes.get('/api/media');
    assert.ok(handlers, 'media upload route is registered');
    const result = { statusCode: 200, body: null };
    const res = {
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = value; return this; }
    };
    await handlers[handlers.length - 1](req, res);
    return result;
  }

  return { invoke, db, state, events, emissions, routes };
}

function uploadedFile() {
  return { path: '/data/uploads/photo.jpg', filename: 'photo.jpg', mimetype: 'image/jpeg', originalname: 'photo.jpg' };
}

test('registers the authenticated media upload route with upload and signature-validation middleware', () => {
  const h = harness();
  const handlers = h.routes.get('/api/media');
  assert.equal(handlers.length, 4);
  assert.equal(typeof handlers[0], 'function');
  assert.equal(typeof handlers[1], 'function');
  assert.equal(typeof handlers[2], 'function');
  assert.equal(typeof handlers[3], 'function');
});

test('private media reopens both hidden conversation views durably before delivery', async () => {
  const h = harness();
  const file = uploadedFile();
  const result = await h.invoke({
    user: { name: 'Alice' }, body: { to: 'Bob', scope: 'private' }, file
  });

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.id, 'media-id');
  assert.equal(result.body.media.url, '/api/private/media/photo.jpg');
  assert.deepEqual(h.db.privateHidden, { bob: ['other'], alice: [] });
  assert.equal(h.state.saves, 1);
  assert.deepEqual(h.state.moved, [['/data/uploads/photo.jpg', '/data/private-media/photo.jpg']]);
  assert.deepEqual(h.state.syncedFiles, [['/data/private-media/photo.jpg', '/data/private-media']]);
  assert.deepEqual(h.state.syncedDirectories, ['/data/uploads']);
  assert.deepEqual(h.emissions, [['Bob', 'private-media', result.body]]);
  assert.equal(h.db.privateMessages.length, 1);
  assert.deepEqual(h.state.removedPrivate, []);
});

test('failed conversation-unhide persistence rolls back state and removes the moved private file', async () => {
  const h = harness({ deps: { saveAsync: async () => { h.state.saves++; throw new Error('disk unavailable'); } } });
  const previousHidden = h.db.privateHidden;
  const result = await h.invoke({
    user: { name: 'Alice' }, body: { to: 'Bob', scope: 'private' }, file: uploadedFile()
  });

  assert.equal(result.statusCode, 500);
  assert.equal(h.db.privateHidden, previousHidden);
  assert.deepEqual(h.db.privateMessages, []);
  assert.equal(h.state.saves, 1);
  assert.deepEqual(h.state.removedPrivate, ['/api/private/media/photo.jpg']);
  assert.deepEqual(h.emissions, []);
});

test('transaction queue failure also removes the moved private media file', async () => {
  const h = harness({ deps: {
    withChatPersistenceTransaction: async () => { throw new Error('queue unavailable'); }
  } });
  const previousHidden = h.db.privateHidden;
  const result = await h.invoke({
    user: { name: 'Alice' }, body: { to: 'Bob', scope: 'private' }, file: uploadedFile()
  });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.privateHidden, previousHidden);
  assert.deepEqual(h.db.privateMessages, []);
  assert.deepEqual(h.state.removedPrivate, ['/api/private/media/photo.jpg']);
  assert.deepEqual(h.emissions, []);
});

test('private media remains transient and skips persistence when neither side has a hidden conversation', async () => {
  const h = harness({ db: { privateHidden: {} } });
  const result = await h.invoke({
    user: { name: 'Alice' }, body: { to: 'Bob', scope: 'private' }, file: uploadedFile()
  });
  assert.equal(result.statusCode, 200);
  assert.equal(h.state.saves, 0);
  assert.equal(h.db.privateMessages.length, 1);
  assert.deepEqual(h.emissions, [['Bob', 'private-media', result.body]]);
});

test('wall media persists through the wall service and broadcasts after commit', async () => {
  const h = harness();
  const result = await h.invoke({
    user: { name: 'Alice' }, body: { scope: 'wall' },
    file: { ...uploadedFile(), mimetype: 'image/jpeg' }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.from, 'Alice');
  assert.equal(result.body.media.url, '/uploads/photo.jpg');
  assert.deepEqual(h.events, [['wall-new', result.body]]);
  assert.equal(h.state.wallPost.id, 'media-id');
});

test('wall media upload enforces the configured likes gate and removes rejected staged file', async () => {
  const h = harness({ deps: { canUploadWallMedia: () => false, wallMediaLikesRequired: () => 500 } });
  const file = uploadedFile();
  const result = await h.invoke({ user: { name: 'Alice' }, body: { scope: 'wall' }, file });
  assert.equal(result.statusCode, 403);
  assert.match(result.body.error, /500 إعجاب/);
  assert.deepEqual(h.state.removedUploads, [file.path]);
  assert.equal(h.state.wallPost, undefined);
});

test('unsupported media scope removes the uploaded file and returns a client error', async () => {
  const h = harness();
  const file = uploadedFile();
  const result = await h.invoke({ user: { name: 'Alice' }, body: { scope: 'invalid' }, file });
  assert.equal(result.statusCode, 400);
  assert.deepEqual(h.state.removedUploads, ['/data/uploads/photo.jpg']);
});

test('private media denial uses the configured likes threshold and removes the staged upload', async () => {
  const h = harness({ deps: { canMedia: () => false, privateMediaLikesRequired: () => 37 } });
  const file = uploadedFile();
  const result = await h.invoke({ user: { name: 'Alice' }, body: { to: 'Bob', scope: 'private' }, file });
  assert.equal(result.statusCode, 403);
  assert.match(result.body.error, /37 إعجاب/);
  assert.deepEqual(h.state.removedUploads, [file.path]);
});

test('private media is denied by the private-chat threshold before the separate media threshold', async () => {
  const h = harness({ deps: { canUsePrivateChat: () => false } });
  const file = uploadedFile();
  const result = await h.invoke({ user: { name: 'Alice' }, body: { to: 'Bob', scope: 'private' }, file });
  assert.equal(result.statusCode, 403);
  assert.match(result.body.error, /المحادثات الخاصة تتطلب/);
  assert.deepEqual(h.state.removedUploads, [file.path]);
});
