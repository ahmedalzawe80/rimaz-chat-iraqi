'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerRuntimeInfoRoutes } = require('../lib/http/runtime-info-routes');

function harness(overrides = {}) {
  const routes = new Map();
  const headers = [];
  const app = {
    get(path, ...handlers) { routes.set(path, handlers); }
  };
  registerRuntimeInfoRoutes(app, {
    requireAuth: (_req, _res, next) => next(),
    getOnlineUsers: () => [],
    defaultStatus: () => '(غير متوفر)',
    env: {},
    ...overrides
  });
  return { routes, headers };
}

function response() {
  const result = { headers: {}, body: null };
  return {
    result,
    set(name, value) { result.headers[name] = value; return this; },
    json(value) { result.body = value; return this; }
  };
}

test('registers only the two runtime-information endpoints', () => {
  const h = harness();
  assert.deepEqual([...h.routes.keys()], ['/api/rtc-config', '/api/public-online']);
});

test('RTC configuration keeps public STUN servers and disables incomplete TURN credentials', () => {
  const h = harness({ env: { TURN_URLS: 'turn:one.example, turn:two.example', TURN_USERNAME: 'user' } });
  const res = response();
  h.routes.get('/api/rtc-config')[1]({}, res);
  assert.equal(res.result.headers['Cache-Control'], 'no-store');
  assert.deepEqual(res.result.body, {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ],
    turnConfigured: false
  });
});

test('RTC configuration exposes TURN only when URLs, username, and credential all exist', () => {
  const h = harness({ env: {
    TURN_URLS: 'turn:one.example, turns:two.example',
    TURN_USERNAME: '  member  ',
    TURN_CREDENTIAL: 'secret'
  } });
  const res = response();
  h.routes.get('/api/rtc-config')[1]({}, res);
  assert.equal(res.result.body.turnConfigured, true);
  assert.deepEqual(res.result.body.iceServers.at(-1), {
    urls: ['turn:one.example', 'turns:two.example'],
    username: 'member',
    credential: 'secret'
  });
});

test('legacy single TURN_URL remains supported', () => {
  const h = harness({ env: {
    TURN_URL: 'turn:legacy.example',
    TURN_USERNAME: 'member',
    TURN_CREDENTIAL: 'secret'
  } });
  const res = response();
  h.routes.get('/api/rtc-config')[1]({}, res);
  assert.deepEqual(res.result.body.iceServers.at(-1).urls, ['turn:legacy.example']);
});

test('public online feed preserves the public projection and never exposes private profile fields', () => {
  const h = harness({
    getOnlineUsers: () => [{
      name: 'Member', type: 'member', memberNumber: 17, displayName: 'Display',
      role: 'moderator', vip: 1,
      profile: { avatar: '/uploads/a.webp', status: 'Here', rank: 'gold', bio: 'private bio', phone: 'private' }
    }, {
      name: 'Guest', type: 'guest', memberNumber: 0, displayName: '',
      role: '', vip: false, profile: {}
    }],
    defaultStatus: name => 'default:' + name
  });
  const res = response();
  h.routes.get('/api/public-online')[0]({}, res);
  assert.equal(res.result.headers['Cache-Control'], 'no-store');
  assert.deepEqual(res.result.body, { users: [
    { name: 'Member', type: 'member', memberNumber: 17, displayName: 'Display', avatar: '/uploads/a.webp', status: 'Here', rank: 'gold', role: 'moderator', vip: true },
    { name: 'Guest', type: 'guest', memberNumber: 0, displayName: '', avatar: '', status: 'default:Guest', rank: '', role: '', vip: false }
  ], virtualAccounts: [] });
});

test('constructor rejects incomplete dependencies before registering routes', () => {
  assert.throws(() => registerRuntimeInfoRoutes(), /app.get/);
  assert.throws(() => registerRuntimeInfoRoutes({ get() {} }, {}), /runtime route dependencies/);
});
