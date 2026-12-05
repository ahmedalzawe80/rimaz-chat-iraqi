'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { registerSiteSettingsRoutes } = require('../lib/admin/site-settings-routes');

const DEFAULT_SITE_MODULES = {
  wall: true, privateChat: true, voiceRooms: true,
  videoCalls: true, gifts: true
};

function harness(overrides = {}) {
  const routes = new Map();
  const state = { allowed: true, saves: 0, transactions: 0, events: [], logs: [] };
  const db = {
    siteSettings: { siteName: 'ريماز', modules: { wall: true, privateChat: true } },
    adminAuditLogs: [{ id: 'old-audit' }]
  };
  const app = {
    get(path, ...handlers) { routes.set('GET ' + path, handlers); },
    put(path, ...handlers) { routes.set('PUT ' + path, handlers); }
  };
  registerSiteSettingsRoutes(app, {
    requireAdmin: (_req, _res, next) => next(),
    isOwner: user => user?.owner === true,
    hasPermission: (_user, permission) => permission === 'site_admin' && state.allowed,
    db,
    DEFAULT_SITE_MODULES,
    withChatPersistenceTransaction: async callback => { state.transactions++; return callback(); },
    crypto: { randomUUID },
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk unavailable'); },
    io: { emit: (...args) => state.events.push(args) },
    logger: { error: (...args) => state.logs.push(args) },
    ...overrides
  });

  async function invoke(method, path, { user = {}, body = {} } = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route should be registered');
    const req = { user, body };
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

test('public site settings retain defaults and no-store cache policy', async () => {
  const h = harness();
  const result = await h.invoke('GET', '/api/public/settings');
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(result.body.siteName, 'ريماز');
  assert.equal(result.body.allowRegistration, true);
  assert.deepEqual(result.body.modules, { wall: true, privateChat: true });
});

test('site settings reads and writes require owner or exact site_admin permission', async () => {
  const h = harness();
  assert.equal((await h.invoke('GET', '/api/admin/site-settings')).statusCode, 200);
  h.state.allowed = false;
  assert.equal((await h.invoke('GET', '/api/admin/site-settings')).statusCode, 403);
  assert.equal((await h.invoke('PUT', '/api/admin/site-settings', { body: { siteName: 'غير مسموح' } })).statusCode, 403);
  const owner = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { owner: true, name: 'owner' },
    body: { siteName: 'الموقع' }
  });
  assert.equal(owner.statusCode, 200);
});

test('site settings normalize bounded text and only known module switches', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'manager' },
    body: {
      siteName: '  موقع جديد  '.padEnd(70, 'x'),
      tagline: '  وصف  ',
      notice: ' تنبيه ',
      allowRegistration: false,
      allowGuests: true,
      modules: { wall: false, gifts: 'true', unknownFeature: false }
    }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.settings.siteName.length, 60);
  assert.equal(result.body.settings.tagline, 'وصف');
  assert.equal(result.body.settings.notice, 'تنبيه');
  assert.equal(result.body.settings.allowRegistration, false);
  assert.equal(result.body.settings.modules.wall, false);
  assert.equal(result.body.settings.modules.gifts, false);
  assert.equal(Object.hasOwn(result.body.settings.modules, 'unknownFeature'), false);
  assert.equal(h.state.saves, 1);
  assert.equal(h.state.transactions, 1);
  assert.equal(h.state.events[0][0], 'site-settings-changed');
  assert.equal(h.db.adminAuditLogs[0].actor, 'manager');
});

test('empty site name is rejected before persistence', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/site-settings', { body: { siteName: '   ' } });
  assert.equal(result.statusCode, 400);
  assert.equal(h.state.saves, 0);
});

test('failed site settings persistence restores both settings and audit history', async () => {
  const h = harness();
  const oldSettings = h.db.siteSettings;
  const oldAudit = h.db.adminAuditLogs;
  h.state.failSave = true;
  const result = await h.invoke('PUT', '/api/admin/site-settings', {
    body: { siteName: 'موقع جديد' }
  });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.siteSettings, oldSettings);
  assert.equal(h.db.adminAuditLogs, oldAudit);
  assert.equal(h.state.events.length, 0);
  assert.equal(h.state.logs.length, 1);
});


test('site settings route rejects incomplete authorization dependencies at registration', () => {
  const app = { get() {}, put() {} };
  assert.throws(() => registerSiteSettingsRoutes(app, {
    requireAdmin() {}, isOwner() {}, db: {}, DEFAULT_SITE_MODULES,
    withChatPersistenceTransaction() {}, crypto: { randomUUID }, saveAsync() {}, io: { emit() {} }
  }), /authorization, persistence, and event dependencies/);
});
