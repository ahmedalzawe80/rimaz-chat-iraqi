'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerLoginHistoryRoutes } = require('../lib/admin/login-history-routes');

function setup(options = {}) {
  const routes = new Map();
  const db = { loginHistory: options.loginHistory ?? [{ name: 'alice', at: 1, ip: '203.0.113.0' }, { name: 'bob', at: 2 }], profiles: { alice: { displayName: 'زخرفة أليس' } } };
  const state = { saves: 0, failSave: false, permission: true };
  const pass = (_req, _res, next) => next();
  const app = {
    get(path, ...handlers) { routes.set('GET ' + path, handlers); },
    delete(path, ...handlers) { routes.set('DELETE ' + path, handlers); }
  };
  registerLoginHistoryRoutes(app, {
    requireAdmin: pass,
    isOwner: user => user?.role === 'owner',
    hasPermission: (user, permission) => permission === 'site_admin' && state.permission && user?.permissions?.includes('site_admin'),
    db,
    withChatPersistenceTransaction: work => { if (state.revokeOnTransaction) state.permission = false; return work(); },
    saveAsync: async () => {
      state.saves++;
      if (state.failSave) throw new Error('disk unavailable');
    },
    logger: { error() {} }
  });

  async function call(method, path, user = { name: 'admin' }) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route registered: ' + method + ' ' + path);
    const result = { status: 200, headers: {}, body: null };
    const res = {
      status(code) { result.status = code; return this; },
      set(name, value) { result.headers[name] = value; return this; },
      json(value) { result.body = value; return this; }
    };
    await handlers[handlers.length - 1]({ user }, res);
    return result;
  }

  return { call, db, state, routes };
}

test('login history read is restricted and returns a no-store bounded view', async () => {
  const h = setup();
  const denied = await h.call('GET', '/api/admin/login-history');
  assert.equal(denied.status, 403);
  const allowed = await h.call('GET', '/api/admin/login-history', { name: 'admin', permissions: ['site_admin'] });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers['Cache-Control'], 'no-store');
  assert.equal(allowed.body.total, 2);
  assert.equal(allowed.body.items.length, 2);
});

test('login history clear commits an empty list only for site administrators', async () => {
  const h = setup();
  const denied = await h.call('DELETE', '/api/admin/login-history');
  assert.equal(denied.status, 403);
  const allowed = await h.call('DELETE', '/api/admin/login-history', { name: 'admin', permissions: ['site_admin'] });
  assert.equal(allowed.status, 200);
  assert.deepEqual(h.db.loginHistory, []);
  assert.deepEqual(allowed.body, { ok: true, items: [], total: 0 });
  assert.equal(h.state.saves, 1);
});

test('failed login history clear restores the exact previous collection', async () => {
  const h = setup();
  const previous = h.db.loginHistory;
  h.state.failSave = true;
  const result = await h.call('DELETE', '/api/admin/login-history', { name: 'admin', permissions: ['site_admin'] });
  assert.equal(result.status, 500);
  assert.equal(h.db.loginHistory, previous);
  assert.equal(h.state.saves, 1);
});

test('login history clear rechecks authorization inside the persistence transaction', async () => {
  const h = setup();
  const previous = h.db.loginHistory;
  h.state.revokeOnTransaction = true;
  const result = await h.call('DELETE', '/api/admin/login-history', { name: 'admin', permissions: ['site_admin'] });
  assert.equal(result.status, 403);
  assert.equal(h.db.loginHistory, previous);
});


test('owner can inspect and clear login history without delegated site_admin permission', async () => {
  const h = setup();
  const owner = { name: 'owner', role: 'owner' };
  const read = await h.call('GET', '/api/admin/login-history', owner);
  assert.equal(read.status, 200);
  const cleared = await h.call('DELETE', '/api/admin/login-history', owner);
  assert.equal(cleared.status, 200);
  assert.deepEqual(h.db.loginHistory, []);
  assert.equal(h.state.saves, 1);
});

test('login history read caps returned rows at 500 and does not mutate stored history', async () => {
  const history = Array.from({ length: 750 }, (_, index) => ({ id: String(index), at: index }));
  const h = setup({ loginHistory: history });
  const result = await h.call('GET', '/api/admin/login-history', { name: 'admin', permissions: ['site_admin'] });
  assert.equal(result.status, 200);
  assert.equal(result.body.total, 750);
  assert.equal(result.body.items.length, 500);
  assert.equal(h.db.loginHistory.length, 750);
  assert.equal(h.db.loginHistory[0].id, '0');
});

test('empty login history can be cleared idempotently', async () => {
  const h = setup({ loginHistory: [] });
  const result = await h.call('DELETE', '/api/admin/login-history', { name: 'admin', permissions: ['site_admin'] });
  assert.equal(result.status, 200);
  assert.deepEqual(h.db.loginHistory, []);
  assert.equal(h.state.saves, 1);
});


test('login history projects the saved decoration and full client IP for the reference table', async () => {
  const h = setup({
    loginHistory: [{ name: 'alice', at: 1, ip: '203.0.113.0', clientIp: '203.0.113.47' }]
  });
  const result = await h.call('GET', '/api/admin/login-history', { name: 'admin', permissions: ['site_admin'] });
  assert.equal(result.status, 200);
  assert.equal(result.body.items[0].decoration, 'زخرفة أليس');
  assert.equal(result.body.items[0].clientIp, '203.0.113.47');
});

test('login history view never exposes the internal browser identity hash', async () => {
  const h = setup({
    loginHistory: [{ name: 'alice', at: 1, ip: '203.0.113.0', clientIp: '203.0.113.47', deviceKeyHash: 'a'.repeat(64) }]
  });
  const result = await h.call('GET', '/api/admin/login-history', { name: 'admin', permissions: ['site_admin'] });
  assert.equal(result.status, 200);
  assert.equal(Object.hasOwn(result.body.items[0], 'deviceKeyHash'), false);
  assert.equal(JSON.stringify(result.body).includes('a'.repeat(64)), false);
});
