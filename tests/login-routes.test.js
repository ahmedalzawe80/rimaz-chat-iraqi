'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerLoginRoutes } = require('../lib/auth/login-routes');
const { createLoginAttemptLimiter } = require('../lib/login-attempt-limiter');

function createHarness(overrides = {}) {
  const routes = new Map();
  const state = { events: [], sessionCalls: [], permissions: new Set() };
  const app = { post(path, ...handlers) { routes.set(path, handlers); } };
  const user = { hash: 'stored-hash', role: 'member' };
  const dependencies = {
    cleanName: value => String(value || '').trim(),
    globalBanResponse: () => false,
    requestClientIp: () => '203.0.113.7',
    findUserKey: name => name === 'member' ? 'member' : null,
    db: { users: { member: user } },
    bcrypt: { compare: async (password, hash) => password === 'correct' && hash === 'stored-hash' },
    makeSession: async (...args) => { state.sessionCalls.push(args); return 'session-id'; },
    sessionUser: sid => ({ sid }),
    recordLoginEvent: async (...args) => { state.events.push(args); },
    isOwner: () => false,
    hasPermission: (_account, permission) => state.permissions.has(permission),
    loginAttemptLimiter: createLoginAttemptLimiter({ maxAttempts: 2, windowMs: 60000 }),
    ...overrides
  };
  registerLoginRoutes(app, dependencies);
  async function invoke(path, body = {}) {
    const req = { body, headers: {}, socket: { remoteAddress: '203.0.113.7' } };
    const result = { statusCode: 200, headers: {}, body: null };
    const res = {
      setHeader(name, value) { result.headers[name] = value; return this; },
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = value; return this; }
    };
    const handlers = routes.get(path);
    assert.ok(handlers, 'route should be registered');
    await new Promise((resolve, reject) => {
      const finish = () => resolve();
      const next = error => {
        if (error) return reject(error);
        Promise.resolve(handlers[1](req, res)).then(finish, reject);
      };
      try {
        const guardResult = handlers[0](req, res, next);
        if (guardResult && typeof guardResult.then === 'function') {
          guardResult.then(() => { if (result.body !== null) finish(); }, reject);
        } else if (result.body !== null) {
          finish();
        }
      } catch (error) {
        reject(error);
      }
    });
    return result;
  }
  return { invoke, state, dependencies };
}

test('normal login creates a session and records the successful login', async () => {
  const h = createHarness();
  const result = await h.invoke('/api/login', { name: 'member', password: 'correct' });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.sid, 'session-id');
  assert.equal(h.state.events.length, 1);
});

test('failed normal logins are counted and the next request is rate limited', async () => {
  const h = createHarness();
  assert.equal((await h.invoke('/api/login', { name: 'member', password: 'wrong' })).statusCode, 401);
  assert.equal((await h.invoke('/api/login', { name: 'member', password: 'wrong' })).statusCode, 401);
  const blocked = await h.invoke('/api/login', { name: 'member', password: 'correct' });
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers['Retry-After'], '60');
});

test('successful login resets the failed-attempt counter', async () => {
  const h = createHarness();
  await h.invoke('/api/login', { name: 'member', password: 'wrong' });
  const success = await h.invoke('/api/login', { name: 'member', password: 'correct' });
  assert.equal(success.statusCode, 200);
  assert.equal(h.dependencies.loginAttemptLimiter.getRemainingMs('203.0.113.7'), 0);
});

test('privileged login rejects unsupported modes before authenticating', async () => {
  const h = createHarness();
  const result = await h.invoke('/api/login-privileged', { name: 'member', password: 'correct', mode: 'admin' });
  assert.equal(result.statusCode, 400);
});

test('privileged login enforces the requested permission', async () => {
  const h = createHarness();
  const result = await h.invoke('/api/login-privileged', { name: 'member', password: 'correct', mode: 'ghost' });
  assert.equal(result.statusCode, 403);
});

test('privileged login creates a ghost session when permission is granted', async () => {
  const h = createHarness();
  h.state.permissions.add('ghost_login');
  const result = await h.invoke('/api/login-privileged', { name: 'member', password: 'correct', mode: 'ghost' });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(h.state.sessionCalls[0], ['member', 'member', { hidden: true, ghost: true }]);
});
