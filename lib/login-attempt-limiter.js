'use strict';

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

  function getRemainingMs(key) {
    const normalized = normalizeKey(key);
    if (!normalized) return 0;
    const entry = attempts.get(normalized);
    if (!entry) return 0;
    const remaining = windowMs - (now() - entry.startedAt);
    if (remaining <= 0) {
      attempts.delete(normalized);
      return 0;
    }
    return entry.count >= maxAttempts ? remaining : 0;
  }

  function recordFailure(key) {
    const normalized = normalizeKey(key);
    if (!normalized) return 0;
    const currentTime = now();
    let entry = attempts.get(normalized);
    if (!entry || currentTime - entry.startedAt >= windowMs) {
      if (attempts.size >= maxKeys) pruneExpired(currentTime);
      if (attempts.size >= maxKeys) attempts.delete(attempts.keys().next().value);
      entry = { count: 0, startedAt: currentTime };
      attempts.set(normalized, entry);
    }
    entry.count += 1;
    return entry.count;
  }

  function reset(key) {
    const normalized = normalizeKey(key);
    if (normalized) attempts.delete(normalized);
  }

  return Object.freeze({ getRemainingMs, recordFailure, reset });
}

module.exports = { createLoginAttemptLimiter };
