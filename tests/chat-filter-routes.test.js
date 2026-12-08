'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerChatFilterRoutes } = require('../lib/admin/chat-filter-routes');

function setup() {
  const routes = new Map();
  const state = { allowed: true, revokeOnTransaction: false, saves: 0, logs: [] };
  const db = { chatFilter: { enabled: false, words: ['legacy'], monitorLog: [{ id: 'old' }] } };
  const app = {
    put(path, ...handlers) { routes.set('PUT ' + path, handlers); },
    delete(path, ...handlers) { routes.set('DELETE ' + path, handlers); }
  };
  registerChatFilterRoutes(app, {
    requireAdmin: (_req, _res, next) => next(),
    hasPermission: (_user, permission) => permission === 'chat_filter_manage' && state.allowed,
    db,
    withChatPersistenceTransaction: async work => {
      if (state.revokeOnTransaction) state.allowed = false;
      return work();
    },
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk unavailable'); },
    logger: { error: (...args) => state.logs.push(args) }
  });
  async function call(method, path, { user = {}, body = {} } = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route registered');
    const result = { statusCode: 200, body: null, headers: {} };
    const res = {
      status(code) { result.statusCode = code; return this; },
      set(name, value) { result.headers[name] = value; return this; },
      json(value) { result.body = value; return this; }
    };
    await handlers[handlers.length - 1]({ user, body }, res);
    return result;
  }
  return { routes, state, db, call };
}

test('chat-filter routes register the existing settings and monitor-log endpoints', () => {
  const h = setup();
  assert.deepEqual([...h.routes.keys()], [
    'DELETE /api/admin/chat-filter',
    'DELETE /api/admin/chat-filter/monitor-log',
    'PUT /api/admin/chat-filter'
  ]);
});

test('clear-filter rules disables the filter and clears its lists while preserving monitor history', async () => {
  const h = setup();
  h.db.chatFilter = {
    enabled: true,
    words: ['blocked'],
    blockedWords: ['blocked'],
    allowedWords: ['allowed'],
    monitoredWords: ['watch'],
    monitorLog: [{ id: 'keep-me' }]
  };
  const result = await h.call('DELETE', '/api/admin/chat-filter');
  assert.equal(result.statusCode, 200);
  assert.equal(h.db.chatFilter.enabled, false);
  assert.deepEqual(h.db.chatFilter.words, []);
  assert.deepEqual(h.db.chatFilter.blockedWords, []);
  assert.deepEqual(h.db.chatFilter.allowedWords, []);
  assert.deepEqual(h.db.chatFilter.monitoredWords, []);
  assert.deepEqual(h.db.chatFilter.monitorLog, [{ id: 'keep-me' }]);
  assert.equal(h.state.saves, 1);
});

test('clear-filter rules rechecks permission inside the lock and restores on failed save', async () => {
  const h = setup();
  const previous = h.db.chatFilter;
  h.state.revokeOnTransaction = true;
  const denied = await h.call('DELETE', '/api/admin/chat-filter');
  assert.equal(denied.statusCode, 403);
  assert.equal(h.db.chatFilter, previous);
  assert.equal(h.state.saves, 0);

  h.state.revokeOnTransaction = false;
  h.state.allowed = true;
  h.state.failSave = true;
  const failed = await h.call('DELETE', '/api/admin/chat-filter');
  assert.equal(failed.statusCode, 500);
  assert.equal(h.db.chatFilter, previous);
});

test('chat-filter settings normalize bounded lists and preserve the monitoring log', async () => {
  const h = setup();
  const result = await h.call('PUT', '/api/admin/chat-filter', {
    body: {
      enabled: true,
      words: [' legacy ', 'bad  word', 'bad  word'],
      allowedWords: [' safe phrase '],
      monitoredWords: [' watch me ']
    }
  });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.chatFilter.blockedWords, ['legacy', 'bad word']);
  assert.deepEqual(result.body.chatFilter.words, ['legacy', 'bad word']);
  assert.deepEqual(result.body.chatFilter.allowedWords, ['safe phrase']);
  assert.deepEqual(result.body.chatFilter.monitoredWords, ['watch me']);
  assert.deepEqual(result.body.chatFilter.monitorLog, [{ id: 'old' }]);
  assert.equal(h.state.saves, 1);
});

test('chat-filter writes reject permission revoked while waiting for persistence lock', async () => {
  const h = setup();
  const previous = h.db.chatFilter;
  h.state.revokeOnTransaction = true;
  const result = await h.call('PUT', '/api/admin/chat-filter', {
    body: { enabled: true, blockedWords: ['new word'] }
  });
  assert.equal(result.statusCode, 403);
  assert.equal(h.db.chatFilter, previous);
  assert.equal(h.state.saves, 0);
});

test('monitor-log clear rechecks permission inside the lock and preserves data on revocation', async () => {
  const h = setup();
  const previous = h.db.chatFilter;
  h.state.revokeOnTransaction = true;
  const result = await h.call('DELETE', '/api/admin/chat-filter/monitor-log');
  assert.equal(result.statusCode, 403);
  assert.equal(h.db.chatFilter, previous);
  assert.equal(h.state.saves, 0);
});

test('failed filter settings save restores the previous configuration', async () => {
  const h = setup();
  const previous = h.db.chatFilter;
  h.state.failSave = true;
  const result = await h.call('PUT', '/api/admin/chat-filter', {
    body: { enabled: true, blockedWords: ['new word'] }
  });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.chatFilter, previous);
  assert.equal(h.state.logs.length, 1);
});
