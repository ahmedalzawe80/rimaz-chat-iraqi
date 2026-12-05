'use strict';

function createSessionRevoker({
  sessions,
  getDatabase,
  saveAsync,
  scheduleDeferredMaintenanceSave,
  schedulePrivateConversationCleanup,
  logger = console
} = {}) {
  if (!sessions || typeof sessions.delete !== 'function') {
    throw new TypeError('sessions must provide delete()');
  }
  if (typeof getDatabase !== 'function' || typeof saveAsync !== 'function') {
    throw new TypeError('database and persistence dependencies are required');
  }
  if (typeof scheduleDeferredMaintenanceSave !== 'function' ||
      typeof schedulePrivateConversationCleanup !== 'function') {
    throw new TypeError('session cleanup schedulers are required');
  }

  async function revokeUncommittedSession(sid, name) {
    if (!sid) return false;

    // Revoke in memory immediately; a failed disk write must never reactivate
    // an uncommitted session. The deferred save retries durable persistence.
    sessions.delete(sid);
    const database = getDatabase();
    if (database.sessions) delete database.sessions[sid];

    try {
      await saveAsync();
    } catch (error) {
      scheduleDeferredMaintenanceSave('uncommitted session revocation');
      logger.error(
        'Uncommitted session revocation save failed; durable retry scheduled:',
        error.message
      );
      throw error;
    }

    if (name) schedulePrivateConversationCleanup(name);
    return true;
  }

  return { revokeUncommittedSession };
}

module.exports = { createSessionRevoker };
