'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerPersonalBannerRoutes } = require('../lib/profile/personal-banner-routes');

function harness(options = {}) {
  const routes = new Map();
  const state = {
    saves: 0,
    events: [],
    removedUploads: [],
    removedPublic: [],
    uploadParses: 0,
    hasPermission: options.hasPermission !== false,
    revokeDuringUpload: options.revokeDuringUpload === true,
    failSave: false
  };
  const db = {
    profiles: {
      Alice: { banner: '/uploads/old-banner.webp', displayName: 'Alice Styled' }
    }
  };
  const pass = (_req, _res, next) => next();
  const app = {
    post(path, ...handlers) { routes.set('POST ' + path, handlers); },
    delete(path, ...handlers) { routes.set('DELETE ' + path, handlers); }
  };
  const uploadImage = {
    single() {
      return (_req, _res, next) => {
        state.uploadParses++;
        if (state.revokeDuringUpload) state.hasPermission = false;
        next();
      };
    }
  };

  registerPersonalBannerRoutes(app, {
    requireAuth: pass,
    hasPermission: () => state.hasPermission,
    uploadImage,
    validateUploadedContent: () => pass,
    db,
    profile(name) {
      if (!db.profiles[name]) db.profiles[name] = {};
      return db.profiles[name];
    },
    withChatPersistenceTransaction: async callback => callback(),
    saveAsync: async () => {
      state.saves++;
      if (state.failSave) throw new Error('disk unavailable');
      return true;
    },
    removeUploadedFile: file => { if (file) state.removedUploads.push(file.filename); },
    removePublicUploadIfUnreferenced: path => state.removedPublic.push(path),
    io: { emit: (...args) => state.events.push(['socket', ...args]) },
    emitState: () => state.events.push(['state']),
    cleanName: name => String(name || '').trim(),
    logger: { error: (...args) => state.events.push(['error', ...args]) }
  });

  async function invoke(method, path, options = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route should be registered: ' + method + ' ' + path);
    const req = {
      user: options.user || { name: 'Alice' },
      file: options.file
    };
    const result = { status: 200, body: null };
    const res = {
      status(code) { result.status = code; return this; },
      json(value) { result.body = value; return this; }
    };

    async function run(index) {
      if (index >= handlers.length) return;
      let called = false;
      let nextPromise;
      const next = error => {
        if (error) throw error;
        called = true;
        nextPromise = run(index + 1);
        return nextPromise;
      };
      await handlers[index](req, res, next);
      if (called) await nextPromise;
    }

    await run(0);
    return result;
  }

  return { invoke, db, state };
}

test('banner upload checks permission before multipart parsing', async () => {
  const h = harness({ hasPermission: false });
  const result = await h.invoke('POST', '/api/profile/banner', {
    file: { filename: 'denied.webp' }
  });
  assert.equal(result.status, 403);
  assert.equal(h.state.uploadParses, 0);
  assert.equal(h.state.saves, 0);
});

test('banner upload rechecks permission after multipart parsing before persistence', async () => {
  const h = harness({ revokeDuringUpload: true });
  const result = await h.invoke('POST', '/api/profile/banner', {
    file: { filename: 'revoked-banner.webp' }
  });
  assert.equal(result.status, 403);
  assert.equal(h.state.uploadParses, 1);
  assert.equal(h.state.saves, 0);
  assert.deepEqual(h.state.removedUploads, ['revoked-banner.webp']);
  assert.equal(h.db.profiles.Alice.banner, '/uploads/old-banner.webp');
});

test('banner upload persists first, then removes the previous image and emits profile updates', async () => {
  const h = harness();
  const result = await h.invoke('POST', '/api/profile/banner', {
    file: { filename: 'new-banner.webp' }
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.banner, '/uploads/new-banner.webp');
  assert.deepEqual(h.state.removedPublic, ['/uploads/old-banner.webp']);
  assert.equal(h.state.events.filter(item => item[0] === 'socket').length, 1);
  assert.equal(h.state.events.filter(item => item[0] === 'state').length, 1);
});

test('failed banner upload restores the previous value and removes only the new upload', async () => {
  const h = harness();
  h.state.failSave = true;
  const result = await h.invoke('POST', '/api/profile/banner', {
    file: { filename: 'failed-banner.webp' }
  });
  assert.equal(result.status, 500);
  assert.equal(h.db.profiles.Alice.banner, '/uploads/old-banner.webp');
  assert.deepEqual(h.state.removedUploads, ['failed-banner.webp']);
  assert.deepEqual(h.state.removedPublic, []);
  assert.equal(h.state.events.some(item => item[0] === 'socket'), false);
});

test('banner upload rejects a missing file without mutating the profile', async () => {
  const h = harness();
  const result = await h.invoke('POST', '/api/profile/banner');
  assert.equal(result.status, 400);
  assert.equal(h.db.profiles.Alice.banner, '/uploads/old-banner.webp');
  assert.equal(h.state.saves, 0);
});

test('banner deletion is permission-gated before persistence', async () => {
  const h = harness({ hasPermission: false });
  const result = await h.invoke('DELETE', '/api/profile/banner');
  assert.equal(result.status, 403);
  assert.equal(h.db.profiles.Alice.banner, '/uploads/old-banner.webp');
  assert.equal(h.state.saves, 0);
});

test('failed banner deletion restores the previous banner and keeps its media', async () => {
  const h = harness();
  h.state.failSave = true;
  const result = await h.invoke('DELETE', '/api/profile/banner');
  assert.equal(result.status, 500);
  assert.equal(h.db.profiles.Alice.banner, '/uploads/old-banner.webp');
  assert.deepEqual(h.state.removedPublic, []);
  assert.equal(h.state.events.some(item => item[0] === 'socket'), false);
});

test('successful banner deletion clears the profile and removes the old upload after commit', async () => {
  const h = harness();
  const result = await h.invoke('DELETE', '/api/profile/banner');
  assert.equal(result.status, 200);
  assert.equal(result.body.banner, '');
  assert.equal(h.db.profiles.Alice.banner, '');
  assert.deepEqual(h.state.removedPublic, ['/uploads/old-banner.webp']);
});
