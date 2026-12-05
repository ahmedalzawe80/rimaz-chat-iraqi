'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { publicVirtualAccountPresence } = require('../lib/admin/virtual-account-policy');
const { registerRuntimeInfoRoutes } = require('../lib/http/runtime-info-routes');

const rooms = [{ id: 'public', name: 'العام' }, { id: 'voice', name: 'الصوتية' }];
const account = (overrides = {}) => ({
  id: 'virtual-1', name: 'مساعد الغرفة', roomId: 'public', rankId: 'crown-gold',
  status: 'available', country: 'العراق', image: '/uploads/helper.png',
  rankColor: '#d4a017', enabled: true, speechMode: 'manual',
  password: 'must-not-leak', ip: '127.0.0.1', ...overrides
});

test('public virtual presence contains only enabled non-offline safe display fields', () => {
  const rows = publicVirtualAccountPresence([
    account(),
    account({ id: 'offline', name: 'غير متصل', status: 'offline' }),
    account({ id: 'disabled', name: 'معطل', enabled: false })
  ], rooms);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].virtualAccount, true);
  assert.equal(rows[0].online, true);
  assert.equal(rows[0].roomName, 'العام');
  assert.equal(rows[0].status, 'متاح');
  assert.equal(rows[0].avatar, '/uploads/helper.png');
  assert.equal(Object.hasOwn(rows[0], 'password'), false);
  assert.equal(Object.hasOwn(rows[0], 'ip'), false);
});

test('public online route keeps human users separate from virtual accounts', async () => {
  const routes = new Map();
  const app = { get(path, ...handlers) { routes.set(path, handlers); } };
  registerRuntimeInfoRoutes(app, {
    requireAuth: (_req, _res, next) => next(),
    getOnlineUsers: () => [{ name: 'عضو حقيقي', type: 'member', displayName: 'عضو حقيقي', profile: {} }],
    defaultStatus: () => '(عضو جديد)',
    db: { rooms, virtualAccounts: [account()] }
  });
  const handlers = routes.get('/api/public-online');
  assert.ok(handlers);
  const result = { headers: {}, body: null };
  const res = {
    set(name, value) { result.headers[name] = value; return this; },
    json(value) { result.body = value; return this; }
  };
  handlers.at(-1)({}, res);
  assert.equal(result.body.users.length, 1);
  assert.equal(result.body.users[0].name, 'عضو حقيقي');
  assert.equal(result.body.virtualAccounts.length, 1);
  assert.equal(result.body.virtualAccounts[0].virtualAccount, true);
  assert.equal(result.body.users.some(user => user.virtualAccount), false);
  assert.equal(result.headers['Cache-Control'], 'no-store');
});
