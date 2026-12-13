'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { removeAccountReferences } = require('../lib/admin/member-account-deletion');

const keyName = value => String(value || '').trim().toLowerCase();

function fixture() {
  return {
    users: { MemberA: { hash: 'secret', likes: 44, memberNumber: 8 } },
    guests: {},
    profiles: { membera: { avatar: '/uploads/avatar-a.png', banner: '/uploads/banner-a.png', rank: 'admin-full' }, memberb: { avatar: '/uploads/shared.png' } },
    accountPermissions: { membera: ['panel_access'], memberb: ['users_view'] },
    memberNumbers: { 'member:membera': 8, 'member:memberb': 9 },
    sessions: { sidA: { name: 'MemberA', type: 'member' }, sidB: { name: 'MemberB', type: 'member' } },
    messages: [
      { id: 'm1', from: 'MemberA', text: 'owned', media: { url: '/uploads/message-a.png' } },
      { id: 'm2', from: 'MemberB', text: 'keep' }
    ],
    wall: [
      { id: 'w1', from: 'MemberA', text: 'owned post', media: { url: '/uploads/wall-a.png' }, likedBy: [] },
      { id: 'w2', from: 'MemberB', text: 'keep post', likedBy: ['MemberA', 'MemberC'] }
    ],
    wallLikes: { w1: ['MemberB'], w2: ['MemberA', 'MemberC'] },
    wallComments: { w1: [{ from: 'MemberB', text: 'on removed post' }], w2: [{ from: 'MemberA', text: 'owned comment', media: { url: '/uploads/comment-a.png' } }, { from: 'MemberC', text: 'keep' }] },
    wallReadAt: { membera: 100, memberb: 200 },
    notifications: { membera: [{ from: 'MemberB', type: 'notice' }], memberb: [{ from: 'MemberA', type: 'notice' }, { from: 'MemberC', type: 'notice' }] },
    loginHistory: [{ name: 'MemberA' }, { name: 'MemberB' }],
    rankAudit: [{ member: 'MemberA', by: 'Owner' }, { member: 'MemberB', by: 'MemberA' }, { member: 'MemberC', by: 'Owner' }],
    adminAuditLogs: [{ actor: 'MemberA' }, { actor: 'Owner', target: 'MemberA' }, { actor: 'Owner', target: 'MemberC', details: 'عضو: MemberA' }],
    subscriptions: [{ name: 'MemberA' }, { name: 'MemberB' }],
    announcements: [{ id: 'a1', createdBy: 'MemberA', image: '/uploads/announcement-a.png' }, { id: 'a2', createdBy: 'MemberB' }],
    adCampaigns: [{ id: 'c1', owner: 'MemberA', media: { url: '/uploads/campaign-a.png' } }, { id: 'c2', owner: 'MemberB' }],
    roomBans: { public: [{ name: 'MemberA' }, { name: 'MemberB' }] },
    roomMutes: { public: ['membera', 'memberb'] },
    roomKicks: { public: ['MemberA'] },
    globalBans: { membera: { until: 999 } },
    globalIpBans: { '203.0.113.1': { until: 999 }, '203.0.113.2': { name: 'membera', until: 999 } },
    privateMessages: [{ from: 'MemberA', to: 'MemberB', media: { url: '/api/private/media/private-a.mp4' } }],
    privateRead: { membera: { memberb: 1 }, memberb: { membera: 2, memberc: 3 } },
    privateHidden: { membera: ['memberb'], memberb: ['membera', 'memberc'] },
    ignored: { membera: ['memberb'], memberb: ['membera', 'memberc'] },
    lastLike: { '["membera","memberb"]': 1, '["memberc","memberb"]': 2 }
  };
}

test('removes the account and every owned or incoming identity reference while preserving unrelated data', () => {
  const db = fixture();
  const result = removeAccountReferences(db, 'MemberA', 'member', keyName);

  assert.equal(result.found, true);
  assert.equal(Object.hasOwn(db.users, 'MemberA'), false);
  assert.equal(Object.hasOwn(db.profiles, 'membera'), false);
  assert.equal(Object.hasOwn(db.accountPermissions, 'membera'), false);
  assert.equal(Object.hasOwn(db.memberNumbers, 'member:membera'), false);
  assert.equal(Object.hasOwn(db.sessions, 'sidA'), false);
  assert.deepEqual(db.messages.map(item => item.id), ['m2']);
  assert.deepEqual(db.wall.map(item => item.id), ['w2']);
  assert.deepEqual(db.wall[0].likedBy, ['MemberC']);
  assert.deepEqual(db.wallLikes, { w2: ['MemberC'] });
  assert.deepEqual(db.wallComments, { w2: [{ from: 'MemberC', text: 'keep' }] });
  assert.deepEqual(db.wallReadAt, { memberb: 200 });
  assert.deepEqual(db.notifications, { memberb: [{ from: 'MemberC', type: 'notice' }] });
  assert.deepEqual(db.loginHistory, [{ name: 'MemberB' }]);
  assert.deepEqual(db.rankAudit, [{ member: 'MemberC', by: 'Owner' }]);
  assert.deepEqual(db.adminAuditLogs, []);
  assert.deepEqual(db.subscriptions, [{ name: 'MemberB' }]);
  assert.deepEqual(db.announcements, [{ id: 'a2', createdBy: 'MemberB' }]);
  assert.deepEqual(db.adCampaigns, [{ id: 'c2', owner: 'MemberB' }]);
  assert.deepEqual(db.roomBans, { public: [{ name: 'MemberB' }] });
  assert.deepEqual(db.roomMutes, { public: ['memberb'] });
  assert.deepEqual(db.roomKicks, {});
  assert.deepEqual(db.globalBans, {});
  assert.deepEqual(db.globalIpBans, { '203.0.113.1': { until: 999 } });
  assert.deepEqual(db.privateMessages, []);
  assert.deepEqual(db.privateRead, { memberb: { memberc: 3 } });
  assert.deepEqual(db.privateHidden, { memberb: ['memberc'] });
  assert.deepEqual(db.ignored, { memberb: ['memberc'] });
  assert.deepEqual(db.lastLike, { '["memberc","memberb"]': 2 });
  assert.deepEqual(result.mediaUrls.sort(), [
    '/api/private/media/private-a.mp4',
    '/uploads/avatar-a.png',
    '/uploads/banner-a.png',
    '/uploads/campaign-a.png',
    '/uploads/comment-a.png',
    '/uploads/announcement-a.png',
    '/uploads/message-a.png',
    '/uploads/wall-a.png'
  ].sort());
});

test('returns not found without mutating state when the account does not exist', () => {
  const db = fixture();
  const before = structuredClone(db);
  assert.deepEqual(removeAccountReferences(db, 'Missing', 'member', keyName), {
    found: false, mediaUrls: [], removedSessions: []
  });
  assert.deepEqual(db, before);
});

test('removes a guest identity using the guest member-number namespace', () => {
  const db = {
    users: { member: { hash: 'keep' } },
    guests: { Visitor: { likes: 2 } },
    memberNumbers: { 'guest:visitor': 10, 'member:member': 11 },
    profiles: { visitor: { avatar: '/uploads/visitor.png' } },
    sessions: { guestSid: { name: 'Visitor', type: 'guest' }, memberSid: { name: 'member', type: 'member' } }
  };
  const result = removeAccountReferences(db, 'Visitor', 'guest', keyName);
  assert.equal(result.found, true);
  assert.deepEqual(db.guests, {});
  assert.deepEqual(db.users, { member: { hash: 'keep' } });
  assert.deepEqual(db.memberNumbers, { 'member:member': 11 });
  assert.deepEqual(db.profiles, {});
  assert.deepEqual(db.sessions, { memberSid: { name: 'member', type: 'member' } });
});
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { removeAccountReferences } = require('../lib/admin/member-account-deletion');

const keyName = value => String(value || '').trim().toLowerCase();

function fixture() {
  return {
    users: { MemberA: { hash: 'secret', likes: 44, memberNumber: 8 } },
    rooms: [
      { id: 'owned-room', owner: 'MemberA', pinned: true, pinnedBy: 'MemberA', image: '/uploads/room-a.png' },
      { id: 'other-room', owner: 'MemberB', pinned: true, pinnedBy: 'MemberB' }
    ],
    guests: {},
    profiles: { membera: { avatar: '/uploads/avatar-a.png', banner: '/uploads/banner-a.png', rank: 'admin-full' }, memberb: { avatar: '/uploads/shared.png' } },
    accountPermissions: { membera: ['panel_access'], memberb: ['users_view'] },
    memberNumbers: { 'member:membera': 8, 'member:memberb': 9 },
    sessions: { sidA: { name: 'MemberA', type: 'member' }, sidB: { name: 'MemberB', type: 'member' } },
    messages: [
      { id: 'm1', from: 'MemberA', text: 'owned', media: { url: '/uploads/message-a.png' } },
      { id: 'm2', from: 'MemberB', text: 'keep' }
    ],
    wall: [
      { id: 'w1', from: 'MemberA', text: 'owned post', media: { url: '/uploads/wall-a.png' }, likedBy: [] },
      { id: 'w2', from: 'MemberB', text: 'keep post', likedBy: ['MemberA', 'MemberC'] }
    ],
    wallLikes: { w1: ['MemberB'], w2: ['MemberA', 'MemberC'] },
    wallComments: { w1: [{ from: 'MemberB', text: 'on removed post' }], w2: [{ from: 'MemberA', text: 'owned comment', media: { url: '/uploads/comment-a.png' } }, { from: 'MemberC', text: 'keep' }] },
    wallReadAt: { membera: 100, memberb: 200 },
    notifications: { membera: [{ from: 'MemberB', type: 'notice' }], memberb: [{ from: 'MemberA', type: 'notice' }, { from: 'MemberC', type: 'notice' }] },
    loginHistory: [{ name: 'MemberA' }, { name: 'MemberB' }],
    rankAudit: [{ member: 'MemberA', by: 'Owner' }, { member: 'MemberB', by: 'MemberA' }, { member: 'MemberC', by: 'Owner' }],
    adminAuditLogs: [{ actor: 'MemberA' }, { actor: 'Owner', target: 'MemberA' }, { actor: 'Owner', target: 'MemberC', details: 'عضو: MemberA' }],
    subscriptions: [{ name: 'MemberA' }, { name: 'MemberB' }],
    announcements: [{ id: 'a1', createdBy: 'MemberA', image: '/uploads/announcement-a.png' }, { id: 'a2', createdBy: 'MemberB' }],
    adCampaigns: [{ id: 'c1', owner: 'MemberA', media: { url: '/uploads/campaign-a.png' } }, { id: 'c2', owner: 'MemberB' }],
    roomBans: { public: [{ name: 'MemberA' }, { name: 'MemberB' }] },
    roomMutes: { public: ['membera', 'memberb'] },
    roomKicks: { public: ['MemberA'] },
    globalBans: { membera: { until: 999 } },
    globalIpBans: { '203.0.113.1': { until: 999 }, '203.0.113.2': { name: 'membera', until: 999 } },
    privateMessages: [{ from: 'MemberA', to: 'MemberB', media: { url: '/api/private/media/private-a.mp4' } }],
    privateRead: { membera: { memberb: 1 }, memberb: { membera: 2, memberc: 3 } },
    privateHidden: { membera: ['memberb'], memberb: ['membera', 'memberc'] },
    ignored: { membera: ['memberb'], memberb: ['membera', 'memberc'] },
    lastLike: { '["membera","memberb"]': 1, '["memberc","memberb"]': 2 }
  };
}

test('removes the account and every owned or incoming identity reference while preserving unrelated data', () => {
  const db = fixture();
  const result = removeAccountReferences(db, 'MemberA', 'member', keyName);

  assert.equal(result.found, true);
  assert.equal(Object.hasOwn(db.users, 'MemberA'), false);
  assert.equal(Object.hasOwn(db.profiles, 'membera'), false);
  assert.equal(Object.hasOwn(db.accountPermissions, 'membera'), false);
  assert.equal(Object.hasOwn(db.memberNumbers, 'member:membera'), false);
  assert.equal(Object.hasOwn(db.sessions, 'sidA'), false);
  assert.equal(db.rooms[0].owner, '');
  assert.equal(db.rooms[0].pinned, false);
  assert.equal(Object.hasOwn(db.rooms[0], 'pinnedBy'), false);
  assert.equal(db.rooms[0].image, '/uploads/room-a.png');
  assert.deepEqual(db.rooms[1], { id: 'other-room', owner: 'MemberB', pinned: true, pinnedBy: 'MemberB' });
  assert.deepEqual(db.messages.map(item => item.id), ['m2']);
  assert.deepEqual(db.wall.map(item => item.id), ['w2']);
  assert.deepEqual(db.wall[0].likedBy, ['MemberC']);
  assert.deepEqual(db.wallLikes, { w2: ['MemberC'] });
  assert.deepEqual(db.wallComments, { w2: [{ from: 'MemberC', text: 'keep' }] });
  assert.deepEqual(db.wallReadAt, { memberb: 200 });
  assert.deepEqual(db.notifications, { memberb: [{ from: 'MemberC', type: 'notice' }] });
  assert.deepEqual(db.loginHistory, [{ name: 'MemberB' }]);
  assert.deepEqual(db.rankAudit, [{ member: 'MemberC', by: 'Owner' }]);
  assert.deepEqual(db.adminAuditLogs, []);
  assert.deepEqual(db.subscriptions, [{ name: 'MemberB' }]);
  assert.deepEqual(db.announcements, [{ id: 'a2', createdBy: 'MemberB' }]);
  assert.deepEqual(db.adCampaigns, [{ id: 'c2', owner: 'MemberB' }]);
  assert.deepEqual(db.roomBans, { public: [{ name: 'MemberB' }] });
  assert.deepEqual(db.roomMutes, { public: ['memberb'] });
  assert.deepEqual(db.roomKicks, {});
  assert.deepEqual(db.globalBans, {});
  assert.deepEqual(db.globalIpBans, { '203.0.113.1': { until: 999 } });
  assert.deepEqual(db.privateMessages, []);
  assert.deepEqual(db.privateRead, { memberb: { memberc: 3 } });
  assert.deepEqual(db.privateHidden, { memberb: ['memberc'] });
  assert.deepEqual(db.ignored, { memberb: ['memberc'] });
  assert.deepEqual(db.lastLike, { '["memberc","memberb"]': 2 });
  assert.deepEqual(result.mediaUrls.sort(), [
    '/api/private/media/private-a.mp4',
    '/uploads/avatar-a.png',
    '/uploads/banner-a.png',
    '/uploads/campaign-a.png',
    '/uploads/comment-a.png',
    '/uploads/announcement-a.png',
    '/uploads/message-a.png',
    '/uploads/wall-a.png'
  ].sort());
});

test('returns not found without mutating state when the account does not exist', () => {
  const db = fixture();
  const before = structuredClone(db);
  assert.deepEqual(removeAccountReferences(db, 'Missing', 'member', keyName), {
    found: false, mediaUrls: [], removedSessions: []
  });
  assert.deepEqual(db, before);
});

test('removes a guest identity using the guest member-number namespace', () => {
  const db = {
    users: { member: { hash: 'keep' } },
    guests: { Visitor: { likes: 2 } },
    memberNumbers: { 'guest:visitor': 10, 'member:member': 11 },
    profiles: { visitor: { avatar: '/uploads/visitor.png' } },
    sessions: { guestSid: { name: 'Visitor', type: 'guest' }, memberSid: { name: 'member', type: 'member' } }
  };
  const result = removeAccountReferences(db, 'Visitor', 'guest', keyName);
  assert.equal(result.found, true);
  assert.deepEqual(db.guests, {});
  assert.deepEqual(db.users, { member: { hash: 'keep' } });
  assert.deepEqual(db.memberNumbers, { 'member:member': 11 });
  assert.deepEqual(db.profiles, {});
  assert.deepEqual(db.sessions, { memberSid: { name: 'member', type: 'member' } });
});

test('the same name can be registered again with a clean identity and no inherited privileges', () => {
  const db = fixture();
  removeAccountReferences(db, 'MemberA', 'member', keyName);

  db.users.MemberA = { hash: 'new-secret', likes: 0, created: 200 };
  db.memberNumbers['member:membera'] = 12;
  db.profiles.membera = { status: '(عضو جديد)' };

  assert.deepEqual(db.users.MemberA, { hash: 'new-secret', likes: 0, created: 200 });
  assert.deepEqual(db.profiles.membera, { status: '(عضو جديد)' });
  assert.equal(db.accountPermissions.membera, undefined);
  assert.equal(db.sessions.sidA, undefined);
  assert.equal(db.memberNumbers['member:membera'], 12);
  assert.equal(db.profiles.membera.rank, undefined);
  assert.equal(db.profiles.membera.vipUntil, undefined);
});
