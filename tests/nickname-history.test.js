'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_NICKNAME_HISTORY,
  normalizeNicknameHistory,
  recordNicknameChange
} = require('../lib/profile/nickname-history');

test('first observed nickname change records the old and new display names', () => {
  const profile = { displayName: 'Old name' };
  assert.equal(recordNicknameChange(profile, profile.displayName, 'New name', 1234), true);
  assert.deepEqual(profile.nicknameHistory, [
    { name: 'Old name', recordedAt: 1234 },
    { name: 'New name', recordedAt: 1234 }
  ]);
});

test('unchanged names do not create duplicate history entries', () => {
  const profile = { nicknameHistory: [{ name: 'Current', recordedAt: 1000 }] };
  assert.equal(recordNicknameChange(profile, 'Current', 'Current', 2000), false);
  assert.deepEqual(profile.nicknameHistory, [{ name: 'Current', recordedAt: 1000 }]);
});

test('repeated nickname changes preserve chronological occurrences', () => {
  const profile = {};
  recordNicknameChange(profile, 'A', 'B', 1000);
  recordNicknameChange(profile, 'B', 'C', 2000);
  recordNicknameChange(profile, 'C', 'A', 3000);
  assert.deepEqual(profile.nicknameHistory.map(item => item.name), ['A', 'B', 'C', 'A']);
  assert.deepEqual(profile.nicknameHistory.map(item => item.recordedAt), [1000, 1000, 2000, 3000]);
});

test('history normalization filters malformed entries and keeps only the newest bounded records', () => {
  const input = Array.from({ length: MAX_NICKNAME_HISTORY + 10 }, (_, index) => ({
    name: 'Nick ' + index,
    recordedAt: index + 1
  }));
  const normalized = normalizeNicknameHistory([null, {}, '  ', ...input]);
  assert.equal(normalized.length, MAX_NICKNAME_HISTORY);
  assert.equal(normalized[0].name, 'Nick 10');
  assert.equal(normalized.at(-1).name, 'Nick ' + (MAX_NICKNAME_HISTORY + 9));
});
