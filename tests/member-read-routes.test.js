'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMemberReadRoutes } = require('../lib/profile/member-read-routes');

function response() {
  return { body: null, json(value) { this.body = value; return this; } };
}

function harness(overrides = {}) {
  const routes = new Map();
  const calls = [];
  const app = { get(path, ...handlers) { routes.set(path, handlers); } };
  const auth = (_req, _res, next) => next();
  const db = {
    profiles: {},
    users: { 'Registered': { likes: 12, points: 4 }, 'Hidden': { likes: 1, points: 0 } },
    guests: { 'Guest': { likes: 3, points: 2 }, 'OfflineGuest': { likes: 99, points: 0 } },
    ignored: { viewer: ['guest'] }
  };
  const defaults = {
    requireAuth: auth, db,
    withChatPersistenceTransaction: async task => task(),
    saveAsync: async () => {},
    profile: name => db.profiles[name] || (db.profiles[name] = {}),
    userLikes: user => user.likes || 0,
    visibleRooms: user => { calls.push(['visibleRooms', user]); return [{ id: 'public' }]; },
    level: likes => Math.floor(likes / 10),
    isAdmin: user => user.role === 'admin',
    isOwner: user => user.role === 'owner',
    isStaff: user => user.role === 'staff',
    roleOf: user => user.role || 'member',
    vipActive: name => name === 'Registered',
    canNotice: () => true,
    canMedia: () => false,
    getOnlineUsers: () => [
      { name: 'Registered', type: 'member', likes: 12, level: 1, profile: {}, room: 'public', countryCode: 'IQ' },
      { name: 'Guest', type: 'guest', likes: 3, level: 0, profile: {}, room: 'room-1', countryCode: 'IQ' }
    ],
    buildPresenceContext: () => ({ id: 'presence' }),
    hasInvisibleActiveSession: name => name === 'Hidden',
    keyName: name => String(name).trim().toLowerCase(),
    getMemberNumber: (name, type) => type + ':' + name,
    isOwnerName: name => name === 'Owner',
    logger: { error() {} }
  };
  registerMemberReadRoutes(app, { ...defaults, ...overrides });
  return { routes, calls, auth, db };
}

test('registers authenticated state and member-list endpoints', () => {
  const h = harness();
  assert.deepEqual([...h.routes.keys()], ['/api/state', '/api/members']);
  assert.equal(h.routes.get('/api/state')[0], h.auth);
  assert.equal(h.routes.get('/api/members')[0], h.auth);
});

test('state returns the established user, room, and online projections', async () => {
  const h = harness();
  const user = { name: 'Viewer', type: 'member', role: 'staff', likes: 7 };
  const res = response();
  await h.routes.get('/api/state')[1]({ user, query: {} }, res);
  assert.equal(res.body.user.level, 0);
  assert.equal(res.body.user.staff, true);
  assert.equal(res.body.user.notice, true);
  assert.deepEqual(res.body.rooms, [{ id: 'public' }]);
  assert.deepEqual(res.body.online.map(member => member.name), ['Registered', 'Guest']);
  assert.equal(res.body.online[0].role, 'member');
});

test('guest entry status is persisted transactionally and restored when saving fails', async () => {
  const h = harness();
  h.db.profiles.Guest = { status: 'old' };
  h.saveCalls = 0;
  const result = await h.routes.get('/api/state')[1]({
    user: { name: 'Guest', type: 'guest' }, query: { entry: '1' }
  }, response());
  assert.equal(h.db.profiles.Guest.status, '(غير مسجل)');
  assert.equal(result, undefined);
  const failing = harness({
    saveAsync: async () => { throw new Error('disk full'); },
    logger: { error() {} }
  });
  failing.db.profiles.Guest = { status: 'before' };
  await failing.routes.get('/api/state')[1]({
    user: { name: 'Guest', type: 'guest' }, query: { entry: '1' }
  }, response());
  assert.equal(failing.db.profiles.Guest.status, 'before');
});

test('member list filters invisible sessions, includes only online guests, and sorts by rank then likes', () => {
  const h = harness({
    getOnlineUsers: () => [
      { name: 'Registered', room: 'public', countryCode: 'IQ' },
      { name: 'Guest', room: 'room-1', countryCode: 'IQ' }
    ]
  });
  h.db.users.Owner = { likes: 0, points: 0 };
  const res = response();
  h.routes.get('/api/members')[1]({ user: { name: 'Viewer' } }, res);
  assert.deepEqual(res.body.map(member => member.name), ['Owner', 'Registered', 'Guest']);
  assert.equal(res.body[1].online, true);
  assert.equal(res.body[2].ignoredByMe, true);
  assert.equal(res.body.some(member => member.name === 'Hidden'), false);
  assert.equal(res.body.some(member => member.name === 'OfflineGuest'), false);
});

test('constructor rejects incomplete dependencies before route registration', () => {
  assert.throws(() => registerMemberReadRoutes(), /app.get/);
  assert.throws(() => registerMemberReadRoutes({ get() {} }, {}), /member read route dependencies/);
});
