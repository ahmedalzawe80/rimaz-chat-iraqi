'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { registerWelcomeMessageRoutes } = require('../lib/admin/welcome-message-routes');

function harness(overrides = {}) {
  const routes = new Map();
  const state = { allowed: true, saves: 0, events: [], logs: [], transactions: 0 };
  const db = { welcomeMessages: [{ id: 'old', title: 'Old', text: 'Old text', enabled: true }] };
  const app = {
    get(path, ...handlers) { routes.set('GET ' + path, handlers); },
    put(path, ...handlers) { routes.set('PUT ' + path, handlers); }
  };
  registerWelcomeMessageRoutes(app, {
    requireAdmin: (_req, _res, next) => next(),
    hasPermission: (_user, permission) => permission === 'welcome_manage' && state.allowed,
    db,
    crypto: { randomUUID },
    withChatPersistenceTransaction: async callback => { state.transactions++; return callback(); },
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk unavailable'); },
    logger: { error: (...args) => state.logs.push(args) },
    ...overrides
  });

  async function invoke(method, { user = {}, body = {} } = {}) {
    const handlers = routes.get(method + ' /api/admin/welcome-messages');
    assert.ok(handlers, 'route should be registered');
    const req = { user, body };
    const result = { statusCode: 200, body: null };
    const res = {
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = value; return this; }
    };
    await handlers[handlers.length - 1](req, res);
    return result;
  }
  return { invoke, state, db };
}

test('welcome message reads and writes require the exact welcome_manage permission', async () => {
  const h = harness();
  assert.equal((await h.invoke('GET')).statusCode, 200);
  h.state.allowed = false;
  assert.equal((await h.invoke('GET')).statusCode, 403);
  assert.equal((await h.invoke('PUT', { body: { messages: [] } })).statusCode, 403);
  assert.equal(h.state.saves, 0);
});

test('welcome messages are normalized and saved within the persistence transaction', async () => {
  const h = harness();
  const result = await h.invoke('PUT', { body: { messages: [
    { id: ' custom ', title: '  عنوان  ', text: '  رسالة ترحيب  ', enabled: false },
    { title: '', text: 'رسالة ثانية' },
    { title: '', text: '' }
  ] } });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.messages, [
    { id: ' custom ', title: 'عنوان', text: 'رسالة ترحيب', enabled: false },
    { id: h.db.welcomeMessages[1].id, title: 'الترحيب', text: 'رسالة ثانية', enabled: true }
  ]);
  assert.equal(h.state.saves, 1);
  assert.equal(h.state.transactions, 1);
});

test('missing or non-array welcome messages are rejected without clearing saved messages', async () => {
  const h = harness();
  const previous = h.db.welcomeMessages;
  assert.equal((await h.invoke('PUT', { body: {} })).statusCode, 400);
  assert.equal((await h.invoke('PUT', { body: { messages: 'invalid' } })).statusCode, 400);
  assert.equal(h.db.welcomeMessages, previous);
  assert.equal(h.state.saves, 0);
});

test('welcome message limits and missing text are rejected before persistence', async () => {
  const h = harness();
  assert.equal((await h.invoke('PUT', { body: { messages: Array.from({ length: 13 }, () => ({ text: 'x' })) } })).statusCode, 400);
  assert.equal((await h.invoke('PUT', { body: { messages: [{ title: 'عنوان', text: ' ' }] } })).statusCode, 400);
  assert.equal(h.state.saves, 0);
});

test('failed welcome message persistence restores the previous value', async () => {
  const h = harness();
  const previous = h.db.welcomeMessages;
  h.state.failSave = true;
  const result = await h.invoke('PUT', { body: { messages: [{ text: 'new' }] } });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.welcomeMessages, previous);
  assert.equal(h.state.logs.length, 1);
});

test('daily messages and their interval are saved atomically with welcome messages', async () => {
  const h = harness();
  const result = await h.invoke('PUT', { body: {
    messages: [{ text: 'ترحيب' }],
    dailyMessages: [{ id: 'daily-one', text: 'رسالة يومية', enabled: true }],
    dailyMessageIntervalMinutes: 30
  } });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(h.db.dailyMessages, [{ id: 'daily-one', title: 'رسالة يومية', text: 'رسالة يومية', enabled: true }]);
  assert.equal(h.db.siteSettings.dailyMessageIntervalMinutes, 30);
  assert.equal(result.body.dailyMessageIntervalMinutes, 30);
  assert.equal(h.state.saves, 1);
});

test('invalid daily-message lists and intervals are rejected without persistence', async () => {
  const h = harness();
  assert.equal((await h.invoke('PUT', { body: { messages: [], dailyMessages: 'invalid' } })).statusCode, 400);
  assert.equal((await h.invoke('PUT', { body: { messages: [], dailyMessages: [{ text: 'x' }], dailyMessageIntervalMinutes: 0 } })).statusCode, 400);
  assert.equal((await h.invoke('PUT', { body: { messages: [], dailyMessages: Array.from({ length: 21 }, () => ({ text: 'x' })) } })).statusCode, 400);
  assert.equal(h.state.saves, 0);
});

test('failed daily-message persistence restores welcome messages, daily messages and site settings', async () => {
  const h = harness();
  const previousWelcome = h.db.welcomeMessages;
  const previousDaily = h.db.dailyMessages;
  const previousSettings = h.db.siteSettings;
  h.state.failSave = true;
  const result = await h.invoke('PUT', { body: { messages: [{ text: 'new welcome' }], dailyMessages: [{ text: 'new daily' }], dailyMessageIntervalMinutes: 5 } });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.welcomeMessages, previousWelcome);
  assert.equal(h.db.dailyMessages, previousDaily);
  assert.equal(h.db.siteSettings, previousSettings);
});

test('daily message titles are normalized and retained as admin metadata', async () => {
  const h = harness();
  const result = await h.invoke('PUT', { body: {
    messages: [],
    dailyMessages: [{ id: 'd1', title: '  عنوان يومي  ', text: ' نص ', enabled: true }]
  } });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(h.db.dailyMessages, [{ id: 'd1', title: 'عنوان يومي', text: 'نص', enabled: true }]);
});


test('daily message interval falls back to the five-minute value shown in the reference settings', async () => {
  const h = harness();
  delete h.db.siteSettings.dailyMessageIntervalMinutes;
  const result = await h.invoke('GET');
  assert.equal(result.body.dailyMessageIntervalMinutes, 5);
  const saved = await h.invoke('PUT', { body: { messages: [], dailyMessages: [{ text: 'daily' }] } });
  assert.equal(saved.statusCode, 200);
  assert.equal(h.db.siteSettings.dailyMessageIntervalMinutes, 5);
});
