'use strict';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const REQUEST_ERROR = 'تعذر إرسال الرسالة، حاول مرة أخرى';
const CAPACITY_ERROR = 'الخادم مشغول بمعالجة رسائل أخرى، حاول بعد قليل';
const CONFLICT_ERROR = 'معرّف الطلب مستخدم لمحتوى مختلف';

function createSocketMessageRequestCache({
  sessions,
  hashPayload,
  now = Date.now,
  recordLatency = null,
  logger = console,
  maxEntries = 2048,
  ttlMs = 5 * 60 * 1000,
  cache = new Map()
} = {}) {
  if (!(sessions instanceof Map)) throw new TypeError('sessions must be a Map');
  if (typeof hashPayload !== 'function') throw new TypeError('hashPayload must be a function');
  if (typeof now !== 'function') throw new TypeError('now must be a function');
  if (recordLatency !== null && typeof recordLatency !== 'function') throw new TypeError('recordLatency must be a function or null');
  if (!logger || typeof logger.error !== 'function') throw new TypeError('logger.error must be a function');
  if (!(cache instanceof Map)) throw new TypeError('cache must be a Map');
  if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new RangeError('maxEntries must be a positive integer');
  if (!Number.isInteger(ttlMs) || ttlMs < 1) throw new RangeError('ttlMs must be a positive integer');

  function run(scope, task) {
    const startedAt = now();
    return Promise.resolve()
      .then(task)
      .catch(error => {
        logger.error('Socket message request failed:', error?.message || String(error));
        return { ok: false, error: REQUEST_ERROR };
      })
      .finally(() => {
        if ((scope === 'public' || scope === 'private') && recordLatency) {
          recordLatency(scope, Math.max(0, now() - startedAt));
        }
      });
  }

  function clearCompleted(sessionId) {
    if (!sessionId) return;
    const prefix = String(sessionId) + ':';
    for (const [key, entry] of cache) {
      if (key.startsWith(prefix) && !entry.pending) cache.delete(key);
    }
  }

  function execute(sessionId, requestId, scope, task, payloadFingerprint = '') {
    const id = String(requestId || '');
    if (!sessionId || !REQUEST_ID_PATTERN.test(id)) return run(scope, task);

    const at = now();
    for (const [key, entry] of cache) {
      if (!entry.pending && entry.expiresAt <= at) cache.delete(key);
    }

    const cacheKey = String(sessionId) + ':' + scope + ':' + id;
    const fingerprint = hashPayload(String(payloadFingerprint));
    const cached = cache.get(cacheKey);

    if (cached) {
      if (cached.fingerprint !== fingerprint) {
        return Promise.resolve({ ok: false, error: CONFLICT_ERROR });
      }
      cache.delete(cacheKey);
      cache.set(cacheKey, cached);
      return cached.promise;
    }

    if (cache.size >= maxEntries) {
      let evictableKey = null;
      for (const [key, entry] of cache) {
        if (!entry.pending) {
          evictableKey = key;
          break;
        }
      }
      if (evictableKey === null) return Promise.resolve({ ok: false, error: CAPACITY_ERROR });
      cache.delete(evictableKey);
    }

    const entry = {
      expiresAt: at + ttlMs,
      pending: true,
      fingerprint,
      promise: null
    };

    entry.promise = run(scope, task).then(result => {
      entry.pending = false;
      entry.expiresAt = now() + ttlMs;
      if (!sessions.has(sessionId) && cache.get(cacheKey) === entry) cache.delete(cacheKey);
      return result;
    });

    cache.set(cacheKey, entry);
    return entry.promise;
  }

  function pruneExpired(at = now()) {
    let removed = 0;
    for (const [key, entry] of cache) {
      if (!entry.pending && entry.expiresAt <= at) {
        cache.delete(key);
        removed++;
      }
    }
    return removed;
  }

  return { execute, clearCompleted, pruneExpired, cache };
}

module.exports = { createSocketMessageRequestCache };
