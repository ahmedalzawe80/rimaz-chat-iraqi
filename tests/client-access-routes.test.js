'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerClientAccessRoutes } = require('../lib/admin/client-access-routes');

function harness(overrides = {}) {
  const routes = new Map();
  const db = { siteSettings: { siteName: 'ريماز', modules: { wall: true } } };
  const state = { saves: 0, allowed: true, failSave: false, revokeInside: false };
  const app = {
    get(path, ...handlers) { routes.set('GET ' + path, handlers); },
    put(path, ...handlers) { routes.set('PUT ' + path, handlers); }
  };
  registerClientAccessRoutes(app, {
    requireAdmin: (_req, _res, next) => next(),
    isOwner: user => !!user?.owner,
    hasPermission: (_user, permission) => permission === 'site_admin' && state.allowed,
    db,
    withChatPersistenceTransaction: async callback => {
      if (state.revokeInside) state.allowed = false;
      return callback();
    },
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk failure'); },
    logger: { error() {} },
    ...overrides
  });
  async function call(method, path, { user = { owner: true }, body = {} } = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers);
    const result = { statusCode: 200, body: null, headers: {} };
    const res = {
      set(name, value) { result.headers[name] = value; return this; },
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = value; return this; }
    };
    await handlers.at(-1)({ user, body }, res);
    return result;
  }
  return { call, db, state };
}

test('client access settings default to allowing all clients and expose the supported lists', async () => {
  const h = harness();
  const result = await h.call('GET', '/api/admin/client-access');
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.clientAccess.browsers.allowAll, true);
  assert.equal(result.body.clientAccess.operatingSystems.allowAll, true);
  assert.ok(result.body.browsers.chrome);
  assert.ok(result.body.operatingSystems.windowsPhone);
});

test('client access settings persist independently without overwriting other site settings', async () => {
  const h = harness();
  const clientAccess = {
    browsers: { allowAll: false, allowed: { chrome: true, safari: false } },
    operatingSystems: { allowAll: false, allowed: { windows: true, android: false } }
  };
  const result = await h.call('PUT', '/api/admin/client-access', { body: { clientAccess } });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(h.db.siteSettings.clientAccess.browsers.allowed, { chrome: true, safari: false, internetExplorer: false, androidWebview: false, firefox: false, opera: false, edge: false, samsungInternet: false });
  assert.equal(h.db.siteSettings.siteName, 'ريماز');
  assert.deepEqual(h.db.siteSettings.modules, { wall: true });
  assert.equal(h.state.saves, 1);
});

test('unknown browser or operating-system keys are rejected before persistence', async () => {
  const h = harness();
  const clientAccess = {
    browsers: { allowAll: false, allowed: { madeUpBrowser: true } },
    operatingSystems: { allowAll: true, allowed: {} }
  };
  const result = await h.call('PUT', '/api/admin/client-access', { body: { clientAccess } });
  assert.equal(result.statusCode, 400);
  assert.equal(h.state.saves, 0);
});

test('client access update rolls back settings when durable persistence fails', async () => {
  const h = harness();
  const previous = h.db.siteSettings;
  h.state.failSave = true;
  const result = await h.call('PUT', '/api/admin/client-access', {
    body: { clientAccess: { browsers: { allowAll: false, allowed: {} }, operatingSystems: { allowAll: true, allowed: {} } } }
  });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.siteSettings, previous);
  assert.equal(h.state.saves, 1);
});

test('client access update rechecks permission after waiting for persistence', async () => {
  const h = harness();
  const previous = h.db.siteSettings;
  h.state.revokeInside = true;
  const result = await h.call('PUT', '/api/admin/client-access', {
    user: { owner: false },
    body: { clientAccess: { browsers: { allowAll: false, allowed: {} }, operatingSystems: { allowAll: true, allowed: {} } } }
  });
  assert.equal(result.statusCode, 403);
  assert.equal(h.db.siteSettings, previous);
  assert.equal(h.state.saves, 0);
});
