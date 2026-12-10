'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isValidRankId,
  validateRankMetadata,
  normalizeRankDefinitionCollection,
  createRankId
} = require('../lib/admin/rank-definition-policy');

const quotas = { kickDaily: 1000, announcementsDaily: 1000, fixedRooms: 1000, giftsDaily: 1000 };
const builtIns = [{ id: 'admin-full', name: 'ADMIN', level: 1000, icon: '👑', permissions: ['kick_room'] }];

test('rank ids accept stable custom identifiers and reject unsafe identifiers', () => {
  assert.equal(isValidRankId('admin-full'), true);
  assert.equal(isValidRankId('custom_chatmaster_01'), true);
  for (const value of ['', 'A-Rank', 'x', 'rank with spaces', '../rank', 'rank/child', 'rank?x']) {
    assert.equal(isValidRankId(value), false, String(value));
  }
});

test('rank metadata validation applies the same limits to built-in and custom ranks', () => {
  assert.deepEqual(validateRankMetadata({ name: 'chatmaster', level: 9999, icon: '👑' }), {
    ok: true, value: { name: 'chatmaster', level: 9999, icon: '👑' }
  });
  for (const input of [
    { name: '', level: 1, icon: '★' },
    { name: 'x'.repeat(49), level: 1, icon: '★' },
    { name: 'valid', level: -1, icon: '★' },
    { name: 'valid', level: 10000, icon: '★' },
    { name: 'valid', level: 1.5, icon: '★' },
    { name: 'valid', level: 1, icon: '★'.repeat(17) },
    { name: 'hidden\nname', level: 1, icon: '★' }
  ]) assert.equal(validateRankMetadata(input).ok, false);
});

test('normalization preserves every valid custom rank and seeds missing built-ins', () => {
  const custom = {
    id: 'custom-chatmaster', name: 'chatmaster', level: 9999, icon: '👑',
    permissions: ['kick_room', 'kick_room'], quotas: { kickDaily: 25 }
  };
  const legacy = { id: 'admin-full', name: 'Legacy owner', level: -1, permissions: [] };
  const db = { rankDefinitions: [custom, legacy] };
  const result = normalizeRankDefinitionCollection(db, {
    builtInDefinitions: builtIns,
    normalizePermissionList: values => [...new Set(values || [])],
    defaultQuotas: quotas
  });
  assert.equal(result.issues.length, 0);
  assert.equal(db.rankDefinitions.length, 2);
  assert.equal(db.rankDefinitions.find(item => item.id === custom.id), custom);
  assert.deepEqual(custom.permissions, ['kick_room']);
  assert.deepEqual(custom.quotas, { ...quotas, kickDaily: 25 });
  assert.ok(db.rankDefinitions.some(item => item.id === 'admin-full'));
  assert.equal(db.rankDefinitions.find(item => item.id === 'admin-full').level, 1000, 'invalid saved built-in level falls back to its canonical level');
});

test('invalid and duplicate legacy definitions are archived instead of silently discarded', () => {
  const first = { id: 'custom-one', name: 'First', permissions: [] };
  const duplicate = { id: 'custom-one', name: 'Duplicate', permissions: ['ban_room'] };
  const invalid = { id: '../unsafe', name: 'Legacy unsafe', permissions: [] };
  const db = { rankDefinitions: [first, duplicate, invalid] };
  const result = normalizeRankDefinitionCollection(db, {
    builtInDefinitions: builtIns,
    defaultQuotas: quotas
  });
  assert.equal(db.rankDefinitions.includes(first), true);
  assert.equal(db.rankDefinitions.includes(duplicate), false);
  assert.equal(db.rankDefinitions.includes(invalid), false);
  assert.equal(result.issues.length, 2);
  assert.equal(db.rankDefinitionMigrationIssues.length, 2);
  assert.equal(db.rankDefinitionMigrationIssues[0].definition, duplicate);
  assert.equal(db.rankDefinitionMigrationIssues[1].definition, invalid);
});

test('rank ID generation returns unique stable-format identifiers', () => {
  const crypto = { randomBytes: () => Buffer.from('0123456789abcdef', 'hex') };
  const id = createRankId(crypto, { rankDefinitions: [] });
  assert.equal(id, 'custom-0123456789abcdef');
  assert.throws(() => createRankId(crypto, { rankDefinitions: [{ id }] }), /معرّف فريد/);
});
