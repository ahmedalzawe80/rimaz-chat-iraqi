'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_RANK_QUOTAS, baghdadDayKey, createRankQuotaPolicy } = require('../lib/admin/rank-quota-policy');

function harness(overrides = {}) {
  const db = {
    rankDefinitions: [{ id: 'admin', quotas: { kickDaily: 2, announcementsDaily: 1, fixedRooms: 1, giftsDaily: 3 } }],
    rankQuotaUsage: {},
    rooms: []
  };
  const state = { now: Date.UTC(2026, 11, 9, 8, 0, 0) };
  const policy = createRankQuotaPolicy({
    db,
    accountKey: value => String(value || '').trim().toLowerCase(),
    keyName: value => String(value || '').trim().toLowerCase(),
    profile: () => ({ rank: 'admin' }),
    rankDefinition: id => db.rankDefinitions.find(item => item.id === id) || null,
    isOwner: user => user?.owner === true,
    now: () => state.now,
    ...overrides
  });
  return { db, state, policy };
}

test('rank quota defaults match the numeric reference controls', () => {
  assert.deepEqual(DEFAULT_RANK_QUOTAS, { kickDaily: 1000, announcementsDaily: 1000, fixedRooms: 1000, giftsDaily: 1000 });
});

test('daily quotas are enforced per account and use the Baghdad calendar day', () => {
  const h = harness();
  const actor = { name: 'Moderator' };
  assert.equal(h.policy.consumeDaily(actor, 'kickDaily').remaining, 1);
  assert.equal(h.policy.consumeDaily(actor, 'kickDaily').remaining, 0);
  const denied = h.policy.consumeDaily(actor, 'kickDaily');
  assert.equal(denied.quotaExceeded, true);
  assert.equal(denied.used, 2);
  assert.equal(h.policy.consumeDaily({ name: 'Other' }, 'kickDaily').remaining, 1);
  h.state.now += 16 * 60 * 60 * 1000;
  assert.equal(h.policy.consumeDaily(actor, 'kickDaily').remaining, 1);
});

test('daily quota reservations roll back exactly when the enclosing durable write fails', () => {
  const h = harness();
  const actor = { name: 'Moderator' };
  const reservation = h.policy.consumeDaily(actor, 'giftsDaily');
  assert.equal(h.db.rankQuotaUsage.moderator.counts.giftsDaily, 1);
  reservation.rollback();
  assert.equal(h.db.rankQuotaUsage, undefined);
  reservation.rollback();
  assert.equal(h.db.rankQuotaUsage, undefined);
});

test('rank quota is bypassed for the owner and accounts without an active rank', () => {
  const h = harness();
  assert.equal(h.policy.consumeDaily({ name: 'Owner', owner: true }, 'kickDaily').unlimited, true);
  const noRank = createRankQuotaPolicy({
    db: h.db,
    accountKey: value => String(value || '').toLowerCase(),
    keyName: value => String(value || '').toLowerCase(),
    profile: () => ({ rank: 'none' }),
    rankDefinition: () => null,
    isOwner: () => false,
    now: () => h.state.now
  });
  assert.equal(noRank.consumeDaily({ name: 'Member' }, 'kickDaily').unlimited, true);
});

test('fixed-room limit is counted per pinning administrator and does not block unpinning', () => {
  const h = harness();
  h.db.rooms.push({ id: 'one', pinned: true, pinnedBy: 'moderator' });
  assert.equal(h.policy.canPinFixedRoom({ name: 'Moderator' }, { id: 'two', pinned: false }).quotaExceeded, true);
  assert.equal(h.policy.canPinFixedRoom({ name: 'Other' }, { id: 'two', pinned: false }).ok, true);
  assert.equal(h.policy.canPinFixedRoom({ name: 'Moderator' }, { id: 'one', pinned: true }).alreadyPinned, true);
});

test('Baghdad day key is stable at the UTC date boundary', () => {
  assert.equal(baghdadDayKey(Date.UTC(2026, 11, 8, 21, 30, 0)), '2026-12-09');
});
