'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { publicVirtualAccountPresence, virtualAccountRankLabel } = require('../lib/admin/virtual-account-policy');
const { registerRuntimeInfoRoutes } = require('../lib/http/runtime-info-routes');

const rooms = [{ id: 'public', name: 'العام' }, { id: 'voice', name: 'الصوتية' }];
const account = (overrides = {}) => ({
  id: 'virtual-1', name: 'مساعد الغرفة', roomId: 'public', rankId: 'crown-gold',
  status: 'available', country: 'العراق', image: '/uploads/helper.png',
  rankColor: '#d4a017', enabled: true, speechMode: 'manual',
  password: 'must-not-leak', ip: '127.0.0.1', ...overrides
});


test('custom virtual-account rank labels remain display-only and use the current rank name', () => {
  const definitions = [{ id: 'custom-chatmaster', name: 'chatmaster' }];
  const rows = publicVirtualAccountPresence([account({ rankId: 'custom-chatmaster' })], rooms, [], definitions);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].rankLabel, 'رتبة عرض: chatmaster');
  assert.equal(Object.hasOwn(rows[0], 'rankId'), false);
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
  assert.equal(rows[0].rankLabel, 'رتبة عرض: تاج ذهبي');
  assert.equal(Object.hasOwn(rows[0], 'rankId'), false);
  assert.equal(rows[0].avatar, '/uploads/helper.png');
  assert.equal(Object.hasOwn(rows[0], 'password'), false);
  assert.equal(Object.hasOwn(rows[0], 'ip'), false);
});

test('public virtual presence suppresses names that belong to real members or guests', () => {
  const rows = publicVirtualAccountPresence([
    account(),
    account({ id: 'guest-collision', name: 'زائر حقيقي' }),
    account({ id: 'safe', name: 'حساب مستقل' })
  ], rooms, [' مساعد الغرفة ', 'زائر حقيقي']);
  assert.deepEqual(rows.map(row => row.name), ['حساب مستقل']);
});

test('virtual rank label helper never represents a permission grant', () => {
  assert.equal(virtualAccountRankLabel('admin-full'), 'رتبة عرض: إداري كامل');
  assert.equal(virtualAccountRankLabel('admin-shield'), 'رتبة عرض: إداري');
});

test('administrative-looking virtual ranks are explicitly display-only', () => {
  const rows = publicVirtualAccountPresence([
    account({ rankId: 'admin-full' })
  ], rooms);
  assert.equal(rows[0].rankLabel, 'رتبة عرض: إداري كامل');
});

test('public online route keeps human users separate from virtual accounts', async () => {
  const routes = new Map();
  const app = { get(path, ...handlers) { routes.set(path, handlers); } };
  registerRuntimeInfoRoutes(app, {
    requireAuth: (_req, _res, next) => next(),
    getOnlineUsers: () => [{ name: 'عضو حقيقي', type: 'member', displayName: 'عضو حقيقي', profile: {} }],
    defaultStatus: () => '(عضو جديد)',
    db: { rooms, virtualAccounts: [account()], users: { 'مساعد الغرفة': {} }, guests: {} }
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
  assert.equal(result.body.virtualAccounts.length, 0);
  assert.equal(result.body.users.some(user => user.virtualAccount), false);
  assert.equal(result.headers['Cache-Control'], 'no-store');
});

const { registerMemberReadRoutes } = require('../lib/profile/member-read-routes');

test('authenticated member list appends virtual entries without member identity or human session records', () => {
  const routes = new Map();
  const app = { get(path, ...handlers) { routes.set(path, handlers); } };
  const db = {
    users: { 'عضو حقيقي': { likes: 12, points: 4 }, 'مساعد الغرفة': { likes: 1, points: 0 } },
    guests: {},
    profiles: {},
    ignored: {},
    rooms,
    virtualAccounts: [account(), account({ id: 'offline', name: 'حساب نائم', status: 'offline' })]
  };
  registerMemberReadRoutes(app, {
    requireAuth: (_req, _res, next) => next(),
    db,
    withChatPersistenceTransaction: callback => callback(),
    saveAsync: async () => {},
    profile: name => db.profiles[name] || {},
    userLikes: user => Number(user.likes) || 0,
    visibleRooms: () => rooms,
    level: () => 1,
    isAdmin: () => false,
    isOwner: () => false,
    isStaff: () => false,
    roleOf: () => 'member',
    vipActive: () => false,
    canNotice: () => false,
    canMedia: () => false,
    getOnlineUsers: () => [],
    buildPresenceContext: () => ({}),
    hasInvisibleActiveSession: () => false,
    keyName: value => String(value || '').toLowerCase(),
    getMemberNumber: () => 17,
    isOwnerName: () => false
  });
  const handlers = routes.get('/api/members');
  assert.ok(handlers);
  const result = { body: null };
  handlers.at(-1)({ user: { name: 'عضو حقيقي' } }, { json(value) { result.body = value; } });
  const virtual = result.body.filter(row => row.virtualAccount);
  assert.equal(result.body.filter(row => row.type === 'member').length, 2);
  assert.equal(virtual.length, 0);
  assert.equal(result.body.some(row => row.name === 'مساعد الغرفة' && row.type === 'member'), true);
  assert.equal(result.body.some(row => row.name === 'حساب نائم'), false);
});


test('virtual-account status text is public while its admin IP metadata stays private', () => {
  const rows = publicVirtualAccountPresence([
    account({ statusText: 'متواجد لخدمتكم', ip: '203.0.113.17' })
  ], rooms);
  assert.equal(rows[0].status, 'متواجد لخدمتكم');
  assert.equal(Object.hasOwn(rows[0], 'ip'), false);
});
