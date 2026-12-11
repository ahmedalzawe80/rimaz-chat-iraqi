'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerRoomModerationRoutes } = require('../lib/admin/room-moderation-routes');

function harness() {
  const routes = new Map();
  const state = {
    saves: 0,
    events: 0,
    removed: [],
    ownerAttempts: [],
    logs: [],
    hierarchyDenied: false,
    deniedPermission: '',
    quotaCalls: 0,
    quotaUsed: 0,
    quotaLimited: false,
    quotaExceeded: false
  };
  const db = {
    roomMutes: { public: ['Bob'] },
    roomBans: { public: [{ name: 'Bob', until: 1000 }] }
  };
  const socketUsers = new Map([['sid-bob', { name: 'Bob', room: 'public' }]]);
  const socket = {
    data: { user: { name: 'Bob', room: 'public' } },
    rooms: new Set(['public']),
    events: [],
    leave(room) { this.rooms.delete(room); },
    emit(event, payload) { this.events.push({ event, payload }); }
  };
  const pass = (_req, _res, next) => next();
  const app = { post: (path, ...handlers) => routes.set('POST ' + path, handlers) };

  registerRoomModerationRoutes(app, {
    requireAdmin: pass,
    hasPermission: (_user, permission) => permission !== state.deniedPermission,
    db,
    keyName: value => String(value || '').trim().toLowerCase(),
    denyHigherRankTarget: (_actor, _name, res) => {
      if (!state.hierarchyDenied) return false;
      res.status(403).json({ error: 'higher rank' });
      return true;
    },
    withChatPersistenceTransaction: async callback => callback(),
    saveAsync: async () => {
      state.saves++;
      if (state.failSave) throw new Error('disk unavailable');
      return true;
    },
    isOwnerName: name => name === 'owner',
    isOwner: user => user?.owner === true,
    getUser: () => null,
    getGuest: () => null,
    notifyOwnerProtectedAttempt: (...args) => state.ownerAttempts.push(args),
    socketUsers,
    socketBySession: sid => sid === 'sid-bob' ? socket : null,
    removeSessionFromRoomRuntime: (...args) => state.removed.push(args),
    consumeDailyRankQuota: (_actor, field) => {
      assert.equal(field, 'kickDaily');
      state.quotaCalls++;
      if (state.quotaExceeded) return { ok: false, limit: 1, used: state.quotaUsed };
      if (!state.quotaLimited) return { ok: true, unlimited: true, rollback() {} };
      state.quotaUsed++;
      return { ok: true, unlimited: false, limit: 10, used: state.quotaUsed, rollback() { state.quotaUsed--; } };
    },
    emitState: () => { state.events++; },
    logger: { error: (...args) => state.logs.push(args) }
  });

  async function invoke(path, options = {}) {
    const handlers = routes.get('POST ' + path);
    assert.ok(handlers, 'route registered: ' + path);
    const req = {
      user: options.user || { name: 'Admin' },
      body: options.body || {}
    };
    const result = { status: 200, body: null };
    const res = {
      status(code) { result.status = code; return this; },
      json(value) { result.body = value; return this; }
    };

    async function run(index) {
      if (index >= handlers.length) return;
      let called = false;
      let nextPromise;
      const next = error => {
        if (error) throw error;
        called = true;
        nextPromise = run(index + 1);
        return nextPromise;
      };
      await handlers[index](req, res, next);
      if (called) await nextPromise;
    }

    await run(0);
    return result;
  }

  return { invoke, db, state, socket, socketUsers };
}

test('mute and ban persist before notifying or removing the affected room session', async () => {
  const h = harness();
  const mute = await h.invoke('/api/admin/mute', { body: { name: 'Bob', room: 'public' } });
  assert.equal(mute.status, 200);
  assert.ok(h.socket.events.some(item => item.event === 'error-msg'));

  const ban = await h.invoke('/api/admin/ban', { body: { name: 'Bob', room: 'public' } });
  assert.equal(ban.status, 200);
  assert.equal(h.socket.rooms.has('public'), false);
  assert.equal(h.socketUsers.get('sid-bob').room, '');
  assert.deepEqual(h.state.removed, [['sid-bob', 'public']]);
  assert.ok(h.socket.events.some(item => item.event === 'kicked' && item.payload.banned === true));
});

test('mute and ban restore original lists when durable persistence fails', async () => {
  const h = harness();
  const mutes = h.db.roomMutes.public.slice();
  const bans = h.db.roomBans.public.slice();
  h.state.failSave = true;

  assert.equal((await h.invoke('/api/admin/mute', { body: { name: 'Carol' } })).status, 500);
  assert.deepEqual(h.db.roomMutes.public, mutes);
  assert.equal((await h.invoke('/api/admin/ban', { body: { name: 'Carol' } })).status, 500);
  assert.deepEqual(h.db.roomBans.public, bans);
  assert.equal(h.state.events, 0);
});

test('unmute and unban preserve prior state when persistence fails', async () => {
  const h = harness();
  const mutes = h.db.roomMutes.public;
  const bans = h.db.roomBans.public;
  h.state.failSave = true;

  assert.equal((await h.invoke('/api/admin/unmute', { body: { name: 'Bob' } })).status, 500);
  assert.equal(h.db.roomMutes.public, mutes);
  assert.equal((await h.invoke('/api/admin/unban', { body: { name: 'Bob' } })).status, 500);
  assert.equal(h.db.roomBans.public, bans);
});

test('kick removes the active session without changing durable moderation lists', async () => {
  const h = harness();
  const result = await h.invoke('/api/admin/kick', { body: { name: 'Bob', room: 'public' } });
  assert.equal(result.status, 200);
  assert.equal(h.socket.rooms.has('public'), false);
  assert.equal(h.socketUsers.get('sid-bob').room, '');
  assert.deepEqual(h.state.removed, [['sid-bob', 'public']]);
  assert.equal(h.state.saves, 0);
});

test('owner protection and hierarchy checks run before moderation mutations', async () => {
  const h = harness();
  const owner = await h.invoke('/api/admin/ban', { body: { name: 'owner' } });
  assert.equal(owner.status, 403);
  assert.equal(h.state.ownerAttempts.length, 1);

  h.state.hierarchyDenied = true;
  const denied = await h.invoke('/api/admin/kick', { body: { name: 'Bob' } });
  assert.equal(denied.status, 403);
  assert.equal(h.state.saves, 0);
  assert.equal(h.socket.rooms.has('public'), true);
});

test('room moderation endpoints enforce their matching granular permission', async () => {
  const h = harness();
  h.state.deniedPermission = 'kick_room';
  assert.equal((await h.invoke('/api/admin/kick', { body: { name: 'Bob' } })).status, 403);
  h.state.deniedPermission = 'mute_room';
  assert.equal((await h.invoke('/api/admin/mute', { body: { name: 'Bob' } })).status, 403);
  assert.equal((await h.invoke('/api/admin/unmute', { body: { name: 'Bob' } })).status, 403);
  h.state.deniedPermission = 'ban_room';
  assert.equal((await h.invoke('/api/admin/ban', { body: { name: 'Bob' } })).status, 403);
  assert.equal((await h.invoke('/api/admin/unban', { body: { name: 'Bob' } })).status, 403);
  assert.equal(h.state.saves, 0);
  assert.equal(h.state.events, 0);
  assert.equal(h.socket.rooms.has('public'), true);
});


test('room kick enforces the rank daily quota before removing the room session', async () => {
  const h = harness();
  h.state.quotaLimited = true;
  const first = await h.invoke('/api/admin/kick', { body: { name: 'Bob', room: 'public' } });
  assert.equal(first.status, 200);
  assert.equal(first.body.quota.used, 1);
  assert.equal(h.state.quotaUsed, 1);
  assert.equal(h.state.saves, 1);
  assert.equal(h.socket.rooms.has('public'), false);

  h.state.quotaExceeded = true;
  h.socketUsers.set('sid-bob', { name: 'Bob', room: 'public' });
  h.socket.rooms.add('public');
  h.socket.data.user.room = 'public';
  const second = await h.invoke('/api/admin/kick', { body: { name: 'Bob', room: 'public' } });
  assert.equal(second.status, 429);
  assert.equal(h.state.quotaUsed, 1);
  assert.equal(h.state.saves, 1);
});

test('room kick rolls back its quota and keeps the member connected when quota persistence fails', async () => {
  const h = harness();
  h.state.quotaLimited = true;
  h.state.failSave = true;
  const result = await h.invoke('/api/admin/kick', { body: { name: 'Bob', room: 'public' } });
  assert.equal(result.status, 500);
  assert.equal(h.state.quotaUsed, 0);
  assert.equal(h.state.saves, 1);
  assert.equal(h.socket.rooms.has('public'), true);
  assert.deepEqual(h.state.removed, []);
});


test('room kick does not consume quota or report success when target has no live session in the room', async () => {
  const h = harness();
  h.socketUsers.clear();
  const result = await h.invoke('/api/admin/kick', { body: { name: 'Bob', room: 'public' } });
  assert.equal(result.status, 404);
  assert.equal(h.state.quotaCalls, 0);
  assert.equal(h.state.quotaUsed, 0);
  assert.equal(h.state.saves, 0);
  assert.equal(h.state.events, 0);
  assert.deepEqual(h.state.removed, []);
});

test('room kick ignores stale session entries without a live socket', async () => {
  const h = harness();
  h.socketBySession = () => null;
  // Route dependencies close over socketBySession, so remove the live socket
  // from the harness by making the registered lookup return null.
  const routes = new Map();
  const socketUsers = new Map([['sid-stale', { name: 'Bob', room: 'public' }]]);
  const state = { quotaCalls: 0, saves: 0 };
  registerRoomModerationRoutes({ post: (path, ...handlers) => routes.set(path, handlers) }, {
    requireAdmin: (_req,_res,next)=>next(),
    hasPermission: ()=>true,
    db: { roomMutes:{}, roomBans:{} },
    keyName: value => String(value||'').toLowerCase(),
    denyHigherRankTarget: ()=>false,
    withChatPersistenceTransaction: async fn=>fn(),
    saveAsync: async ()=>{state.saves++;},
    isOwnerName: ()=>false,
    isOwner: user=>user?.owner===true,
    getUser: ()=>null,getGuest: ()=>null,notifyOwnerProtectedAttempt: ()=>{},
    socketUsers,socketBySession: ()=>null,removeSessionFromRoomRuntime: ()=>{},
    consumeDailyRankQuota: ()=>{state.quotaCalls++;return {ok:true,unlimited:false,rollback(){}};},
    emitState: ()=>{}
  });
  const result={status:200,body:null};
  const res={status(code){result.status=code;return this;},json(body){result.body=body;return this;}};
  await routes.get('/api/admin/kick').at(-1)({user:{name:'Admin'},body:{name:'Bob',room:'public'}},res);
  assert.equal(result.status,404);
  assert.equal(state.quotaCalls,0);
  assert.equal(state.saves,0);
});
