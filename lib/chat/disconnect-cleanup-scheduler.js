'use strict';

function createDisconnectCleanupScheduler({
  isSessionEligible, isUserConnected, normalizeUserKey = value => String(value || '').trim().toLowerCase(),
  cleanupSession, cleanupPrivateConversation, onSessionCommitted = () => {}, onError = () => {},
  setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout,
  sessionGraceMs = 5 * 60 * 1000, privateGraceMs = 5 * 60 * 1000
} = {}) {
  for (const [name, fn] of Object.entries({ isSessionEligible, isUserConnected, normalizeUserKey, cleanupSession, cleanupPrivateConversation })) {
    if (typeof fn !== 'function') throw new TypeError(name + ' must be a function');
  }
  for (const [name, value] of Object.entries({ sessionGraceMs, privateGraceMs })) {
    if (!Number.isFinite(value) || value < 0) throw new TypeError(name + ' must be a non-negative finite number');
  }
  if (typeof setTimeoutFn !== 'function' || typeof clearTimeoutFn !== 'function') throw new TypeError('timer functions must be functions');

  const sessionTimers = new Map();
  const privateTimers = new Map();

  function cancelSession(sessionId) {
    const timer = sessionTimers.get(sessionId);
    if (!timer) return false;
    clearTimeoutFn(timer);
    sessionTimers.delete(sessionId);
    return true;
  }

  function scheduleSession(sessionId, user) {
    if (!sessionId || !user?.name || !isSessionEligible(sessionId, user) || isUserConnected(user.name)) return false;
    cancelSession(sessionId);
    const timer = setTimeoutFn(async () => {
      if (sessionTimers.get(sessionId) !== timer) return;
      sessionTimers.delete(sessionId);
      let result;
      try { result = await cleanupSession(sessionId, user); }
      catch (error) {
        onError('Disconnected session cleanup failed:', error);
        scheduleSession(sessionId, user);
        return;
      }
      if (result?.error) {
        onError('Disconnected session cleanup failed:', result.error);
        scheduleSession(sessionId, result.current || user);
        return;
      }
      if (result?.committed) onSessionCommitted(sessionId, result);
    }, sessionGraceMs);
    timer?.unref?.();
    sessionTimers.set(sessionId, timer);
    return true;
  }

  function cancelPrivate(name) {
    const key = normalizeUserKey(name);
    if (!key) return false;
    const timer = privateTimers.get(key);
    if (!timer) return false;
    clearTimeoutFn(timer);
    privateTimers.delete(key);
    return true;
  }

  function schedulePrivate(name, delay = privateGraceMs) {
    const key = normalizeUserKey(name);
    if (!key || isUserConnected(name)) return false;
    cancelPrivate(name);
    const timer = setTimeoutFn(async () => {
      if (privateTimers.get(key) !== timer) return;
      privateTimers.delete(key);
      if (isUserConnected(name)) return;
      try {
        const cleaned = await cleanupPrivateConversation(name);
        if (!cleaned && !isUserConnected(name)) schedulePrivate(name, privateGraceMs);
      } catch (error) {
        onError('Transient private conversation cleanup failed; retrying:', error);
        if (!isUserConnected(name)) schedulePrivate(name, privateGraceMs);
      }
    }, delay);
    timer?.unref?.();
    privateTimers.set(key, timer);
    return true;
  }

  return { sessionTimers, privateTimers, scheduleSession, cancelSession, schedulePrivate, cancelPrivate };
}

module.exports = { createDisconnectCleanupScheduler };
