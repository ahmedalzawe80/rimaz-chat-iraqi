'use strict';

const OVERFLOW_KEY = Symbol('login-attempt-overflow');

function createLoginAttemptLimiter(options = {}) {
  const maxAttempts = Number.isInteger(options.maxAttempts) && options.maxAttempts > 0 ? options.maxAttempts : 10;
  const windowMs = Number.isFinite(options.windowMs) && options.windowMs > 0 ? options.windowMs : 15 * 60 * 1000;
  const maxKeys = Number.isInteger(options.maxKeys) && options.maxKeys > 0 ? options.maxKeys : 10000;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const attempts = new Map();

  function normalizeKey(key) {
    return String(key || '').trim();
  }

  function pruneExpired(currentTime) {
    for (const [key, entry] of attempts) {
      if (currentTime - entry.startedAt >= windowMs) attempts.delete(key);
    }
  }

  function remainingFor(entry, currentTime) {
    if (!entry) return 0;
    const remaining = windowMs - (currentTime - entry.startedAt);
    return remaining > 0 && entry.count >= maxAttempts ? remaining : 0;
  }

  function getRemainingMs(key) {
    const normalized = normalizeKey(key);
    if (!normalized) return 0;
    const currentTime = now();
    const ownEntry = attempts.get(normalized);
    if (ownEntry) {
      const remaining = remainingFor(ownEntry, currentTime);
      if (currentTime - ownEntry.startedAt >= windowMs) attempts.delete(normalized);
      else return remaining;
    }
    return remainingFor(attempts.get(OVERFLOW_KEY), currentTime);
  }

  function increment(entry, currentTime) {
    if (!entry || currentTime - entry.startedAt >= windowMs) {
      entry = { count: 0, startedAt: currentTime };
    }
    entry.count += 1;
    return entry;
  }

  function recordFailure(key) {
    const normalized = normalizeKey(key);
    if (!normalized) return 0;
    const currentTime = now();
    let entry = attempts.get(normalized);
    if (entry) {
      entry = increment(entry, currentTime);
      attempts.set(normalized, entry);
      return entry.count;
    }

    pruneExpired(currentTime);
    // Reserve one bounded bucket for new/untracked clients. Unlike evicting the
    // oldest live key, this prevents IP churn from erasing another client's lockout.
    const perClientCapacity = Math.max(0, maxKeys - 1);
    const trackedClientCount = attempts.size - (attempts.has(OVERFLOW_KEY) ? 1 : 0);
    if (trackedClientCount < perClientCapacity) {
      entry = increment(null, currentTime);
      attempts.set(normalized, entry);
      return entry.count;
    }

    entry = increment(attempts.get(OVERFLOW_KEY), currentTime);
    attempts.set(OVERFLOW_KEY, entry);
    return entry.count;
  }

  function reset(key) {
    const normalized = normalizeKey(key);
    if (normalized) attempts.delete(normalized);
  }

  return Object.freeze({ getRemainingMs, recordFailure, reset });
}

module.exports = { createLoginAttemptLimiter };
