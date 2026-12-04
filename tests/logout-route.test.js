'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerLogoutRoute } = require('../lib/auth/logout-route');

function fixture({ failSave = false, type = 'guest' } = {}) {
  const routes = new Map(), calls = { saved: 0, cancel: [], transient: [], cleanup: [], errors: [], disconnected: [] };
  const sid = 'session-1', user = { name: 'Guest One', type };
  const sessions = new Map([[sid, user]]);
  const welcomeSentSessions = new Set([sid]);
  const db = {
    sessions: { [sid]: user },
    messages: [{ type: 'presence', from: 'Guest One' }, { type: 'text', from: 'Guest One' }, { type: 'presence', from: 'Other' }],
    guests: { 'Guest One': { likes: 3 } },
    profiles: { 'Guest One': { status: 'hello' } },
    wallReadAt: { guestone: 123 }
  };
  const socket = { data: { sid }, disconnect(force) { calls.disconnected.push(force); } };
  const otherSocket = { data: { sid: 'other' }, disconnect() { throw new Error('wrong socket disconnected'); } };
  const app = { post(path, ...handlers) { routes.set(path, handlers); } };
  const dependencies = {
    requireAuth: (_req, _res, next) => next(), sessions, db,
    keyName: value => String(value).trim().toLowerCase().replace(/\\s+/g, ''),
    welcomeSentSessions, saveAsync: async () => { calls.saved++; if (failSave) throw new Error('disk unavailable'); },
    cancelSessionDisconnectCleanup: value => calls.cancel.push(value),
    clearSessionTransientState: value => calls.transient.push(value),
    io: { sockets: { sockets: new Map([['socket-1', socket], ['socket-2', otherSocket]]) } },
    schedulePrivateConversationCleanup: value => calls.cleanup.push(value),
    logger: { error: (...args) => calls.errors.push(args) }
  };
  registerLogoutRoute(app, dependencies);
  return { routes, calls, sid, user, sessions, welcomeSentSessions, db };
}

function response() {
  return {
    statusCode: 200, body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test('registers logout behind authentication', () => {
  const f = fixture();
  assert.equal(f.routes.has('/api/logout'), true);
  assert.equal(f.routes.get('/api/logout').length, 2);
});

test('successful guest logout durably removes guest state before transient and socket cleanup', async () => {
  const f = fixture(), res = response();
  await f.routes.get('/api/logout')[1]({ get: () => f.sid, user: f.user }, res);
  assert.deepEqual(res.body, { ok: true });
  assert.equal(f.sessions.has(f.sid), false);
  assert.equal(Object.hasOwn(f.db.sessions, f.sid), false);
  assert.equal(Object.hasOwn(f.db.guests, 'Guest One'), false);
  assert.equal(Object.hasOwn(f.db.profiles, 'Guest One'), false);
  assert.equal(Object.hasOwn(f.db.wallReadAt, 'guestone'), false);
  assert.deepEqual(f.db.messages.map(item => item.from), ['Guest One', 'Other']);
  assert.deepEqual(f.calls.cancel, [f.sid]);
  assert.deepEqual(f.calls.transient, [f.sid]);
  assert.deepEqual(f.calls.disconnected, [true]);
  assert.deepEqual(f.calls.cleanup, ['Guest One']);
  assert.equal(f.welcomeSentSessions.has(f.sid), false);
  assert.equal(f.calls.saved, 1);
});

test('failed logout restores guest and presence state and leaves reconnect cleanup intact', async () => {
  const f = fixture({ failSave: true }), res = response();
  const messages = f.db.messages, guest = f.db.guests['Guest One'], profile = f.db.profiles['Guest One'];
  await f.routes.get('/api/logout')[1]({ get: () => f.sid, user: f.user }, res);
  assert.equal(res.statusCode, 500);
  assert.equal(f.sessions.get(f.sid), f.user);
  assert.equal(f.db.sessions[f.sid], f.user);
  assert.equal(f.db.guests['Guest One'], guest);
  assert.equal(f.db.profiles['Guest One'], profile);
  assert.equal(f.db.wallReadAt.guestone, 123);
  assert.equal(f.db.messages, messages);
  assert.equal(f.welcomeSentSessions.has(f.sid), true);
  assert.deepEqual(f.calls.cancel, []);
  assert.deepEqual(f.calls.transient, []);
  assert.deepEqual(f.calls.disconnected, []);
  assert.deepEqual(f.calls.cleanup, []);
  assert.equal(f.calls.errors.length, 1);
});

test('successful member logout removes only session and presence records', async () => {
  const f = fixture({ type: 'member' }), res = response();
  await f.routes.get('/api/logout')[1]({ get: () => f.sid, user: f.user }, res);
  assert.deepEqual(res.body, { ok: true });
  assert.deepEqual(f.db.messages.map(item => item.from), ['Guest One', 'Other']);
  assert.ok(f.db.guests['Guest One']);
  assert.ok(f.db.profiles['Guest One']);
  assert.equal(f.db.wallReadAt.guestone, 123);
});

test('constructor rejects missing route collaborators', () => {
  assert.throws(() => registerLogoutRoute(), /app.post/);
  assert.throws(() => registerLogoutRoute({ post() {} }, {}), /logout route dependencies/);
});
