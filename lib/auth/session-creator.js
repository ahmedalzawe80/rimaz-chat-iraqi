'use strict';

function createSessionCreator({
  sessions,
  getDatabase,
  randomBytes,
  getMemberNumber,
  now = Date.now,
  cancelPrivateConversationCleanup,
  schedulePrivateConversationCleanup,
  saveAsync,
  logger = console
} = {}) {
  if (!(sessions instanceof Map)) throw new TypeError('sessions Map is required');
  if (typeof getDatabase !== 'function') throw new TypeError('getDatabase is required');
  if (typeof randomBytes !== 'function') throw new TypeError('randomBytes is required');
  if (typeof getMemberNumber !== 'function') throw new TypeError('getMemberNumber is required');
  if (typeof now !== 'function') throw new TypeError('now must be a function');
  if (typeof cancelPrivateConversationCleanup !== 'function' ||
      typeof schedulePrivateConversationCleanup !== 'function') {
    throw new TypeError('private conversation cleanup schedulers are required');
  }
  if (typeof saveAsync !== 'function') throw new TypeError('saveAsync is required');

  async function createSession(name, type, visibility = {}) {
    cancelPrivateConversationCleanup(name);
    const sessionId = randomBytes(24).toString('hex');
    const session = {
      name,
      type,
      memberNumber: getMemberNumber(name, type),
      created: now(),
      hidden: !!visibility.hidden,
      ghost: !!visibility.ghost,
      credentialVersion: Number(visibility.credentialVersion || 0)
    };

    const database = getDatabase();
    sessions.set(sessionId, session);
    database.sessions[sessionId] = session;

    try {
      await saveAsync();
    } catch (error) {
      sessions.delete(sessionId);
      delete database.sessions[sessionId];
      schedulePrivateConversationCleanup(name);
      logger.error('Session creation save failed:', error.message);
      throw error;
    }

    return sessionId;
  }

  return { createSession };
}

module.exports = { createSessionCreator };
