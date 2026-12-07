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
    'DELETE /api/admin/chat-filter/monitor-log',
    'DELETE /api/admin/chat-filter',
    'PUT /api/admin/chat-filter'
  ]);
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


test('chat-filter rejects non-text list items without changing the saved configuration', async () => {
  const h = setup();
  const previous = h.db.chatFilter;
  const result = await h.call('PUT', '/api/admin/chat-filter', {
    body: { enabled: true, blockedWords: ['valid', { value: 'not text' }] }
  });
  assert.equal(result.statusCode, 400);
  assert.equal(h.db.chatFilter, previous);
  assert.equal(h.state.saves, 0);
});

test('chat-filter rejects overlong phrases instead of silently truncating them', async () => {
  const h = setup();
  const previous = h.db.chatFilter;
  const result = await h.call('PUT', '/api/admin/chat-filter', {
    body: { enabled: true, blockedWords: ['x'.repeat(61)] }
  });
  assert.equal(result.statusCode, 400);
  assert.equal(h.db.chatFilter, previous);
  assert.equal(h.state.saves, 0);
});

test('chat-filter rejects malformed list fields instead of treating them as empty lists', async () => {
  const h = setup();
  const previous = h.db.chatFilter;
  const result = await h.call('PUT', '/api/admin/chat-filter', {
    body: { enabled: true, blockedWords: 'not-an-array' }
  });
  assert.equal(result.statusCode, 400);
  assert.equal(h.db.chatFilter, previous);
  assert.equal(h.state.saves, 0);
});


test('deleting chat-filter settings disables filtering and clears all word lists while retaining monitor history', async () => {
  const h = setup();
  const previousLog = [{ id: 'monitor-1' }];
  h.db.chatFilter = { enabled: true, words: ['bad'], blockedWords: ['bad'], allowedWords: ['ok'], monitoredWords: ['watch'], monitorLog: previousLog, custom: 'preserved' };
  const result = await h.call('DELETE', '/api/admin/chat-filter');
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.chatFilter.enabled, false);
  assert.deepEqual(result.body.chatFilter.words, []);
  assert.deepEqual(result.body.chatFilter.blockedWords, []);
  assert.deepEqual(result.body.chatFilter.allowedWords, []);
  assert.deepEqual(result.body.chatFilter.monitoredWords, []);
  assert.deepEqual(result.body.chatFilter.monitorLog, previousLog);
  assert.equal(result.body.chatFilter.custom, 'preserved');
  assert.equal(h.state.saves, 1);
});

test('chat-filter deletion rechecks permission under the persistence lock', async () => {
  const h = setup();
  const previous = h.db.chatFilter;
  h.state.revokeOnTransaction = true;
  const result = await h.call('DELETE', '/api/admin/chat-filter');
  assert.equal(result.statusCode, 403);
  assert.equal(h.db.chatFilter, previous);
  assert.equal(h.state.saves, 0);
});

test('failed chat-filter deletion restores the previous settings and monitor log', async () => {
  const h = setup();
  const previous = h.db.chatFilter;
  h.state.failSave = true;
  const result = await h.call('DELETE', '/api/admin/chat-filter');
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.chatFilter, previous);
  assert.equal(h.state.logs.length, 1);
});
