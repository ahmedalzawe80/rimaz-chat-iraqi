'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerSelfProfileRoutes } = require('../lib/profile/self-profile-routes');

function harness(options = {}) {
  const routes = new Map();
  const state = {
    saves: 0,
    events: [],
    removedUploads: [],
    removedPublic: [],
    uploadParses: 0,
    likes: options.likes ?? 10,
    owner: options.owner === true,
    failSave: false
  };
  const db = {
    ignored: { alice: ['charlie'] },
    profiles: {
      Alice: {
        displayName: 'Old name',
        status: 'Old status',
        bio: 'Old bio',
        avatar: '/uploads/old-avatar.webp'
      }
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
        next();
      };
    }
  };

  registerSelfProfileRoutes(app, {
    requireAuth: pass,
    cleanName: value => String(value || '').trim().replace(/\\s+/g, ' '),
    keyName: value => String(value || '').trim().toLowerCase(),
    db,
    withChatPersistenceTransaction: async callback => callback(),
    saveAsync: async () => {
      state.saves++;
      if (state.failSave) throw new Error('disk unavailable');
      return true;
    },
    profile(name) {
      if (!db.profiles[name]) db.profiles[name] = {};
      return db.profiles[name];
    },
    defaultStatus: () => 'Available',
    isOwner: () => state.owner,
    getUser: () => ({ likes: state.likes }),
    getGuest: () => null,
    getAvatarLikesRequired: () => options.avatarLikesRequired ?? 10,
    canEditProfile: () => options.canEditProfile !== false,
    canChangeNickname: () => options.canChangeNickname === true,
    uploadImage,
    validateUploadedContent: () => pass,
    removeUploadedFile: file => { if (file) state.removedUploads.push(file.filename); },
    removePublicUploadIfUnreferenced: path => state.removedPublic.push(path),
    io: { emit: (...args) => state.events.push(['socket', ...args]) },
    emitState: () => state.events.push(['state']),
    logger: { error: (...args) => state.events.push(['error', ...args]) }
  });

  async function invoke(method, path, options = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route should be registered: ' + path);
    const req = {
      user: options.user || { name: 'Alice' },
      body: options.body || {},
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

test('ignore toggles persist a copied map and restore the original map after a failed save', async () => {
  const h = harness();
  const original = h.db.ignored;
  const result = await h.invoke('POST', '/api/ignore', { body: { name: 'Bob' } });
  assert.equal(result.status, 200);
  assert.equal(result.body.ignored, true);
  assert.notEqual(h.db.ignored, original);
  assert.deepEqual(h.db.ignored.alice, ['charlie', 'bob']);

  const previous = h.db.ignored;
  h.state.failSave = true;
  const failed = await h.invoke('POST', '/api/ignore', { body: { name: 'Bob' } });
  assert.equal(failed.status, 500);
  assert.equal(h.db.ignored, previous);
});

test('profile updates normalize fields and broadcast only after durable save', async () => {
  const h = harness();
  const result = await h.invoke('POST', '/api/profile', {
    body: {
      displayName: '  Alice Styled  ',
      status: 'Here',
      bio: 'About me',
      nameColor: '#fff',
      privateOpen: false,
      notificationsOpen: true
    }
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.profile.displayName, 'Alice Styled');
  assert.equal(result.body.profile.status, 'Here');
  assert.equal(result.body.profile.privateOpen, false);
  assert.equal(result.body.profile.notificationsOpen, true);
  assert.equal(h.state.events.filter(item => item[0] === 'socket').length, 1);
  assert.equal(h.state.events.filter(item => item[0] === 'state').length, 1);
});

test('failed profile updates restore the entire previous profile', async () => {
  const h = harness();
  const before = { ...h.db.profiles.Alice };
  h.state.failSave = true;
  const result = await h.invoke('POST', '/api/profile', {
    body: { displayName: 'Changed', status: 'Changed', bio: 'Changed' }
  });
  assert.equal(result.status, 500);
  assert.deepEqual(h.db.profiles.Alice, before);
  assert.equal(h.state.events.some(item => item[0] === 'socket'), false);
});

test('avatar eligibility is checked before multipart parsing', async () => {
  const h = harness({ likes: 9 });
  const result = await h.invoke('POST', '/api/profile/avatar', {
    file: { filename: 'denied.webp', mimetype: 'image/webp' }
  });
  assert.equal(result.status, 403);
  assert.equal(h.state.uploadParses, 0);
  assert.equal(h.state.saves, 0);
});

test('the site owner can upload an avatar without the likes threshold', async () => {
  const h = harness({ likes: 0, owner: true });
  const result = await h.invoke('POST', '/api/profile/avatar', {
    file: { filename: 'owner.webp', mimetype: 'image/webp' }
  });
  assert.equal(result.status, 200);
  assert.equal(h.db.profiles.Alice.avatar, '/uploads/owner.webp');
});

test('avatar replacement removes the previous upload only after commit', async () => {
  const h = harness();
  const result = await h.invoke('POST', '/api/profile/avatar', {
    file: { filename: 'new-avatar.webp', mimetype: 'image/webp' }
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.avatar, '/uploads/new-avatar.webp');
  assert.deepEqual(h.state.removedPublic, ['/uploads/old-avatar.webp']);
});

test('failed avatar replacement restores the previous image and removes only the new upload', async () => {
  const h = harness();
  h.state.failSave = true;
  const result = await h.invoke('POST', '/api/profile/avatar', {
    file: { filename: 'failed-avatar.webp', mimetype: 'image/webp' }
  });
  assert.equal(result.status, 500);
  assert.equal(h.db.profiles.Alice.avatar, '/uploads/old-avatar.webp');
  assert.deepEqual(h.state.removedUploads, ['failed-avatar.webp']);
  assert.deepEqual(h.state.removedPublic, []);
});

test('site owner avatar deletion remains protected', async () => {
  const h = harness({ owner: true });
  const result = await h.invoke('DELETE', '/api/profile/avatar');
  assert.equal(result.status, 403);
  assert.equal(h.db.profiles.Alice.avatar, '/uploads/old-avatar.webp');
  assert.equal(h.state.saves, 0);
});

test('failed avatar deletion restores the previous image and keeps the file', async () => {
  const h = harness();
  h.state.failSave = true;
  const result = await h.invoke('DELETE', '/api/profile/avatar');
  assert.equal(result.status, 500);
  assert.equal(h.db.profiles.Alice.avatar, '/uploads/old-avatar.webp');
  assert.deepEqual(h.state.removedPublic, []);
});

test('successful avatar deletion clears the profile and removes the old upload after commit', async () => {
  const h = harness();
  const result = await h.invoke('DELETE', '/api/profile/avatar');
  assert.equal(result.status, 200);
  assert.equal(result.body.avatar, '');
  assert.equal(h.db.profiles.Alice.avatar, '');
  assert.deepEqual(h.state.removedPublic, ['/uploads/old-avatar.webp']);
});

test('avatar upload uses the current configured threshold before multipart parsing', async () => {
  const h = harness({ likes: 14, avatarLikesRequired: 15 });
  const result = await h.invoke('POST', '/api/profile/avatar', { file: { filename: 'denied.webp', mimetype: 'image/webp' } });
  assert.equal(result.status, 403);
  assert.equal(h.state.uploadParses, 0);
  assert.match(result.body.error, /15 إعجاب/);
});

test('name and status updates are blocked below the configured profile threshold while unrelated profile fields remain available', async () => {
  const h = harness({ canEditProfile: false });
  const denied = await h.invoke('POST', '/api/profile', { body: { displayName: 'New name' } });
  assert.equal(denied.status, 403);
  assert.equal(h.state.saves, 0);
  const bio = await h.invoke('POST', '/api/profile', { body: { bio: 'Updated bio' } });
  assert.equal(bio.status, 200);
  assert.equal(h.db.profiles.Alice.bio, 'Updated bio');
});

test('nickname_change rank capability bypasses likes only for the member display name', async () => {
  const h = harness({ canEditProfile: false, canChangeNickname: true });
  const renamed = await h.invoke('POST', '/api/profile', { body: { displayName: 'New Nick' } });
  assert.equal(renamed.status, 200);
  assert.equal(h.db.profiles.Alice.displayName, 'New Nick');
  const status = await h.invoke('POST', '/api/profile', { body: { status: 'New status' } });
  assert.equal(status.status, 403);
  const combined = await h.invoke('POST', '/api/profile', { body: { displayName: 'Another Nick', status: 'New status' } });
  assert.equal(combined.status, 403);
  assert.equal(h.db.profiles.Alice.displayName, 'New Nick');
});