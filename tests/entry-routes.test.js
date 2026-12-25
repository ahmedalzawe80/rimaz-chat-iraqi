'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerEntryRoutes } = require('../lib/auth/entry-routes');
const { createLoginAttemptLimiter } = require('../lib/login-attempt-limiter');

function createHarness(overrides = {}) {
  const routes = new Map();
  const state = { events: [], failedLoginEvents: [], sessionCalls: [], revokedSessions: [], permissions: new Set(), logs: [], nextMemberNumber: 1 };
  const user = { hash: 'stored-hash', role: 'member' };
  const db = { users: { member: user }, guests: {}, profiles: {}, siteSettings: {}, memberNumbers: {} };
  const app = { post(path, ...handlers) { routes.set(path, handlers); } };
  const dependencies = {
    cleanName: value => String(value || '').trim(),
    keyName: value => String(value || '').trim().toLowerCase(),
    globalBanResponse: () => false,
    requestClientIp: () => '203.0.113.7',
    findUserKey: name => Object.prototype.hasOwnProperty.call(db.users, name) ? name : null,
    nameTaken: name => Object.prototype.hasOwnProperty.call(db.users, name) || Object.prototype.hasOwnProperty.call(db.guests, name),
    db,
    env: {},
    bcrypt: {
      hash: async password => 'hash:' + password,
      compare: async (password, hash) => password === 'correct' && hash === 'stored-hash'
    },
    allocateMemberNumber: (name, type, record) => {
      db.memberNumbers[name] = state.nextMemberNumber++;
      record.memberNumber = db.memberNumbers[name];
    },
    profile: name => db.profiles[name] || (db.profiles[name] = {}),
    makeSession: async (...args) => { state.sessionCalls.push(args); if (state.failSession) throw new Error('session unavailable'); return 'session-id'; },
    revokeSession: async (...args) => { state.revokedSessions.push(args); },
    sessionUser: sid => ({ sid }),
    recordLoginEvent: async (...args) => { if (state.failLoginEvent) throw new Error('login event unavailable'); state.events.push(args); },
    recordLoginFailure: async (...args) => { if (state.failLoginFailure) throw new Error('failed login event unavailable'); state.failedLoginEvents.push(args); },
    isOwner: () => false,
    hasPermission: (_account, permission) => state.permissions.has(permission),
    loginAttemptLimiter: createLoginAttemptLimiter({ maxAttempts: 2, windowMs: 60000 }),
    logger: { error: (...args) => state.logs.push(args) },
    ...overrides
  };
  registerEntryRoutes(app, dependencies);

  async function invoke(path, body = {}, headers = {}) {
    const req = { body, headers, socket: { remoteAddress: '203.0.113.7' } };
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
        const output = handlers[0](req, res, next);
        if (output && typeof output.then === 'function') output.then(finish, reject);
        else if (handlers.length === 1 || result.body !== null) finish();
      } catch (error) {
        reject(error);
      }
    });
    return result;
  }
  return { invoke, state, dependencies };
}

test('registration creates a member, persists login history, and returns a session', async () => {
  const h = createHarness();
  const result = await h.invoke('/api/register', { name: 'new-member', password: 'abc' });
  assert.equal(result.statusCode, 200);
  assert.equal(h.dependencies.db.users['new-member'].hash, 'hash:abc');
  assert.equal(result.body.sid, 'session-id');
  assert.equal(h.state.events[0][3], 'register');
});

test('registration enforces the configured password and duplicate-name rules', async () => {
  const h = createHarness();
  assert.equal((await h.invoke('/api/register', { name: 'new-member', password: 'ab' })).statusCode, 400);
  assert.equal((await h.invoke('/api/register', { name: 'member', password: 'abc' })).statusCode, 409);
});

test('the reserved admin display name cannot be claimed by a new registration', async () => {
  const h = createHarness({
    nameTaken: name => String(name || '').trim().toLowerCase() === 'admin'
  });
  const result = await h.invoke('/api/register', { name: 'admin', password: 'abc' });
  assert.equal(result.statusCode, 409);
  assert.equal(Object.hasOwn(h.dependencies.db.users, 'admin'), false);
});

test('registration never grants privileged likes based on a username', async () => {
  const h = createHarness({ nameTaken: () => false });
  const result = await h.invoke('/api/register', { name: 'admin', password: 'abc' });
  assert.equal(result.statusCode, 200);
  assert.equal(h.dependencies.db.users.admin.likes, 0);
  assert.equal(h.dependencies.hasPermission({ name: 'admin', role: 'member' }, 'panel_access'), false);
});

test('registration can bootstrap the owner only with the configured token and strong password', async () => {
  const h = createHarness({ env: { OWNER_NAME: 'owner', OWNER_BOOTSTRAP_PASSWORD: 'a-secure-bootstrap-token-123456' } });
  const rejected = await h.invoke('/api/register', { name: 'owner', password: 'long-enough-password', bootstrapToken: 'wrong-token-1234567890123456' });
  assert.equal(rejected.statusCode, 403);
  const accepted = await h.invoke('/api/register', { name: 'owner', password: 'long-enough-password', bootstrapToken: 'a-secure-bootstrap-token-123456' });
  assert.equal(accepted.statusCode, 200);
  assert.equal(h.dependencies.db.ownerSetupCompleted, true);
});

test('concurrent registrations for the same normalized account are serialized', async () => {
  let releaseHash;
  const hashGate = new Promise(resolve => { releaseHash = resolve; });
  const h = createHarness({
    bcrypt: {
      hash: async password => { await hashGate; return 'hash:' + password; },
      compare: async () => false
    }
  });
  const first = h.invoke('/api/register', { name: 'New-Member', password: 'abc' });
  const second = await h.invoke('/api/register', { name: 'new-member', password: 'def' });
  assert.equal(second.statusCode, 409);
  releaseHash();
  const firstResult = await first;
  assert.equal(firstResult.statusCode, 200);
  assert.equal(Object.keys(h.dependencies.db.users).filter(name => name.toLowerCase() === 'new-member').length, 1);
  assert.equal(h.state.sessionCalls.length, 1);
});

test('owner bootstrap throttles repeated invalid tokens without blocking ordinary registration', async () => {
  const h = createHarness({ env: { OWNER_NAME: 'owner', OWNER_BOOTSTRAP_PASSWORD: 'a-secure-bootstrap-token-123456' } });
  const invalid = { name: 'owner', password: 'long-enough-password', bootstrapToken: 'wrong-token-1234567890123456' };

  assert.equal((await h.invoke('/api/register', invalid)).statusCode, 403);
  assert.equal((await h.invoke('/api/register', invalid)).statusCode, 403);
  const blocked = await h.invoke('/api/register', invalid);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers['Retry-After'], '60');
  assert.equal(Object.hasOwn(h.dependencies.db.users, 'owner'), false);

  const ordinary = await h.invoke('/api/register', { name: 'ordinary-member', password: 'abc' });
  assert.equal(ordinary.statusCode, 200);
});

test('owner bootstrap reservations are shared across configured owner aliases', async () => {
  let releaseHash;
  const hashGate = new Promise(resolve => { releaseHash = resolve; });
  const h = createHarness({
    env: { OWNER_NAME: 'site-owner', OWNER_BOOTSTRAP_PASSWORD: 'a-secure-bootstrap-token-123456' },
    bcrypt: {
      hash: async password => { await hashGate; return 'hash:' + password; },
      compare: async () => false
    }
  });
  const token = 'a-secure-bootstrap-token-123456';
  const first = h.invoke('/api/register', { name: 'owner', password: 'long-enough-password', bootstrapToken: token });
  const second = await h.invoke('/api/register', { name: 'site-owner', password: 'long-enough-password', bootstrapToken: token });
  assert.equal(second.statusCode, 409);
  releaseHash();
  assert.equal((await first).statusCode, 200);
  assert.equal(Object.keys(h.dependencies.db.users).filter(name => name === 'owner' || name === 'site-owner').length, 1);
});

test('registration rolls back account, profile, and member-number changes if session creation fails', async () => {
  const h = createHarness();
  h.state.failSession = true;
  const result = await h.invoke('/api/register', { name: 'new-member', password: 'abc' });
  assert.equal(result.statusCode, 500);
  assert.equal(Object.hasOwn(h.dependencies.db.users, 'new-member'), false);
  assert.equal(Object.hasOwn(h.dependencies.db.profiles, 'new-member'), false);
  assert.equal(Object.hasOwn(h.dependencies.db.memberNumbers, 'new-member'), false);
});

test('registration revokes a created session and rolls back account state when login-event persistence fails', async () => {
  const h = createHarness();
  h.state.failLoginEvent = true;
  const result = await h.invoke('/api/register', { name: 'event-failure', password: 'abc' });
  assert.equal(result.statusCode, 500);
  assert.deepEqual(h.state.revokedSessions, [['session-id', 'event-failure']]);
  assert.equal(Object.hasOwn(h.dependencies.db.users, 'event-failure'), false);
  assert.equal(Object.hasOwn(h.dependencies.db.profiles, 'event-failure'), false);
  assert.equal(Object.hasOwn(h.dependencies.db.memberNumbers, 'event-failure'), false);
});

test('guest entry creates a guest profile and session', async () => {
  const h = createHarness();
  const result = await h.invoke('/api/guest', { name: 'visitor' });
  assert.equal(result.statusCode, 200);
  assert.equal(h.dependencies.db.guests.visitor.memberNumber, 1);
  assert.equal(h.dependencies.db.profiles.visitor.status, '(غير مسجل)');
  assert.equal(h.state.events[0][2], 'guest');
});

test('guest entry revokes its session and restores guest/profile state when login-event persistence fails', async () => {
  const h = createHarness();
  h.state.failLoginEvent = true;
  const result = await h.invoke('/api/guest', { name: 'visitor-event-failure' });
  assert.equal(result.statusCode, 500);
  assert.deepEqual(h.state.revokedSessions, [['session-id', 'visitor-event-failure']]);
  assert.equal(Object.hasOwn(h.dependencies.db.guests, 'visitor-event-failure'), false);
  assert.equal(Object.hasOwn(h.dependencies.db.profiles, 'visitor-event-failure'), false);
});

test('guest entry rejects duplicate names and can be disabled by site settings', async () => {
  const h = createHarness();
  assert.equal((await h.invoke('/api/guest', { name: 'member' })).statusCode, 409);
  h.dependencies.db.siteSettings.allowGuests = false;
  assert.equal((await h.invoke('/api/guest', { name: 'visitor' })).statusCode, 403);
});

test('normal login creates a session and records the successful login', async () => {
  const h = createHarness();
  const result = await h.invoke('/api/login', { name: 'member', password: 'correct' });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.sid, 'session-id');
  assert.equal(h.state.events.length, 1);
});

test('normal login revokes its session and returns a controlled error when login-event persistence fails', async () => {
  const resetKeys = [];
  const h = createHarness({ loginAttemptLimiter: { getRemainingMs: () => 0, recordFailure: () => 0, reset: key => resetKeys.push(key) } });
  h.state.failLoginEvent = true;
  const result = await h.invoke('/api/login', { name: 'member', password: 'correct' });
  assert.equal(result.statusCode, 500);
  assert.deepEqual(h.state.revokedSessions, [['session-id', 'member']]);
  assert.deepEqual(resetKeys, ['203.0.113.7']);
});

test('failed normal logins are counted and the next request is rate limited', async () => {
  const h = createHarness();
  assert.equal((await h.invoke('/api/login', { name: 'member', password: 'wrong' })).statusCode, 401);
  assert.equal((await h.invoke('/api/login', { name: 'member', password: 'wrong' })).statusCode, 401);
  assert.equal(h.state.failedLoginEvents.length, 2);
  assert.deepEqual(h.state.failedLoginEvents[0].slice(1), ['member', 'member', 'normal']);
  const blocked = await h.invoke('/api/login', { name: 'member', password: 'correct' });
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers['Retry-After'], '60');
});

test('failed login audit persistence failure does not reveal credentials or change the authentication response', async () => {
  const h = createHarness({ loginAttemptLimiter: { getRemainingMs: () => 0, recordFailure: () => 0, reset: () => 0 } });
  h.state.failLoginFailure = true;
  const result = await h.invoke('/api/login', { name: 'member', password: 'never-store-this-secret' });
  assert.equal(result.statusCode, 401);
  assert.match(result.body.error, /غير صحيح/);
  assert.equal(h.state.failedLoginEvents.length, 0);
  assert.ok(h.state.logs.some(args => String(args[0]).includes('Failed login audit persistence failed')));
});

test('normal login binds its new session to the credential version verified before hashing completes', async () => {
  const h = createHarness();
  h.dependencies.db.users.member.passwordChangedAt = 12345;
  const result = await h.invoke('/api/login', { name: 'member', password: 'correct' });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(h.state.sessionCalls[0], ['member', 'member', { credentialVersion: 12345 }]);
});

test('login rechecks the account inside the persistence transaction before creating a session', async () => {
  let transactionCalls = 0;
  const h = createHarness({
    bcrypt: {
      hash: async password => 'hash:' + password,
      compare: async () => {
        delete h.dependencies.db.users.member;
        return true;
      }
    },
    withChatPersistenceTransaction: async work => {
      transactionCalls++;
      return work();
    }
  });
  const result = await h.invoke('/api/login', { name: 'member', password: 'correct' });
  assert.equal(transactionCalls, 1);
  assert.equal(result.statusCode, 500);
  assert.equal(h.state.sessionCalls.length, 0);
  assert.match(result.body.error, /تعذر تسجيل الدخول/);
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

test('privileged login revokes its session when login-event persistence fails', async () => {
  const resetKeys = [];
  const h = createHarness({ loginAttemptLimiter: { getRemainingMs: () => 0, recordFailure: () => 0, reset: key => resetKeys.push(key) } });
  h.state.permissions.add('ghost_login');
  h.state.failLoginEvent = true;
  const result = await h.invoke('/api/login-privileged', { name: 'member', password: 'correct', mode: 'ghost' });
  assert.equal(result.statusCode, 500);
  assert.deepEqual(h.state.revokedSessions, [['session-id', 'member']]);
  assert.deepEqual(resetKeys, ['203.0.113.7']);
});

test('privileged login creates a ghost session when permission is granted', async () => {
  const h = createHarness();
  h.state.permissions.add('ghost_login');
  const result = await h.invoke('/api/login-privileged', { name: 'member', password: 'correct', mode: 'ghost' });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(h.state.sessionCalls[0], ['member', 'member', { hidden: true, ghost: true, credentialVersion: 0 }]);
});

test('administratively locked accounts cannot use normal or privileged login', async () => {
  const h = createHarness();
  h.dependencies.db.users.member.adminLocked = true;
  const normal = await h.invoke('/api/login', { name: 'member', password: 'correct' });
  assert.equal(normal.statusCode, 403);
  assert.match(normal.body.error, /موقوف/);
  const privileged = await h.invoke('/api/login-privileged', { name: 'member', password: 'correct', mode: 'ghost' });
  assert.equal(privileged.statusCode, 403);
  assert.match(privileged.body.error, /موقوف/);
  assert.equal(h.state.sessionCalls.length, 0);
  assert.equal(h.state.events.length, 0);
});


test('browser and OS allowlists are enforced server-side for guest entry', async () => {
  const h = createHarness();
  h.dependencies.db.siteSettings.clientAccess = {
    browsers: { allowAll: false, allowed: { chrome: true } },
    operatingSystems: { allowAll: true, allowed: {} }
  };
  const safari = await h.invoke('/api/guest', { name: 'visitor-safari' }, {
    'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 13_0) Version/17.0 Safari/605.1.15'
  });
  assert.equal(safari.statusCode, 403);
  assert.equal(Object.hasOwn(h.dependencies.db.guests, 'visitor-safari'), false);
  const chrome = await h.invoke('/api/guest', { name: 'visitor-chrome' }, {
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36'
  });
  assert.equal(chrome.statusCode, 200);
});

test('browser and OS allowlists are enforced after credentials are verified but before member session creation', async () => {
  const h = createHarness();
  h.dependencies.db.siteSettings.clientAccess = {
    browsers: { allowAll: false, allowed: { chrome: true } },
    operatingSystems: { allowAll: false, allowed: { windows: true } }
  };
  const result = await h.invoke('/api/login', { name: 'member', password: 'correct' }, {
    'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile/15E148 Safari/604.1'
  });
  assert.equal(result.statusCode, 403);
  assert.equal(h.state.sessionCalls.length, 0);
});

test('owner bootstrap remains available under client restrictions', async () => {
  const bootstrap = createHarness({
    env: { OWNER_NAME: 'owner', OWNER_BOOTSTRAP_PASSWORD: 'a-secure-bootstrap-token-123456' }
  });
  bootstrap.dependencies.db.siteSettings.clientAccess = {
    browsers: { allowAll: false, allowed: {} },
    operatingSystems: { allowAll: false, allowed: {} }
  };
  const created = await bootstrap.invoke('/api/register', {
    name: 'owner', password: 'long-enough-password', bootstrapToken: 'a-secure-bootstrap-token-123456'
  }, { 'user-agent': 'unknown-agent' });
  assert.equal(created.statusCode, 200);
});

test('authenticated owner login remains available under client restrictions', async () => {
  const h = createHarness({ isOwner: account => account?.name === 'member' });
  h.dependencies.db.siteSettings.clientAccess = {
    browsers: { allowAll: false, allowed: {} },
    operatingSystems: { allowAll: false, allowed: {} }
  };
  const result = await h.invoke('/api/login', { name: 'member', password: 'correct' }, { 'user-agent': 'unknown-agent' });
  assert.equal(result.statusCode, 200);
  assert.equal(h.state.sessionCalls.length, 1);
});
