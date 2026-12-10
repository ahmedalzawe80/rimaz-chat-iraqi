'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { migrateSubscriptionRankModel } = require('../lib/admin/subscription-rank-migration');


test('preserves active subscriptions and plans that reference persisted custom rank definitions', () => {
  const expiresAt = Date.now() + 6 * 86400000;
  const db = {
    rankDefinitions: [{ id: 'custom-chatmaster', name: 'chatmaster', level: 9999 }],
    profiles: { Alice: { rank: 'custom-chatmaster', rankSubscriptionId: 'custom-sub' } },
    subscriptionPlans: [{ id: 'custom-plan', rankId: 'custom-chatmaster', enabled: true }],
    subscriptions: [{ id: 'custom-sub', name: 'Alice', planId: 'custom-plan', rankId: 'custom-chatmaster', status: 'active', expiresAt, history: [] }]
  };
  migrateSubscriptionRankModel(db);
  assert.equal(db.subscriptionPlans[0].enabled, true);
  assert.equal(db.subscriptionPlans[0].rankId, 'custom-chatmaster');
  assert.equal(db.subscriptions[0].status, 'active');
  assert.equal(db.subscriptions[0].rankId, 'custom-chatmaster');
  assert.equal(db.profiles.Alice.rank, 'custom-chatmaster');
});

test('migrates active legacy VIP subscription into an independent VIP gift entitlement without losing history', () => {
  const expiresAt = Date.now() + 10 * 86400000;
  const db = {
    profiles: {
      Alice: {
        vipSubscriptionId: 'old-sub', vipUntil: expiresAt,
        gifts: [{ id: 'gift-1' }], rank: 'super-red'
      }
    },
    subscriptionPlans: [{ id: 'old-plan', name: 'VIP شهر', days: 30, grantsVip: true, enabled: true }],
    subscriptions: [{
      id: 'old-sub', name: 'Alice', planId: 'old-plan', planName: 'VIP شهر',
      status: 'active', expiresAt, grantsVip: true, history: [{ action: 'grant-or-renew' }]
    }]
  };
  assert.equal(migrateSubscriptionRankModel(db), true);
  assert.equal(db.subscriptionRankMigrationVersion, 1);
  assert.equal(db.subscriptionPlans[0].enabled, false);
  assert.equal(db.subscriptionPlans[0].legacyType, 'vip');
  assert.equal(db.subscriptionPlans[0].grantsVip, undefined);
  assert.equal(db.subscriptions[0].status, 'legacy-vip');
  assert.equal(db.subscriptions[0].legacyStatus, 'active');
  assert.equal(db.subscriptions[0].grantsVip, undefined);
  assert.equal(db.profiles.Alice.vipManualUntil, expiresAt);
  assert.equal(db.profiles.Alice.vipSubscriptionId, undefined);
  assert.equal(db.profiles.Alice.vipUntil, undefined);
  assert.deepEqual(db.profiles.Alice.gifts, [{ id: 'gift-1' }]);
  assert.equal(db.profiles.Alice.rank, 'super-red');
  assert.equal(db.subscriptions[0].history.length, 1);
  assert.equal(migrateSubscriptionRankModel(db), false, 'migration is one-time and idempotent');
});

test('archives old non-VIP plans and subscriptions without deleting records or manual VIP gifts', () => {
  const manualVipUntil = Date.now() + 20 * 86400000;
  const db = {
    profiles: { Alice: { vipManualUntil: manualVipUntil, gifts: [{ id: 'gift-2' }] } },
    subscriptionPlans: [{ id: 'old-plan', name: 'Legacy', days: 7, enabled: true }],
    subscriptions: [{ id: 'old-sub', name: 'Alice', planId: 'old-plan', status: 'active', expiresAt: Date.now() + 7 * 86400000, history: [] }]
  };
  migrateSubscriptionRankModel(db);
  assert.equal(db.subscriptionPlans[0].enabled, false);
  assert.equal(db.subscriptionPlans[0].legacyType, 'unmapped');
  assert.equal(db.subscriptions[0].status, 'legacy-unmapped');
  assert.equal(db.subscriptions.length, 1);
  assert.equal(db.profiles.Alice.vipManualUntil, manualVipUntil);
  assert.deepEqual(db.profiles.Alice.gifts, [{ id: 'gift-2' }]);
});

test('keeps valid rank subscriptions active while separating any legacy VIP entitlement', () => {
  const expiresAt = Date.now() + 5 * 86400000;
  const db = {
    profiles: { Alice: { vipSubscriptionId: 'rank-sub', vipUntil: expiresAt } },
    subscriptionPlans: [{ id: 'rank-plan', name: 'السوبر الأحمر', rankId: 'super-red', days: 30, enabled: true, grantsVip: true }],
    subscriptions: [{ id: 'rank-sub', name: 'Alice', planId: 'rank-plan', rankId: 'super-red', status: 'active', expiresAt, grantsVip: true }]
  };
  migrateSubscriptionRankModel(db);
  assert.equal(db.subscriptionPlans[0].enabled, true);
  assert.equal(db.subscriptionPlans[0].rankId, 'super-red');
  assert.equal(db.subscriptions[0].status, 'active');
  assert.equal(db.subscriptions[0].rankId, 'super-red');
  assert.equal(db.subscriptions[0].grantsVip, undefined);
  assert.equal(db.profiles.Alice.vipManualUntil, expiresAt);
  assert.equal(db.profiles.Alice.vipSubscriptionId, undefined);
});


test('converts an older standalone vipUntil field into the independent VIP gift expiry', () => {
  const until = Date.now() + 3 * 86400000;
  const db = { profiles: { Alice: { vipUntil: until } }, subscriptionPlans: [], subscriptions: [] };
  migrateSubscriptionRankModel(db);
  assert.equal(db.profiles.Alice.vipManualUntil, until);
  assert.equal(db.profiles.Alice.vipUntil, undefined);
  assert.equal(db.profiles.Alice.vipSubscriptionId, undefined);
});


test('does not migrate a subscription explicitly marked as non-VIP into a VIP gift', () => {
  const expiresAt = Date.now() + 4 * 86400000;
  const db = {
    profiles: { Alice: { vipSubscriptionId: 'non-vip-sub', vipUntil: expiresAt } },
    subscriptionPlans: [{ id: 'old-plan', name: 'Old plan', days: 30, grantsVip: false }],
    subscriptions: [{ id: 'non-vip-sub', name: 'Alice', planId: 'old-plan', status: 'active', expiresAt, grantsVip: false }]
  };
  migrateSubscriptionRankModel(db);
  assert.equal(db.profiles.Alice.vipManualUntil, undefined);
  assert.equal(db.profiles.Alice.vipSubscriptionId, undefined);
  assert.equal(db.profiles.Alice.vipUntil, undefined);
  assert.equal(db.subscriptions[0].status, 'legacy-unmapped');
});


test('merges duplicate active legacy VIP subscriptions into one profile using the latest expiry', () => {
  const shortExpiry = Date.now() + 2 * 86400000;
  const longExpiry = Date.now() + 9 * 86400000;
  const db = {
    profiles: {},
    subscriptionPlans: [],
    subscriptions: [
      { id: 'old-a', name: 'Alice', status: 'active', expiresAt: shortExpiry, grantsVip: true },
      { id: 'old-b', name: ' alice ', status: 'active', expiresAt: longExpiry, grantsVip: true }
    ]
  };
  migrateSubscriptionRankModel(db);
  assert.equal(Object.keys(db.profiles).length, 1);
  assert.equal(db.profiles.Alice.vipManualUntil, longExpiry);
});


test('fails safely without replacing malformed profile collections', () => {
  for (const malformedProfiles of [null, [], 'legacy-profile-data', 17]) {
    const db = {
      profiles: malformedProfiles,
      subscriptionPlans: [{ id: 'legacy-plan', grantsVip: true, enabled: true }],
      subscriptions: [{ id: 'legacy-sub', name: 'Alice', status: 'active', expiresAt: Date.now() + 86400000, grantsVip: true }]
    };
    assert.throws(
      () => migrateSubscriptionRankModel(db),
      { name: 'TypeError', message: /refusing to discard malformed profile data/ }
    );
    assert.equal(db.profiles, malformedProfiles, 'malformed source data must remain untouched');
    assert.equal(db.subscriptionRankMigrationVersion, undefined, 'failed migration must not advance its version');
    assert.equal(db.subscriptionPlans[0].enabled, true, 'failed migration must not partially mutate plans');
    assert.equal(db.subscriptions[0].status, 'active', 'failed migration must not partially mutate subscriptions');
  }
});

test('initializes an absent profile collection without treating it as malformed data', () => {
  const db = { subscriptionPlans: [], subscriptions: [] };
  assert.equal(migrateSubscriptionRankModel(db), true);
  assert.deepEqual(db.profiles, {});
});


test('fails safely without replacing malformed subscription collections', () => {
  const cases = [
    { field: 'subscriptionPlans', value: { legacy: true } },
    { field: 'subscriptionPlans', value: 'legacy-plan-data' },
    { field: 'subscriptions', value: { legacy: true } },
    { field: 'subscriptions', value: 'legacy-subscription-data' }
  ];
  for (const item of cases) {
    const db = {
      profiles: { Alice: { gifts: [{ id: 'preserve-me' }] } },
      subscriptionPlans: [{ id: 'valid-plan', rankId: 'super-red', enabled: true }],
      subscriptions: [{ id: 'valid-sub', name: 'Alice', status: 'active', rankId: 'super-red', expiresAt: Date.now() + 86400000 }]
    };
    db[item.field] = item.value;
    const original = db[item.field];
    assert.throws(
      () => migrateSubscriptionRankModel(db),
      { name: 'TypeError', message: new RegExp('db\\.' + item.field + ' must be an array') }
    );
    assert.equal(db[item.field], original, 'malformed source collection must remain untouched');
    assert.equal(db.subscriptionRankMigrationVersion, undefined, 'failed migration must not advance its version');
    assert.deepEqual(db.profiles.Alice.gifts, [{ id: 'preserve-me' }]);
  }
});
