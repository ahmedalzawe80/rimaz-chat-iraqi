'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPresenceService } = require('../lib/chat/presence-service');

function fixture() {
  const sessions = new Map([
    ['a1', { name: 'Alice', type: 'member', room: 'main', memberNumber: 11 }],
    ['a2', { name: 'Alice', type: 'member', room: 'main', memberNumber: 11 }],
    ['ghost', { name: 'Ghost', type: 'guest', ghost: true, room: 'main' }],
    ['hidden', { name: 'Hidden', type: 'member', hidden: true, room: 'quiet' }],
    ['bob', { name: 'Bob', type: 'member', room: 'quiet' }]
  ]);
  const sockets = new Map();
  const socketUsers = new Map();
  const roomSockets = new Map([['main', new Set(['a1', 'a2', 'ghost'])], ['quiet', new Set(['hidden', 'bob'])]]);
  const events = [];
  const add = (sid, user, room, joinedAt, headers = {}) => {
    const socket = {
      id: sid, connected: true, data: { sid },
      handshake: { headers },
      emit: (event, payload) => events.push({ sid, event, payload })
    };
    sockets.set(sid, socket);
    socketUsers.set(sid, { name: user.name, room, socketId: sid, joinedAt });
  };
  add('a1', sessions.get('a1'), 'main', 1, { 'cf-ipcountry': 'iq' });
  add('a2', sessions.get('a2'), 'main', 2);
  add('ghost', sessions.get('ghost'), 'main', 3);
  add('hidden', sessions.get('hidden'), 'quiet', 4);
  add('bob', sessions.get('bob'), 'quiet', 5);
  const database = { memberNumbers: { 'member:alice': 11 }, rooms: [
    { id: 'main', name: 'العام', passwordHash: 'secret' },
    { id: 'quiet', name: 'الخاص' }
  ] };
  const service = createPresenceService({
    sessions, socketUsers, roomSockets,
    io: { sockets: { sockets } },
    getRooms: () => database.rooms,
    getDatabase: () => database,
    keyName: value => String(value || '').trim().toLowerCase(),
    isOwner: user => user?.name === 'Owner',
    hasPermission: (user, permission) => user?.permissions?.includes(permission) || false,
    roleOf: () => 'member',
    sessionUser: sid => sessions.get(sid) || null,
    profile: name => ({ displayName: name + '!' }),
    userLikes: () => 12,
    memberNumberIdentity: (name, type) => type + ':' + String(name).toLowerCase(),
    level: likes => likes >= 10 ? 2 : 1,
    socketBySession: sid => sockets.get(sid) || null
  });
  return { service, sessions, socketUsers, sockets, events, database };
}

test('presence context includes only the current connected socket for each session', () => {
  const state = fixture();
  state.sockets.get('a1').connected = false;
  const context = state.service.buildPresenceContext();
  assert.deepEqual([...context.sessionsBySid.keys()], ['a2', 'ghost', 'hidden', 'bob']);
  assert.equal(context.activeEntries[0][0], 'bob');
});

test('ghost accounts stay hidden from other viewers and hidden accounts require staff permission', () => {
  const { service } = fixture();
  const context = service.buildPresenceContext();
  assert.equal(service.canSeePresence({ name: 'Alice' }, { name: 'Ghost' }, context), false);
  assert.equal(service.canSeePresence({ name: 'Alice' }, { name: 'Hidden', hidden: true }, context), false);
  assert.equal(service.canSeePresence({ name: 'Staff', permissions: ['presence_hidden_view'] }, { name: 'Hidden', hidden: true }, context), true);
  assert.equal(service.canSeePresence({ name: 'Ghost' }, { name: 'Ghost', ghost: true }, context), true);
});

test('online projection keeps newest visible tab, country code, rank flags and profile fields', () => {
  const { service } = fixture();
  const online = service.getOnlineUsers({ name: 'Alice' });
  const alice = online.find(user => user.name === 'Alice');
  assert.equal(alice.room, 'main');
  assert.equal(alice.countryCode, '');
  assert.equal(alice.displayName, 'Alice!');
  assert.equal(alice.likes, 12);
  assert.equal(alice.level, 2);
  assert.equal(alice.memberNumber, 11);
  assert.equal(online.some(user => user.name === 'Ghost'), false);
  assert.equal(online.some(user => user.name === 'Hidden'), false);
});

test('room projections remove password hashes and count unique visible accounts', () => {
  const { service } = fixture();
  const rooms = service.visibleRooms({ name: 'Alice' });
  assert.deepEqual(rooms, [
    { id: 'main', name: 'العام', locked: true, online: 1 },
    { id: 'quiet', name: 'الخاص', locked: false, online: 1 }
  ]);
  assert.equal(service.onlineInRoom('main', { name: 'Alice' }), 1);
  assert.equal(service.hasInvisibleActiveSession('Hidden', { name: 'Alice' }), true);
});

test('presence notices remain visible only to their sender or staff viewers', () => {
  const { service } = fixture();
  const notice = { from: 'Hidden', presenceVisibility: 'staff' };
  assert.equal(service.canSeePresenceNotice({ name: 'Alice' }, notice), false);
  assert.equal(service.canSeePresenceNotice({ name: 'Hidden' }, notice), true);
  assert.equal(service.canSeePresenceNotice({ name: 'Staff', permissions: ['presence_hidden_view'] }, notice), true);
  assert.equal(service.canSeePresenceNotice(null, { from: 'Hidden' }), true);
});

test('live-state and room-presence events use injected socket adapters', () => {
  const { service, events, sockets } = fixture();
  service.emitState();
  assert.equal(events.filter(event => event.event === 'live-state').length, 5);
  assert.equal(service.countryCodeFromSocket(sockets.get('a1')), 'IQ');
  service.emitPresenceToRoom('main', { type: 'presence', from: 'Alice', presenceVisibility: 'staff' });
  assert.equal(events.filter(event => event.event === 'message').length, 2);
});

test('constructor rejects missing dependencies', () => {
  assert.throws(() => createPresenceService(), /socketUsers Map/);
  assert.throws(() => createPresenceService({ socketUsers: new Map(), sessions: new Map(), roomSockets: new Map() }), /io.sockets.sockets.get/);
});

test('pinned rooms appear before unpinned rooms without changing relative order within each group', () => {
  const { service, database } = fixture();
  database.rooms[1].pinned = true;
  database.rooms.push({ id: 'other', name: 'غرفة أخرى' });
  const rooms = service.visibleRooms({ name: 'Alice' });
  assert.deepEqual(rooms.map(room => room.id), ['quiet', 'main', 'other']);
  assert.equal(rooms[0].pinned, true);
});
