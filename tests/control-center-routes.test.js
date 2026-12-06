'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerControlCenterRoutes } = require('../lib/admin/control-center-routes');

function setup(overrides = {}) {
  const routes = new Map(), events = [];
  const db = {
    siteSettings: { siteName: 'Rimaz', modules: { wall: true, privateChat: true, voiceRooms: true, videoCalls: true, gifts: true } },
    adminAuditLogs: [],
    ...overrides.db
  };
  const defaults = { wall: true, privateChat: true, voiceRooms: true, videoCalls: true, gifts: true };
  const app = {
    get(path, ...handlers) { routes.set(`GET ${path}`, handlers); },
    put(path, ...handlers) { routes.set(`PUT ${path}`, handlers); }
  };
  const deps = {
    requireAdmin: (_req, _res, next) => next(),
    requireAuth: (_req, _res, next) => next(),
    isOwner: user => user?.role === 'owner',
    hasPermission: (user, permission) => user?.permissions?.includes(permission),
    db,
    DEFAULT_SITE_MODULES: defaults,
    withChatPersistenceTransaction: work => work(),
    subscriptionAudit(actor, action, target, details, route) {
      db.adminAuditLogs = [{ actor: actor.name, action, target, details, route }, ...(db.adminAuditLogs || [])].slice(0, 500);
    },
    saveAsync: async () => true,
    io: { emit: (...args) => events.push(args) },
    logger: { error() {} },
    ...overrides.deps
  };
  registerControlCenterRoutes(app, deps);
  const response = () => ({
    statusCode: 200, headers: {}, body: undefined,
    status(code) { this.statusCode = code; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    json(value) { this.body = value; return this; }
  });
  async function call(method, path, req = {}) {
    const handlers = routes.get(`${method} ${path}`);
    assert.ok(handlers, `Missing route ${method} ${path}`);
    const res = response();
    await handlers[handlers.length - 1]({ body: {}, ...req }, res);
    return res;
  }
  return { routes, db, events, call, defaults };
}

test('registers the existing control-center read and update routes', () => {
  const { routes } = setup();
  assert.deepEqual([...routes.keys()], [
    'GET /api/admin/control-center',
    'PUT /api/admin/control-center'
  ]);
});

test('control-center reads require owner or exact permission and return no-store settings', async () => {
  const { call, defaults } = setup();
  const denied = await call('GET', '/api/admin/control-center', { user: { name: 'staff' } });
  assert.equal(denied.statusCode, 403);
  const allowed = await call('GET', '/api/admin/control-center', { user: { name: 'staff', permissions: ['control_center_manage'] } });
  assert.equal(allowed.statusCode, 200);
  assert.equal(allowed.headers['Cache-Control'], 'no-store');
  assert.deepEqual(allowed.body.modules, defaults);
  assert.equal(Object.hasOwn(allowed.body, 'settings'), false);
});

test('updates only known module keys, normalizes values to booleans, and emits after save', async () => {
  const { call, db, events } = setup();
  const res = await call('PUT', '/api/admin/control-center', {
    user: { name: 'admin', permissions: ['control_center_manage'] },
    body: { modules: { wall: false, gifts: 'true', unknown: true } }
  });
  assert.equal(res.statusCode, 200);
  assert.equal(db.siteSettings.siteName, 'Rimaz');
  assert.equal(res.body.modules.wall, false);
  assert.equal(res.body.modules.gifts, false);
  assert.equal(Object.hasOwn(res.body.modules, 'unknown'), false);
  assert.deepEqual(events, [['site-settings-changed', { modules: res.body.modules }]]);
});

test('control-center update rejects permission revoked while waiting for persistence lock', async () => {
  let checks = 0;
  const originalSettings = { siteName: 'Rimaz', modules: { wall: true } };
  const originalAudit = [{ id: 'old' }];
  const h = setup({
    db: { siteSettings: originalSettings, adminAuditLogs: originalAudit },
    deps: {
      hasPermission: (_user, permission) => permission === 'control_center_manage' && ++checks === 1
    }
  });
  const result = await h.call('PUT', '/api/admin/control-center', {
    user: { name: 'staff', permissions: ['control_center_manage'] },
    body: { modules: { wall: false } }
  });
  assert.equal(result.statusCode, 403);
  assert.equal(checks, 2);
  assert.equal(h.db.siteSettings, originalSettings);
  assert.equal(h.db.adminAuditLogs, originalAudit);
  assert.deepEqual(h.events, []);
});

test('failed persistence restores settings and audit history and emits no event', async () => {
  const originalSettings = { siteName: 'Rimaz', modules: { wall: true } };
  const originalAudit = [{ id: 'existing' }];
  const { call, db, events } = setup({
    db: { siteSettings: originalSettings, adminAuditLogs: originalAudit },
    deps: { saveAsync: async () => { throw new Error('disk unavailable'); } }
  });
  const res = await call('PUT', '/api/admin/control-center', {
    user: { name: 'admin', permissions: ['control_center_manage'] },
    body: { modules: { wall: false } }
  });
  assert.equal(res.statusCode, 500);
  assert.equal(db.siteSettings, originalSettings);
  assert.equal(db.adminAuditLogs, originalAudit);
  assert.deepEqual(events, []);
});
