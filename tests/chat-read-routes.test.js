'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerChatReadRoutes } = require('../lib/http/chat-read-routes');

function response() {
  const result = { headers: {}, body: null };
  return {
    result,
    set(name, value) { result.headers[name] = value; return this; },
    json(value) { result.body = value; return this; }
  };
}

function harness(overrides = {}) {
  const routes = new Map();
  const calls = [];
  const auth = (_req, _res, next) => next();
  const app = { get(path, ...handlers) { routes.set(path, handlers); } };
  const dependencies = {
    requireAuth: auth,
    roomHistoryWithAnnouncements: (...args) => { calls.push(['history', ...args]); return [{ id: 'm1' }]; },
    visibleRooms: user => { calls.push(['rooms', user]); return [{ id: 'public' }]; },
    ...overrides
  };
  registerChatReadRoutes(app, dependencies);
  return { routes, calls, auth: dependencies.requireAuth };
}

test('registers only the authenticated history and room-list endpoints', () => {
  const h = harness();
  assert.deepEqual([...h.routes.keys()], ['/api/history', '/api/rooms']);
  assert.equal(h.routes.get('/api/history')[0], h.auth);
  assert.equal(h.routes.get('/api/rooms')[0], h.auth);
});

test('history defaults to the public room and preserves the authenticated account start time', () => {
  const h = harness();
  const user = { name: 'Member', created: '1234' };
  const res = response();
  h.routes.get('/api/history')[1]({ query: {}, user }, res);
  assert.deepEqual(h.calls, [['history', 'public', user, 1234]]);
  assert.equal(res.result.headers['Cache-Control'], 'no-store');
  assert.deepEqual(res.result.body, [{ id: 'm1' }]);
});

test('history forwards the requested room and safely normalizes invalid account timestamps', () => {
  const h = harness();
  const user = { name: 'Member', created: 'invalid' };
  const res = response();
  h.routes.get('/api/history')[1]({ query: { room: 'room-7' }, user }, res);
  assert.deepEqual(h.calls, [['history', 'room-7', user, 0]]);
});

test('room list uses the authenticated user and disables caching', () => {
  const h = harness();
  const user = { name: 'Member', role: 'moderator' };
  const res = response();
  h.routes.get('/api/rooms')[1]({ user }, res);
  assert.deepEqual(h.calls, [['rooms', user]]);
  assert.equal(res.result.headers['Cache-Control'], 'no-store');
  assert.deepEqual(res.result.body, [{ id: 'public' }]);
});

test('constructor rejects missing route dependencies before registering routes', () => {
  assert.throws(() => registerChatReadRoutes(), /app.get/);
  assert.throws(() => registerChatReadRoutes({ get() {} }, {}), /chat read route dependencies/);
});
