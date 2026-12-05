'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoginAttemptLimiter } = require('../lib/login-attempt-limiter');

test('allows attempts below the configured failure threshold', () => {
  let now = 1000;
  const limiter = createLoginAttemptLimiter({ maxAttempts: 3, windowMs: 1000, now: () => now });
  limiter.recordFailure('203.0.113.1');
  limiter.recordFailure('203.0.113.1');
  assert.equal(limiter.getRemainingMs('203.0.113.1'), 0);
});

test('blocks after the configured number of failed attempts', () => {
  const limiter = createLoginAttemptLimiter({ maxAttempts: 2, windowMs: 5000, now: () => 1000 });
  limiter.recordFailure('203.0.113.1');
  limiter.recordFailure('203.0.113.1');
  assert.equal(limiter.getRemainingMs('203.0.113.1'), 5000);
});

test('expires a failure window and permits new attempts', () => {
  let now = 1000;
  const limiter = createLoginAttemptLimiter({ maxAttempts: 2, windowMs: 5000, now: () => now });
  limiter.recordFailure('203.0.113.1');
  limiter.recordFailure('203.0.113.1');
  now = 6000;
  assert.equal(limiter.getRemainingMs('203.0.113.1'), 0);
  assert.equal(limiter.recordFailure('203.0.113.1'), 1);
});

test('resets the failure counter after successful authentication', () => {
  const limiter = createLoginAttemptLimiter({ maxAttempts: 2, windowMs: 5000, now: () => 1000 });
  limiter.recordFailure('203.0.113.1');
  limiter.recordFailure('203.0.113.1');
  limiter.reset('203.0.113.1');
  assert.equal(limiter.getRemainingMs('203.0.113.1'), 0);
  assert.equal(limiter.recordFailure('203.0.113.1'), 1);
});

test('keeps counters isolated by client key', () => {
  const limiter = createLoginAttemptLimiter({ maxAttempts: 2, windowMs: 5000, now: () => 1000 });
  limiter.recordFailure('203.0.113.1');
  limiter.recordFailure('203.0.113.1');
  assert.equal(limiter.getRemainingMs('203.0.113.2'), 0);
});

test('bounds memory and uses an overflow bucket instead of evicting live client lockouts', () => {
  const limiter = createLoginAttemptLimiter({ maxAttempts: 2, windowMs: 5000, maxKeys: 2, now: () => 1000 });
  limiter.recordFailure('203.0.113.1');
  limiter.recordFailure('203.0.113.1');
  assert.equal(limiter.getRemainingMs('203.0.113.1'), 5000);

  limiter.recordFailure('203.0.113.2');
  assert.equal(limiter.recordFailure('203.0.113.3'), 2);
  assert.equal(limiter.getRemainingMs('203.0.113.99'), 5000);
  assert.equal(limiter.getRemainingMs('203.0.113.1'), 5000);
  assert.equal(limiter.recordFailure('203.0.113.1'), 3);
});

test('ignores empty client keys instead of creating shared buckets', () => {
  const limiter = createLoginAttemptLimiter({ maxAttempts: 1, now: () => 1000 });
  assert.equal(limiter.recordFailure(''), 0);
  assert.equal(limiter.getRemainingMs(''), 0);
});
