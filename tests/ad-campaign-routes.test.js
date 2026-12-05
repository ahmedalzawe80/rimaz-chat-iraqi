'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerAdCampaignRoutes } = require('../lib/admin/ad-campaign-routes');

function setup(overrides = {}) {
  const routes = new Map(), effects = [];
  const state = { allowedOverride: null, revokeDuringUpload: false, revokeDuringTransaction: false, uploadParses: 0 };
  const db = { adCampaigns: [], adminAuditLogs: [], ...overrides.db };
  const app = {
    get(path, ...handlers) { routes.set(`GET ${path}`, handlers); },
    post(path, ...handlers) { routes.set(`POST ${path}`, handlers); },
    patch(path, ...handlers) { routes.set(`PATCH ${path}`, handlers); },
    delete(path, ...handlers) { routes.set(`DELETE ${path}`, handlers); }
  };
  const deps = {
    requireAdmin: (_req, _res, next) => next(),
    requireAuth: (_req, _res, next) => next(),
    isOwner: user => user?.role === 'owner',
    hasPermission: (user, permission) => state.allowedOverride === null ? user?.permissions?.includes(permission) : state.allowedOverride,
    db,
    uploadImage: { single: () => (_req, _res, next) => { state.uploadParses++; if (state.revokeDuringUpload) state.allowedOverride = false; next(); } },
    validateUploadedContent: () => (_req, _res, next) => next(),
    removeUploadedFile: file => effects.push(`remove-upload:${file?.filename || ''}`),
    removePublicUploadIfUnreferenced: url => effects.push(`remove-public:${url}`),
    crypto: { randomUUID: () => 'generated-ad' },
    withChatPersistenceTransaction: work => { if (state.revokeDuringTransaction) state.allowedOverride = false; return work(); },
    saveAsync: async () => true,
    subscriptionAudit(actor, action, target, details, route) {
      db.adminAuditLogs = [{ action, target, details, route }, ...(db.adminAuditLogs || [])].slice(0, 500);
    },
    logger: { error() {} },
    ...overrides.deps
  };
  registerAdCampaignRoutes(app, deps);
  const response = () => ({
    statusCode: 200, headers: {}, body: undefined,
    status(code) { this.statusCode = code; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    json(value) { this.body = value; return this; }
  });
  async function call(method, path, req = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'Missing route ' + method + ' ' + path);
    const res = response();
    const request = { body: {}, params: {}, ...req };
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
      await handlers[index](request, res, next);
      if (called) await nextPromise;
    }
    await run(0);
    return res;
  }
  return { routes, db, effects, state, call };
}

test('registers existing admin and public campaign endpoints without changing their paths', () => {
  const { routes } = setup();
  assert.deepEqual([...routes.keys()], [
    'GET /api/admin/ads',
    'POST /api/admin/ads',
    'PATCH /api/admin/ads/:id',
    'DELETE /api/admin/ads/:id',
    'GET /api/public/ads'
  ]);
});

test('campaign listing is permission-gated and uncached', async () => {
  const { call } = setup();
  const denied = await call('GET', '/api/admin/ads', { user: { name: 'staff' } });
  assert.equal(denied.statusCode, 403);
  const allowed = await call('GET', '/api/admin/ads', { user: { name: 'staff', permissions: ['ads_manage'] } });
  assert.equal(allowed.statusCode, 200);
  assert.equal(allowed.headers['Cache-Control'], 'no-store');
});

test('campaign creation rechecks management permission after multipart parsing', async () => {
  const h = setup();
  h.state.revokeDuringUpload = true;
  const result = await h.call('POST', '/api/admin/ads', {
    user: { name: 'admin', permissions: ['ads_manage'] },
    body: { title: 'Campaign' },
    file: { filename: 'revoked.png' }
  });
  assert.equal(result.statusCode, 403);
  assert.equal(h.state.uploadParses, 1);
  assert.deepEqual(h.db.adCampaigns, []);
  assert.ok(h.effects.includes('remove-upload:revoked.png'));
});

test('campaign creation rechecks management permission when its persistence transaction is dequeued', async () => {
  const h = setup();
  h.state.revokeDuringTransaction = true;
  const result = await h.call('POST', '/api/admin/ads', {
    user: { name: 'admin', permissions: ['ads_manage'] },
    body: { title: 'Campaign' },
    file: { filename: 'queued-revoked.png' }
  });

  assert.equal(result.statusCode, 403);
  assert.equal(h.state.uploadParses, 1);
  assert.deepEqual(h.db.adCampaigns, []);
  assert.deepEqual(h.db.adminAuditLogs, []);
  assert.ok(h.effects.includes('remove-upload:queued-revoked.png'));
});

test('campaign creation validates fields, records audit, and rolls back failed persistence', async () => {
  const original = [{ id: 'existing' }], originalAudit = [{ id: 'audit' }];
  const { call, db, effects } = setup({
    db: { adCampaigns: original, adminAuditLogs: originalAudit },
    deps: { saveAsync: async () => { throw new Error('disk unavailable'); } }
  });
  const user = { name: 'admin', permissions: ['ads_manage'] };
  const invalid = await call('POST', '/api/admin/ads', { user, body: { title: 'x' }, file: { filename: 'bad.png' } });
  assert.equal(invalid.statusCode, 400);
  assert.ok(effects.includes('remove-upload:bad.png'));
  const failed = await call('POST', '/api/admin/ads', {
    user, body: { title: 'Campaign', url: 'https://example.com' }, file: { filename: 'new.png' }
  });
  assert.equal(failed.statusCode, 500);
  assert.equal(db.adCampaigns, original);
  assert.equal(db.adminAuditLogs, originalAudit);
  assert.ok(effects.includes('remove-upload:new.png'));
});

test('campaign creation rejects an explicitly supplied invalid end date', async () => {
  const { call, db, effects } = setup();
  const result = await call('POST', '/api/admin/ads', {
    user: { name: 'admin', permissions: ['ads_manage'] },
    body: { title: 'Campaign', endsAt: 'not-a-date' },
    file: { filename: 'invalid-date.png' }
  });
  assert.equal(result.statusCode, 400);
  assert.deepEqual(db.adCampaigns, []);
  assert.ok(effects.includes('remove-upload:invalid-date.png'));
});

test('campaign update and delete preserve rollback and clean media only after durable deletion', async () => {
  const original = [{ id: 'ad-1', title: 'Original', enabled: false, image: '/uploads/ad-1.png' }];
  const originalAudit = [{ id: 'audit' }];
  const failing = setup({
    db: { adCampaigns: original, adminAuditLogs: originalAudit },
    deps: { saveAsync: async () => { throw new Error('disk unavailable'); } }
  });
  const user = { name: 'admin', permissions: ['ads_manage'] };
  const update = await failing.call('PATCH', '/api/admin/ads/:id', { user, params: { id: 'ad-1' }, body: { title: 'Changed' } });
  assert.equal(update.statusCode, 500);
  assert.equal(failing.db.adCampaigns, original);
  const remove = await failing.call('DELETE', '/api/admin/ads/:id', { user, params: { id: 'ad-1' } });
  assert.equal(remove.statusCode, 500);
  assert.equal(failing.db.adCampaigns, original);
  assert.equal(failing.db.adminAuditLogs, originalAudit);
  assert.equal(failing.effects.some(x => x.startsWith('remove-public:')), false);

  const successful = setup({ db: { adCampaigns: original }, deps: { saveAsync: async () => true } });
  const deleted = await successful.call('DELETE', '/api/admin/ads/:id', { user, params: { id: 'ad-1' } });
  assert.equal(deleted.statusCode, 200);
  assert.deepEqual(successful.db.adCampaigns, []);
  assert.deepEqual(successful.effects, ['remove-public:/uploads/ad-1.png']);
});

test('public feed exposes only enabled campaigns inside their schedule and caps the result', async () => {
  const now = Date.now();
  const { call } = setup({
    db: { adCampaigns: [
      { id: 'active', title: 'Active', startsAt: now - 1000, endsAt: now + 10000 },
      { id: 'disabled', title: 'Disabled', enabled: false, startsAt: now - 1000 },
      { id: 'future', title: 'Future', startsAt: now + 10000 },
      ...Array.from({ length: 7 }, (_, i) => ({ id: `extra-${i}`, title: `Extra ${i}`, startsAt: now - 1000 }))
    ] }
  });
  const res = await call('GET', '/api/public/ads');
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Cache-Control'], 'public, max-age=30');
  assert.equal(res.body.items.some(item => item.id === 'disabled' || item.id === 'future'), false);
  assert.equal(res.body.items.length, 5);
});
