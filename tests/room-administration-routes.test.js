'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { registerRoomAdministrationRoutes } = require('../lib/admin/room-administration-routes');

function harness(options = {}) {
  const routes = new Map();
  const state = {
    saves: 0,
    events: 0,
    removed: [],
    cleanup: [],
    uploadParses: 0,
    logs: [],
    allowed: options.allowed !== false,
    revokePermissionOnUpload: false,
    revokePermissionInTransaction: false,
    deniedPermission: ''
  };
  const db = {
    rooms: [
      { id: 'public', name: 'العامة', kind: 'public', capacity: 200 },
      { id: 'voice', name: 'الصوت', kind: 'voice', capacity: 50, mics: 5 },
      { id: 'custom', name: 'غرفة مخصصة', kind: 'private', capacity: 20, image: '/uploads/old.png' }
    ],
    roomBans: { custom: [{ name: 'Bob' }] },
    roomMutes: { custom: ['Bob'] }
  };
  const pass = (_req, _res, next) => next();
  const app = {
    post(path, ...handlers) { routes.set('POST ' + path, handlers); },
    delete(path, ...handlers) { routes.set('DELETE ' + path, handlers); },
    patch(path, ...handlers) { routes.set('PATCH ' + path, handlers); }
  };
  const uploadImage = {
    single() {
      return (_req, _res, next) => {
        state.uploadParses++;
        if (state.revokePermissionOnUpload) state.allowed = false;
        next();
      };
    }
  };

  registerRoomAdministrationRoutes(app, {
    requireAuth: pass,
    requireAdmin: pass,
    db,
    cleanName: value => String(value || '').trim().replace(/\\s+/g, ' '),
    keyName: value => String(value || '').trim().toLowerCase(),
    withChatPersistenceTransaction: async callback => { if (state.revokePermissionInTransaction) state.allowed = false; return callback(); },
    saveAsync: async () => {
      state.saves++;
      if (state.failSave) throw new Error('disk unavailable');
      return true;
    },
    crypto,
    bcrypt: { hash: async value => 'hash:' + value },
    uploadImage,
    validateUploadedContent: () => pass,
    removeUploadedFile: file => { if (file) state.removed.push(file.filename); },
    removePublicUploadIfUnreferenced: value => state.removed.push(value),
    isOwner: user => user?.owner === true,
    hasPermission: (_user, permission) => state.allowed && permission !== state.deniedPermission,
    emitState: () => { state.events++; },
    clearDeletedRoomRuntime: id => state.cleanup.push(id),
    canPinFixedRoom: options.canPinFixedRoom || (() => ({ ok: true })),
    logger: { error: (...args) => state.logs.push(args) }
  });

  async function invoke(method, path, options = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route should be registered: ' + method + ' ' + path);
    const req = {
      user: options.user || { name: 'Alice' },
      body: options.body || {},
      params: options.params || {},
      headers: options.headers || {},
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

test('public and admin room creation validate limits and emit only after save', async () => {
  const h = harness();
  const publicRoom = await h.invoke('POST', '/api/rooms', {
    body: { name: ' غرفة عامة ', kind: 'voice', capacity: 999, mics: 50 }
  });
  assert.equal(publicRoom.status, 200);
  assert.equal(publicRoom.body.room.name, 'غرفة عامة');
  assert.equal(publicRoom.body.room.capacity, 200);
  assert.equal(publicRoom.body.room.mics, 20);

  const adminRoom = await h.invoke('POST', '/api/admin/room', {
    body: { name: 'خاص', kind: 'private', welcomeMessage: 'أهلاً {name}', likesRequired: 25 }
  });
  assert.equal(adminRoom.status, 200);
  assert.equal(adminRoom.body.room.kind, 'private');
  assert.equal(adminRoom.body.room.welcomeMessage, 'أهلاً {name}');
  assert.equal(adminRoom.body.room.theme, 'red');
  assert.equal(adminRoom.body.room.nameColor, '#c91624');
  assert.equal(adminRoom.body.room.likesRequired, 25);
  assert.equal(adminRoom.body.room.passwordHash, undefined);
  const lockedRoom = await h.invoke('POST', '/api/admin/room', {
    body: { name: 'محميّة', password: 'room-secret', micEnabled: true }
  });
  assert.equal(lockedRoom.status, 200);
  assert.equal(lockedRoom.body.room.passwordHash, undefined);
  assert.equal(h.db.rooms.find(room => room.name === 'محميّة').passwordHash, 'hash:room-secret');
  assert.equal(h.db.rooms.find(room => room.name === 'محميّة').micEnabled, true);
  assert.equal(h.state.events, 3);
});


test('admin room creation stores an uploaded image in the same durable room transaction', async () => {
  const h = harness();
  const result = await h.invoke('POST', '/api/admin/room', {
    headers: { 'content-type': 'multipart/form-data; boundary=test' },
    body: { name: 'غرفة بصورة', micEnabled: 'true', pinned: 'false', capacity: '30', password: 'room-secret' },
    file: { filename: 'room-create.png', mimetype: 'image/png' }
  });
  assert.equal(result.status, 200);
  const room = h.db.rooms.find(item => item.id === result.body.id);
  assert.equal(room.image, '/uploads/room-create.png');
  assert.equal(room.passwordHash, 'hash:room-secret');
  assert.equal(result.body.room.passwordHash, undefined);
  assert.equal(h.state.saves, 1);
  assert.equal(h.state.uploadParses, 1);
  assert.equal(h.state.events, 1);
});

test('failed multipart room creation removes the staged image and does not leave a room record', async () => {
  const h = harness();
  h.state.failSave = true;
  const result = await h.invoke('POST', '/api/admin/room', {
    headers: { 'content-type': 'multipart/form-data; boundary=test' },
    body: { name: 'غرفة فاشلة' },
    file: { filename: 'failed-room.png', mimetype: 'image/png' }
  });
  assert.equal(result.status, 500);
  assert.equal(h.db.rooms.length, 3);
  assert.deepEqual(h.state.removed, ['failed-room.png']);
  assert.equal(h.state.events, 0);
});

test('room creation rejects short, duplicate, and over-limit names without persistence', async () => {
  const h = harness();
  assert.equal((await h.invoke('POST', '/api/admin/room', { body: { name: 'x' } })).status, 400);
  assert.equal((await h.invoke('POST', '/api/admin/room', { body: { name: 'العامة' } })).status, 409);
  assert.equal((await h.invoke('POST', '/api/admin/room', { body: { name: 'كلمة طويلة', password: 'x'.repeat(129) } })).status, 400);

  h.db.rooms = Array.from({ length: 250 }, (_, index) => ({ id: String(index), name: 'r' + index }));
  assert.equal((await h.invoke('POST', '/api/admin/room', { body: { name: 'زيادة' } })).status, 400);
  assert.equal(h.state.saves, 0);
});

test('failed room creation restores the room list', async () => {
  const h = harness();
  h.state.failSave = true;
  const result = await h.invoke('POST', '/api/admin/room', { body: { name: 'جديدة' } });
  assert.equal(result.status, 500);
  assert.equal(h.db.rooms.length, 3);
  assert.equal(h.state.events, 0);
});

test('room locks validate passwords and restore prior hashes after failed persistence', async () => {
  const h = harness();
  assert.equal((await h.invoke('POST', '/api/admin/room/:id/lock', {
    params: { id: 'custom' }, body: { password: 'x'.repeat(129) }
  })).status, 400);

  const locked = await h.invoke('POST', '/api/admin/room/:id/lock', {
    params: { id: 'custom' }, body: { password: 'secret' }
  });
  assert.equal(locked.status, 200);
  assert.equal(h.db.rooms[2].passwordHash, 'hash:secret');

  const previous = h.db.rooms[2].passwordHash;
  h.state.failSave = true;
  const unlocked = await h.invoke('DELETE', '/api/admin/room/:id/lock', {
    params: { id: 'custom' }
  });
  assert.equal(unlocked.status, 500);
  assert.equal(h.db.rooms[2].passwordHash, previous);
});

test('room edits enforce unique names and roll back complete records', async () => {
  const h = harness();
  const room = h.db.rooms[2];
  const previous = { ...room };

  assert.equal((await h.invoke('PATCH', '/api/admin/room/:id', {
    params: { id: 'custom' }, body: { name: 'العامة' }
  })).status, 409);

  h.state.failSave = true;
  const result = await h.invoke('PATCH', '/api/admin/room/:id', {
    params: { id: 'custom' }, body: { name: 'معدلة', capacity: 80 }
  });
  assert.equal(result.status, 500);
  assert.deepEqual(room, previous);
});


test('room edit saves fields, password and image atomically and never returns the password hash', async () => {
  const h = harness();
  const result = await h.invoke('PATCH', '/api/admin/room/:id', {
    params: { id: 'custom' },
    headers: { 'content-type': 'multipart/form-data; boundary=test' },
    body: { name: 'غرفة معدلة', desc: 'وصف جديد', welcomeMessage: 'أهلاً', capacity: '35', likesRequired: '12', micEnabled: 'true', kind: 'private', mics: '6', nameColor: '#123456', password: 'new-secret' },
    file: { filename: 'room-edit.png', mimetype: 'image/png' }
  });
  assert.equal(result.status, 200);
  assert.equal(h.db.rooms[2].name, 'غرفة معدلة');
  assert.equal(h.db.rooms[2].image, '/uploads/room-edit.png');
  assert.equal(h.db.rooms[2].passwordHash, 'hash:new-secret');
  assert.equal(result.body.room.passwordHash, undefined);
  assert.deepEqual(h.state.removed, ['/uploads/old.png']);
  assert.equal(h.state.saves, 1);
  assert.equal(h.state.uploadParses, 1);
  assert.equal(h.state.events, 1);
});

test('failed atomic room edit restores all fields and keeps the previous image', async () => {
  const h = harness();
  const previous = { ...h.db.rooms[2] };
  h.state.failSave = true;
  const result = await h.invoke('PATCH', '/api/admin/room/:id', {
    params: { id: 'custom' },
    headers: { 'content-type': 'multipart/form-data; boundary=test' },
    body: { name: 'لا تحفظ', password: 'new-secret' },
    file: { filename: 'failed-edit.png', mimetype: 'image/png' }
  });
  assert.equal(result.status, 500);
  assert.deepEqual(h.db.rooms[2], previous);
  assert.deepEqual(h.state.removed, ['failed-edit.png']);
  assert.equal(h.state.events, 0);
});

test('multipart room create and edit reject image permission before parsing', async () => {
  const h = harness();
  h.state.deniedPermission = 'room_image_manage';
  const create = await h.invoke('POST', '/api/admin/room', {
    headers: { 'content-type': 'multipart/form-data; boundary=test' },
    body: { name: 'ممنوعة' },
    file: { filename: 'denied-create.png', mimetype: 'image/png' }
  });
  const edit = await h.invoke('PATCH', '/api/admin/room/:id', {
    params: { id: 'custom' },
    headers: { 'content-type': 'multipart/form-data; boundary=test' },
    body: { name: 'ممنوعة' },
    file: { filename: 'denied-edit.png', mimetype: 'image/png' }
  });
  assert.equal(create.status, 403);
  assert.equal(edit.status, 403);
  assert.equal(h.state.uploadParses, 0);
  assert.deepEqual(h.state.removed, []);
  assert.equal(h.state.saves, 0);
});

test('room deletion protects built-ins and rolls back moderation metadata', async () => {
  const h = harness();
  assert.equal((await h.invoke('DELETE', '/api/admin/room/:id', {
    params: { id: 'public' }
  })).status, 400);

  h.state.failSave = true;
  const result = await h.invoke('DELETE', '/api/admin/room/:id', {
    params: { id: 'custom' }
  });
  assert.equal(result.status, 500);
  assert.equal(h.db.rooms.some(room => room.id === 'custom'), true);
  assert.equal(h.db.roomBans.custom.length, 1);
  assert.equal(h.db.roomMutes.custom.length, 1);
  assert.equal(h.state.cleanup.length, 0);
});

test('successful deletion cleans runtime and media only after durable commit', async () => {
  const h = harness();
  const result = await h.invoke('DELETE', '/api/admin/room/:id', {
    params: { id: 'custom' }
  });
  assert.equal(result.status, 200);
  assert.equal(h.db.rooms.some(room => room.id === 'custom'), false);
  assert.deepEqual(h.state.cleanup, ['custom']);
  assert.deepEqual(h.state.removed, ['/uploads/old.png']);
});

test('room image authorization runs before multipart parsing and rechecks after upload', async () => {
  const h = harness({ allowed: false });
  const denied = await h.invoke('POST', '/api/rooms/:id/image', {
    params: { id: 'custom' },
    file: { filename: 'denied.png', mimetype: 'image/png' }
  });
  assert.equal(denied.status, 403);
  assert.equal(h.state.uploadParses, 0);

  h.state.allowed = true;
  h.state.failSave = true;
  const failed = await h.invoke('POST', '/api/rooms/:id/image', {
    params: { id: 'custom' },
    file: { filename: 'new.png', mimetype: 'image/png' }
  });
  assert.equal(failed.status, 500);
  assert.ok(h.state.removed.includes('new.png'));
  assert.equal(h.db.rooms[2].image, '/uploads/old.png');
});

test('admin room image upload removes the file if room_image_manage is revoked during multipart parsing', async () => {
  const h = harness();
  h.state.revokePermissionOnUpload = true;
  const result = await h.invoke('POST', '/api/admin/room/:id/image', {
    params: { id: 'custom' },
    file: { filename: 'revoked-room.png', mimetype: 'image/png' }
  });

  assert.equal(result.status, 403);
  assert.equal(h.state.uploadParses, 1);
  assert.deepEqual(h.state.removed, ['revoked-room.png']);
  assert.equal(h.db.rooms[2].image, '/uploads/old.png');
  assert.equal(h.state.saves, 0);
});

test('admin room image upload rechecks permission when its persistence transaction is dequeued', async () => {
  const h = harness();
  h.state.revokePermissionInTransaction = true;
  const result = await h.invoke('POST', '/api/admin/room/:id/image', {
    params: { id: 'custom' },
    file: { filename: 'queued-revoked-room.png', mimetype: 'image/png' }
  });

  assert.equal(result.status, 403);
  assert.equal(h.state.uploadParses, 1);
  assert.deepEqual(h.state.removed, ['queued-revoked-room.png']);
  assert.equal(h.db.rooms[2].image, '/uploads/old.png');
  assert.equal(h.state.saves, 0);
});

test('admin image replacement and clearing remove old media only after commit', async () => {
  const h = harness();
  const upload = await h.invoke('POST', '/api/admin/room/:id/image', {
    params: { id: 'custom' },
    file: { filename: 'new.png', mimetype: 'image/png' }
  });
  assert.equal(upload.status, 200);
  assert.equal(h.db.rooms[2].image, '/uploads/new.png');
  assert.ok(h.state.removed.includes('/uploads/old.png'));

  const clear = await h.invoke('DELETE', '/api/admin/room/:id/image', {
    params: { id: 'custom' }
  });
  assert.equal(clear.status, 200);
  assert.equal(clear.body.image, null);
  assert.ok(h.state.removed.includes('/uploads/new.png'));
});

test('admin room mutations require their exact capability before persistence', async () => {
  const h = harness();
  const checks = [
    ['POST', '/api/admin/room', 'room_create', { body: { name: 'جديدة' } }],
    ['POST', '/api/admin/room/:id/lock', 'room_lock', { params: { id: 'custom' }, body: { password: 'secret' } }],
    ['DELETE', '/api/admin/room/:id/lock', 'room_lock', { params: { id: 'custom' } }],
    ['PATCH', '/api/admin/room/:id', 'room_edit', { params: { id: 'custom' }, body: { desc: 'تعديل', theme: 'black' } }],
    ['DELETE', '/api/admin/room/:id', 'room_delete', { params: { id: 'custom' } }],
    ['POST', '/api/admin/room/:id/image', 'room_image_manage', { params: { id: 'custom' }, file: { filename: 'denied.png', mimetype: 'image/png' } }],
    ['DELETE', '/api/admin/room/:id/image', 'room_image_manage', { params: { id: 'custom' } }]
  ];
  for (const [method, path, permission, options] of checks) {
    h.state.deniedPermission = permission;
    const result = await h.invoke(method, path, options);
    assert.equal(result.status, 403, permission + ' must be required');
  }
  assert.equal(h.state.saves, 0);
  assert.equal(h.state.events, 0);
  assert.equal(h.state.uploadParses, 0);
  assert.equal(h.db.rooms.length, 3);
});

test('room microphone toggle requires a boolean and persists independently from room kind', async () => {
  const h = harness();
  const enabled = await h.invoke('PATCH', '/api/admin/room/:id', { params: { id: 'custom' }, body: { micEnabled: true } });
  assert.equal(enabled.status, 200);
  assert.equal(h.db.rooms[2].kind, 'private');
  assert.equal(h.db.rooms[2].micEnabled, true);
  assert.equal(h.db.rooms[2].mics, 5);
  const invalid = await h.invoke('PATCH', '/api/admin/room/:id', { params: { id: 'custom' }, body: { micEnabled: 'yes', desc: 'لا يتغير' } });
  assert.equal(invalid.status, 400);
  assert.equal(h.db.rooms[2].desc, undefined);
});

test('room name color accepts safe hex values and rejects invalid values without partial updates', async () => {
  const h = harness();
  const changed = await h.invoke('PATCH', '/api/admin/room/:id', { params: { id: 'custom' }, body: { nameColor: '#1234aB' } });
  assert.equal(changed.status, 200);
  assert.equal(h.db.rooms[2].nameColor, '#1234aB');
  const invalid = await h.invoke('PATCH', '/api/admin/room/:id', { params: { id: 'custom' }, body: { nameColor: 'url(javascript:alert(1))', desc: 'يجب ألا يتغير' } });
  assert.equal(invalid.status, 400);
  assert.equal(h.db.rooms[2].nameColor, '#1234aB');
  assert.equal(h.db.rooms[2].desc, undefined);
});

test('room color accepts only supported themes and rolls back on failed saves', async () => {
  const h = harness();
  const changed = await h.invoke('PATCH', '/api/admin/room/:id', { params: { id: 'custom' }, body: { theme: 'black' } });
  assert.equal(changed.status, 200);
  assert.equal(h.db.rooms[2].theme, 'black');

  h.db.rooms[2].desc = 'الوصف الأصلي';
  const invalid = await h.invoke('PATCH', '/api/admin/room/:id', { params: { id: 'custom' }, body: { theme: 'javascript:alert(1)', desc: 'تعديل يجب ألا يُطبق' } });
  assert.equal(invalid.status, 400);
  assert.equal(h.db.rooms[2].theme, 'black');
  assert.equal(h.db.rooms[2].desc, 'الوصف الأصلي');

  h.state.failSave = true;
  const failed = await h.invoke('PATCH', '/api/admin/room/:id', { params: { id: 'custom' }, body: { theme: 'red' } });
  assert.equal(failed.status, 500);
  assert.equal(h.db.rooms[2].theme, 'black');
});

test('room pinning requires its own permission, persists changes, and rolls back failures', async () => {
  const h = harness();
  h.state.deniedPermission = 'room_pin';
  assert.equal((await h.invoke('POST', '/api/admin/room/:id/pin', { params: { id: 'custom' } })).status, 403);
  h.state.deniedPermission = '';
  const pinned = await h.invoke('POST', '/api/admin/room/:id/pin', { params: { id: 'custom' } });
  assert.equal(pinned.status, 200);
  assert.equal(h.db.rooms[2].pinned, true);
  h.state.failSave = true;
  const failed = await h.invoke('DELETE', '/api/admin/room/:id/pin', { params: { id: 'custom' } });
  assert.equal(failed.status, 500);
  assert.equal(h.db.rooms[2].pinned, true);
});

test('creating a pinned room requires the dedicated room_pin permission', async () => {
  const h = harness();
  h.state.deniedPermission = 'room_pin';
  const denied = await h.invoke('POST', '/api/admin/room', { body: { name: 'مثبتة', pinned: true } });
  assert.equal(denied.status, 403);
  assert.equal(h.state.saves, 0);
  h.state.deniedPermission = '';
  const created = await h.invoke('POST', '/api/admin/room', { body: { name: 'مثبتة', pinned: true } });
  assert.equal(created.status, 200);
  assert.equal(created.body.room.pinned, true);
});

test('room likes requirement validates its range before persistence', async () => {
  const h = harness();
  assert.equal((await h.invoke('POST', '/api/admin/room', { body: { name: 'سالبة', likesRequired: -1 } })).status, 400);
  assert.equal((await h.invoke('POST', '/api/admin/room', { body: { name: 'عالية', likesRequired: 1000001 } })).status, 400);
  const invalidEdit = await h.invoke('PATCH', '/api/admin/room/:id', { params: { id: 'custom' }, body: { likesRequired: -5, desc: 'لا يتغير' } });
  assert.equal(invalidEdit.status, 400);
  assert.equal(h.db.rooms[2].desc, undefined);
  assert.equal(h.state.saves, 0);
});

test('fixed-room rank quota blocks pinning and creating pinned rooms without partial changes', async () => {
  const h = harness({ canPinFixedRoom: () => ({ ok: false, quotaExceeded: true, limit: 1, used: 1 }) });
  const deniedPin = await h.invoke('POST', '/api/admin/room/:id/pin', { params: { id: 'custom' } });
  assert.equal(deniedPin.status, 429);
  assert.equal(h.db.rooms[2].pinned, undefined);
  const deniedCreate = await h.invoke('POST', '/api/admin/room', { body: { name: 'غرفة ثابتة', pinned: true } });
  assert.equal(deniedCreate.status, 429);
  assert.equal(h.db.rooms.some(room => room.name === 'غرفة ثابتة'), false);
  assert.equal(h.state.saves, 0);
  assert.equal(h.state.events, 0);
});

test('fixed-room pin attribution is restored after persistence failure and removed on unpin', async () => {
  const h = harness();
  const pinned = await h.invoke('POST', '/api/admin/room/:id/pin', { params: { id: 'custom' }, user: { name: 'Alice' } });
  assert.equal(pinned.status, 200);
  assert.equal(h.db.rooms[2].pinnedBy, 'Alice');
  h.state.failSave = true;
  const failedUnpin = await h.invoke('DELETE', '/api/admin/room/:id/pin', { params: { id: 'custom' }, user: { name: 'Alice' } });
  assert.equal(failedUnpin.status, 500);
  assert.equal(h.db.rooms[2].pinned, true);
  assert.equal(h.db.rooms[2].pinnedBy, 'Alice');
  h.state.failSave = false;
  const unpinned = await h.invoke('DELETE', '/api/admin/room/:id/pin', { params: { id: 'custom' }, user: { name: 'Alice' } });
  assert.equal(unpinned.status, 200);
  assert.equal(h.db.rooms[2].pinned, false);
  assert.equal(h.db.rooms[2].pinnedBy, undefined);
});