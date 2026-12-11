'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerBotRoutes } = require('../lib/admin/bot-routes');

function harness(overrides = {}) {
  const routes = new Map();
  const state = { events: [], logs: [], saves: 0, allowed: true };
  const db = { botSettings: { welcome: { enabled: false } } };
  const app = {
    get(path, ...handlers) { routes.set('GET ' + path, handlers); },
    put(path, ...handlers) { routes.set('PUT ' + path, handlers); }
  };
  const dependencies = {
    requireAdmin: (_req, _res, next) => next(),
    isOwner: user => user?.owner === true,
    hasPermission: (_user, permission) => permission === 'bots_manage' && state.allowed,
    db,
    normalizedBotSettings: value => ({
      welcome: { enabled: value?.welcome?.enabled === true, text: String(value?.welcome?.text || 'welcome').trim().slice(0, 240) },
      antiSpam: { enabled: value?.antiSpam?.enabled !== false },
      games: { enabled: value?.games?.enabled === true },
      stats: { enabled: value?.stats?.enabled === true },
      adminCommands: { enabled: value?.adminCommands?.enabled === true }
    }),
    withChatPersistenceTransaction: callback => callback(),
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk unavailable'); },
    io: { emit: (...args) => state.events.push(args) },
    logger: { error: (...args) => state.logs.push(args) },
    ...overrides
  };
  registerBotRoutes(app, dependencies);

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
    const handler = handlers[handlers.length - 1];
    await handler(req, res);
    return result;
  }
  return { invoke, state, db };
}

test('bot settings reads are private and require the exact management permission', async () => {
  const h = harness();
  assert.equal((await h.invoke('GET', '/api/admin/bots')).statusCode, 200);
  assert.equal(h.state.allowed, true);
  h.state.allowed = false;
  assert.equal((await h.invoke('GET', '/api/admin/bots')).statusCode, 403);
});

test('bot settings writes normalize values, persist, and emit an update event', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/bots', {
    body: { bots: { welcome: { enabled: true, text: '  أهلاً  ' }, games: { enabled: true }, antiSpam: { enabled: false } } }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.bots.welcome.text, 'أهلاً');
  assert.equal(result.body.bots.games.enabled, true);
  assert.equal(result.body.bots.antiSpam.enabled, false);
  assert.equal(h.state.saves, 1);
  assert.equal(h.state.events[0][0], 'bots-settings-updated');
});

test('invalid bot settings are rejected without saving', async () => {
  const h = harness();
  assert.equal((await h.invoke('PUT', '/api/admin/bots', { body: { bots: [] } })).statusCode, 400);
  assert.equal(h.state.saves, 0);
});

test('failed bot settings persistence restores the previous settings and emits no event', async () => {
  const h = harness();
  const previous = h.db.botSettings;
  h.state.failSave = true;
  const result = await h.invoke('PUT', '/api/admin/bots', { body: { bots: { games: { enabled: true } } } });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.botSettings, previous);
  assert.equal(h.state.events.length, 0);
  assert.equal(h.state.logs.length, 1);
});


test('bot settings writes reject permission revoked while waiting for persistence', async () => {
  let checks = 0;
  const h = harness({
    hasPermission: (_user, permission) => permission === 'bots_manage' && ++checks === 1
  });
  const previous = h.db.botSettings;
  const result = await h.invoke('PUT', '/api/admin/bots', {
    user: { name: 'staff' },
    body: { bots: { games: { enabled: true } } }
  });
  assert.equal(result.statusCode, 403);
  assert.equal(checks, 2);
  assert.equal(h.db.botSettings, previous);
  assert.equal(h.state.saves, 0);
  assert.deepEqual(h.state.events, []);
});
