'use strict';

function createSessionTransientState({
  sessions, socketUsers, sessionDisconnectTimers, callSignalWindows, voiceSignalWindows,
  welcomeSentSessions, chatMessagePolicy, socketMessageRequests
} = {}) {
  for (const [name, value] of Object.entries({
    sessions, socketUsers, sessionDisconnectTimers, callSignalWindows, voiceSignalWindows, welcomeSentSessions
  })) {
    if (!(value instanceof Map) && !(value instanceof Set)) throw new TypeError(`${name} must be a Map or Set`);
  }
  if (typeof chatMessagePolicy?.clearSession !== 'function') throw new TypeError('chatMessagePolicy.clearSession must be a function');
  if (typeof chatMessagePolicy?.pruneOrphanedSessions !== 'function') throw new TypeError('chatMessagePolicy.pruneOrphanedSessions must be a function');
  if (typeof socketMessageRequests?.clearCompleted !== 'function') throw new TypeError('socketMessageRequests.clearCompleted must be a function');

  function clearCompletedSocketMessageRequests(sessionId) {
    if (!sessionId) return false;
    socketMessageRequests.clearCompleted(sessionId);
    return true;
  }

  function clearSession(sessionId) {
    if (!sessionId) return false;
    clearCompletedSocketMessageRequests(sessionId);
    chatMessagePolicy.clearSession(sessionId);
    callSignalWindows.delete(sessionId);
    voiceSignalWindows.delete(sessionId);
    welcomeSentSessions.delete(sessionId);
    return true;
  }

  function pruneOrphanedSessions() {
    chatMessagePolicy.pruneOrphanedSessions(sessions, socketUsers, sessionDisconnectTimers);
    for (const sessionId of callSignalWindows.keys()) {
      if (!socketUsers.has(sessionId)) callSignalWindows.delete(sessionId);
    }
    for (const sessionId of voiceSignalWindows.keys()) {
      if (!socketUsers.has(sessionId)) voiceSignalWindows.delete(sessionId);
    }
    for (const sessionId of welcomeSentSessions) {
      if (!sessions.has(sessionId)) welcomeSentSessions.delete(sessionId);
    }
  }

  return { clearCompletedSocketMessageRequests, clearSession, pruneOrphanedSessions };
}

module.exports = { createSessionTransientState };
