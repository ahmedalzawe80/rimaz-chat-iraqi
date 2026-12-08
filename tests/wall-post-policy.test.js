'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getWallPostCooldown } = require('../lib/chat/wall-post-policy');

const keyName = value => String(value || '').trim().toLowerCase();

test('wall post cooldown is disabled for zero and invalid legacy values', () => {
  for (const intervalMinutes of [0, undefined, null, -1, 1441, 1.5, 'bad']) {
    assert.equal(getWallPostCooldown({ posts: [{ from: 'member', at: 1000 }], author: 'member', intervalMinutes, now: 2000, keyName }).remainingMs, 0);
  }
});

test('wall post cooldown uses the latest post by the same normalized account only', () => {
  const posts = [
    { from: 'member', at: 1000 },
    { from: 'other', at: 59000 },
    { from: ' MEMBER ', at: 30000 }
  ];
  const result = getWallPostCooldown({ posts, author: 'member', intervalMinutes: 1, now: 45000, keyName });
  assert.deepEqual(result, { remainingMs: 15000, lastPostAt: 30000, intervalMs: 60000 });
});

test('wall post cooldown expires exactly at the configured boundary', () => {
  const result = getWallPostCooldown({ posts: [{ from: 'member', at: 1000 }], author: 'member', intervalMinutes: 1, now: 61000, keyName });
  assert.equal(result.remainingMs, 0);
});

test('wall post cooldown safely handles empty, malformed and unrelated histories', () => {
  assert.equal(getWallPostCooldown({ posts: null, author: 'member', intervalMinutes: 5, now: 10000, keyName }).remainingMs, 0);
  assert.equal(getWallPostCooldown({ posts: [{ from: 'other', at: 1000 }], author: 'member', intervalMinutes: 5, now: 2000, keyName }).remainingMs, 0);
});
