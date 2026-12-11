'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerVirtualAccountRoutes } = require('../lib/admin/virtual-account-routes');
const { normalizeVirtualAccounts, validateVirtualAccountInput, MAX_VIRTUAL_ACCOUNTS } = require('../lib/admin/virtual-account-policy');

function harness(overrides = {}) {
  const routes = new Map();
  const state = { allowed: true, revokeOnTransaction: false, saves: 0, events: [], logs: [], messages: [], now: 100000 };
  const db = { rooms: [{ id: 'public' }, { id: 'voice' }], virtualAccounts: [] };
  const app = {
    get(path, ...handlers) { routes.set('GET ' + path, handlers); },
    post(path, ...handlers) { routes.set('POST ' + path, handlers); },
    patch(path, ...handlers) { routes.set('PATCH ' + path, handlers); },
    delete(path, ...handlers) { routes.set('DELETE ' + path, handlers); }
  };
  registerVirtualAccountRoutes(app, {
    requireAdmin: (_req, _res, next) => next(),
    isOwner: user => user?.owner === true,
    hasPermission: (_user, permission) => permission === 'virtual_accounts_manage' && state.allowed,
    db, crypto: { randomUUID: () => 'virtual-id-' + (state.saves + 1) },
    withChatPersistenceTransaction: callback => { if (state.revokeOnTransaction) state.allowed = false; return callback(); },
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk unavailable'); },
    addMessage: async message => { if (state.waitMessage) await state.waitMessage; if (state.failMessage) throw new Error('queue unavailable'); state.messages.push(message); },
    blockedChatTerm: value => state.blocked === value,
    recordMonitoredChatTerms: async () => { if (state.failMonitor) throw new Error('monitor store unavailable'); },
    now: () => state.now,
    uploadImage: { single: () => (req, _res, next) => next() },
    validateUploadedContent: () => (_req, _res, next) => next(),
    removeUploadedFile: file => { state.removedUploads = (state.removedUploads || []).concat(file?.filename); },
    removePublicUploadIfUnreferenced: url => { state.removedPublic = (state.removedPublic || []).concat(url); },
    io: { emit: (...args) => state.events.push(args), to: room => ({ emit: (...args) => state.events.push(['room:' + room, ...args]) }) },
    logger: { error: (...args) => state.logs.push(args) },
    ...overrides
  });
  async function invoke(method, path, { user = {}, body = {}, params = {}, file = null } = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route should be registered');
    const req = { user, body, params, file };
    const result = { statusCode: 200, headers: {}, body: null };
    const res = {
      set(name, value) { result.headers[name] = value; return this; },
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = value; return this; }
    };
    await handlers[handlers.length - 1](req, res);
    return result;
  }
  return { invoke, state, db };
}

const valid = { name: 'مساعد الغرفة', roomId: 'public', rankId: 'none', status: 'available', country: 'العراق', rankColor: '#336699', enabled: true };


test('virtual accounts can retain and select custom display-only ranks', async () => {
  const h = harness({ getRankIds: () => ['custom-chatmaster'] });
  const result = await h.invoke('POST', '/api/admin/virtual-accounts', {
    body: { ...valid, rankId: 'custom-chatmaster' }
  });
  assert.equal(result.statusCode, 201);
  assert.equal(result.body.account.rankId, 'custom-chatmaster');
  const updated = await h.invoke('PATCH', '/api/admin/virtual-accounts/:id', {
    params: { id: result.body.account.id }, body: { statusText: 'متواجد' }
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.body.account.rankId, 'custom-chatmaster');
});

test('virtual-account routes require the dedicated capability', async () => {
  const h = harness();
  h.state.allowed = false;
  assert.equal((await h.invoke('GET', '/api/admin/virtual-accounts')).statusCode, 403);
  assert.equal((await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid })).statusCode, 403);
  assert.equal((await h.invoke('GET', '/api/admin/virtual-accounts', { user: { owner: true } })).statusCode, 200);
});

test('virtual-account policy stores reference status text and validates optional IP metadata', () => {
  const rooms = [{ id: 'public' }];
  const checked = validateVirtualAccountInput({
    ...valid, statusText: 'متواجد في الغرفة', ip: '203.0.113.17'
  }, { rooms });
  assert.equal(checked.error, undefined);
  assert.equal(checked.value.statusText, 'متواجد في الغرفة');
  assert.equal(checked.value.ip, '203.0.113.17');
  assert.match(validateVirtualAccountInput({ ...valid, ip: 'not-an-ip' }, { rooms }).error, /IP/);
  assert.equal(validateVirtualAccountInput({ ...valid, ip: '' }, { rooms }).value.ip, '');
});

test('virtual accounts are created with stable identity and manual-only speech', async () => {
  const h = harness();
  const result = await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  assert.equal(result.statusCode, 201);
  assert.equal(result.body.account.id, 'virtual-id-1');
  assert.equal(result.body.account.speechMode, 'manual');
  assert.equal(result.body.account.enabled, true);
  assert.equal(result.body.account.statusText, '');
  assert.equal(result.body.account.ip, '');
  assert.equal(h.state.saves, 1);
  assert.equal(h.state.events[0][0], 'virtual-accounts-updated');
});

test('virtual-account create, update and delete recheck permission inside the persistence lock', async () => {
  const h = harness();
  h.state.revokeOnTransaction = true;
  const deniedCreate = await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  assert.equal(deniedCreate.statusCode, 403);
  assert.equal(h.db.virtualAccounts.length, 0);

  h.state.allowed = true;
  h.state.revokeOnTransaction = false;
  await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  const id = h.db.virtualAccounts[0].id;

  h.state.revokeOnTransaction = true;
  const deniedUpdate = await h.invoke('PATCH', '/api/admin/virtual-accounts/:id', {
    params: { id }, body: { enabled: false }
  });
  assert.equal(deniedUpdate.statusCode, 403);
  assert.equal(h.db.virtualAccounts[0].enabled, true);

  h.state.allowed = true;
  h.state.allowed = true;
  const deniedDelete = await h.invoke('DELETE', '/api/admin/virtual-accounts/:id', { params: { id } });
  assert.equal(deniedDelete.statusCode, 403);
  assert.equal(h.db.virtualAccounts.length, 1);
});

test('virtual-account image upload removes the new file if permission is revoked inside the lock', async () => {
  const h = harness();
  await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  const id = h.db.virtualAccounts[0].id;
  h.state.revokeOnTransaction = true;
  const result = await h.invoke('POST', '/api/admin/virtual-accounts/:id/image', {
    params: { id }, file: { filename: 'revoked.png', path: '/uploads/revoked.png' }
  });
  assert.equal(result.statusCode, 403);
  assert.deepEqual(h.state.removedUploads, ['revoked.png']);
  assert.equal(h.db.virtualAccounts[0].image, '');
});

test('virtual-account creation and updates reject names reserved by real members or guests', async () => {
  const h = harness();
  h.db.users = { 'عضو حقيقي': { name: 'عضو حقيقي' } };
  h.db.guests = { 'زائر حقيقي': { name: 'زائر حقيقي' } };

  const memberCollision = await h.invoke('POST', '/api/admin/virtual-accounts', {
    body: { ...valid, name: '  عضو   حقيقي ' }
  });
  assert.equal(memberCollision.statusCode, 400);
  assert.match(memberCollision.body.error, /محجوز/);

  const guestCollision = await h.invoke('POST', '/api/admin/virtual-accounts', {
    body: { ...valid, name: 'زائر حقيقي' }
  });
  assert.equal(guestCollision.statusCode, 400);
  assert.match(guestCollision.body.error, /محجوز/);

  await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  const id = h.db.virtualAccounts[0].id;
  const updateCollision = await h.invoke('PATCH', '/api/admin/virtual-accounts/:id', {
    params: { id }, body: { name: 'عضو حقيقي' }
  });
  assert.equal(updateCollision.statusCode, 400);
  assert.equal(h.db.virtualAccounts[0].name, valid.name);
});

test('virtual-account validation rejects duplicate names, unknown rooms and unsafe images', () => {
  const rooms = [{ id: 'public' }];
  const first = { id: 'one', ...valid };
  assert.match(validateVirtualAccountInput(valid, { rooms, existing: [first] }).error, /مستخدم/);
  assert.match(validateVirtualAccountInput({ ...valid, roomId: 'missing' }, { rooms }).error, /الغرفة/);
  assert.match(validateVirtualAccountInput({ ...valid, image: 'https://example.com/a.png' }, { rooms }).error, /الصورة/);
  assert.match(validateVirtualAccountInput({ ...valid, rankColor: 'red' }, { rooms }).error, /اللون/);
  assert.match(validateVirtualAccountInput({ ...valid, name: 'اسم\u0000خبيث' }, { rooms }).error, /اسم الحساب/);
  assert.equal(normalizeVirtualAccounts([{ id: 'one', ...valid, name: '  مساعد   الغرفة  ' }], rooms)[0].name, 'مساعد الغرفة');
});

test('normalization bounds records, drops invalid rows, and does not accept human account data', () => {
  const rows = Array.from({ length: MAX_VIRTUAL_ACCOUNTS + 5 }, (_, i) => ({ id: 'id-' + i, ...valid, name: 'مساعد ' + i, roomId: 'public', enabled: true, speechMode: 'autonomous', password: 'secret', ip: '127.0.0.1' }));
  const normalized = normalizeVirtualAccounts(rows, [{ id: 'public' }]);
  assert.equal(normalized.length, MAX_VIRTUAL_ACCOUNTS);
  assert.equal(normalized[0].speechMode, 'manual');
  assert.equal(Object.hasOwn(normalized[0], 'password'), false);
  assert.equal(normalized[0].ip, '127.0.0.1');
});

test('manual speech is transparent, filtered, and rate-limited for enabled virtual accounts', async () => {
  const h = harness();
  await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  const id = h.db.virtualAccounts[0].id;
  const sent = await h.invoke('POST', '/api/admin/virtual-accounts/:id/speak', { params: { id }, body: { text: 'أهلاً بالجميع' } });
  assert.equal(sent.statusCode, 200);
  assert.equal(sent.body.message.virtualAccount, true);
  assert.equal(sent.body.message.role, 'virtual');
  assert.equal(sent.body.message.profile.rank, '');
  assert.equal(sent.body.message.profile.rankLabel, 'رتبة عرض: بدون رتبة');
  assert.equal(sent.body.message.room, 'public');
  assert.equal(h.state.messages.length, 1);
  assert.equal((await h.invoke('POST', '/api/admin/virtual-accounts/:id/speak', { params: { id }, body: { text: 'رسالة ثانية' } })).statusCode, 429);
  h.state.now += 10001;
  h.state.blocked = 'كلمة ممنوعة';
  assert.equal((await h.invoke('POST', '/api/admin/virtual-accounts/:id/speak', { params: { id }, body: { text: 'كلمة ممنوعة' } })).statusCode, 400);
  assert.equal(h.state.messages.length, 1);
});

test('disabled virtual accounts cannot speak', async () => {
  const h = harness();
  await h.invoke('POST', '/api/admin/virtual-accounts', { body: { ...valid, enabled: false } });
  const id = h.db.virtualAccounts[0].id;
  assert.equal((await h.invoke('POST', '/api/admin/virtual-accounts/:id/speak', { params: { id }, body: { text: 'مرحباً' } })).statusCode, 409);
  assert.equal(h.state.messages.length, 0);
});

test('offline virtual accounts cannot speak and receive an accurate status explanation', async () => {
  const h = harness();
  await h.invoke('POST', '/api/admin/virtual-accounts', { body: { ...valid, status: 'offline' } });
  const id = h.db.virtualAccounts[0].id;
  const result = await h.invoke('POST', '/api/admin/virtual-accounts/:id/speak', { params: { id }, body: { text: 'مرحباً' } });
  assert.equal(result.statusCode, 409);
  assert.match(result.body.error, /حالة متاحة أو مشغول أو بالخارج/);
  assert.equal(h.state.messages.length, 0);
});

test('virtual-account image upload persists a safe public path and retires the replaced image', async () => {
  const h = harness();
  await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  const id = h.db.virtualAccounts[0].id;
  h.db.virtualAccounts[0].image = '/uploads/old.png';
  const result = await h.invoke('POST', '/api/admin/virtual-accounts/:id/image', {
    params: { id }, file: { filename: 'new-image.png', path: '/uploads/new-image.png' }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.image, '/uploads/new-image.png');
  assert.equal(h.db.virtualAccounts[0].image, '/uploads/new-image.png');
  assert.deepEqual(h.state.removedPublic, ['/uploads/old.png']);
});

test('failed virtual-account image persistence removes the unreferenced new upload', async () => {
  const h = harness();
  await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  h.state.failSave = true;
  const id = h.db.virtualAccounts[0].id;
  const result = await h.invoke('POST', '/api/admin/virtual-accounts/:id/image', {
    params: { id }, file: { filename: 'failed.png', path: '/uploads/failed.png' }
  });
  assert.equal(result.statusCode, 500);
  assert.deepEqual(h.state.removedUploads, ['failed.png']);
  assert.equal(h.db.virtualAccounts[0].image, '');
});

test('virtual-account updates and deletes persist and emit events', async () => {
  const h = harness();
  await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  const id = h.db.virtualAccounts[0].id;
  const updated = await h.invoke('PATCH', '/api/admin/virtual-accounts/:id', { params: { id }, body: { enabled: false, status: 'away' } });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.body.account.enabled, false);
  assert.equal(updated.body.account.status, 'away');
  const deleted = await h.invoke('DELETE', '/api/admin/virtual-accounts/:id', { params: { id } });
  assert.equal(deleted.statusCode, 200);
  assert.equal(h.db.virtualAccounts.length, 0);
  assert.equal(h.state.events.length, 3);
});

test('failed persistence rolls back virtual-account state and emits no update', async () => {
  const h = harness();
  h.state.failSave = true;
  const result = await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.virtualAccounts.length, 0);
  assert.equal(h.state.events.length, 0);
  assert.equal(h.state.logs.length, 1);
});

test('virtual-account limit is enforced without writing', async () => {
  const h = harness();
  h.db.virtualAccounts = Array.from({ length: MAX_VIRTUAL_ACCOUNTS }, (_, i) => ({ id: 'id-' + i, ...valid, name: 'حساب ' + i }));
  const result = await h.invoke('POST', '/api/admin/virtual-accounts', { body: { ...valid, name: 'حساب جديد' } });
  assert.equal(result.statusCode, 409);
  assert.equal(h.state.saves, 0);
});


test('virtual-account speech reserves cooldown before async persistence to prevent concurrent duplicates', async () => {
  const h = harness();
  await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  const id = h.db.virtualAccounts[0].id;
  let release;
  h.state.waitMessage = new Promise(resolve => { release = resolve; });
  const first = h.invoke('POST', '/api/admin/virtual-accounts/:id/speak', { params: { id }, body: { text: 'الرسالة الأولى' } });
  await Promise.resolve();
  const second = await h.invoke('POST', '/api/admin/virtual-accounts/:id/speak', { params: { id }, body: { text: 'رسالة مكررة' } });
  assert.equal(second.statusCode, 429);
  release();
  const sent = await first;
  assert.equal(sent.statusCode, 200);
  assert.equal(h.state.messages.length, 1);
});

test('monitor logging failure does not report a persisted virtual-account message as failed', async () => {
  const h = harness();
  await h.invoke('POST', '/api/admin/virtual-accounts', { body: valid });
  h.state.failMonitor = true;
  const id = h.db.virtualAccounts[0].id;
  const result = await h.invoke('POST', '/api/admin/virtual-accounts/:id/speak', { params: { id }, body: { text: 'رسالة محفوظة' } });
  assert.equal(result.statusCode, 200);
  assert.equal(h.state.messages.length, 1);
  assert.equal(h.state.events.at(-1)[0], 'room:public');
  assert.match(h.state.logs[0][0], /monitoring record failed/i);
});
