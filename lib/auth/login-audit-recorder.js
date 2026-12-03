'use strict';

function createLoginAuditRecorder({
  getDatabase,
  saveAsync,
  resolveRequestIp,
  randomUUID,
  now = Date.now,
  logger = console
} = {}) {
  if (typeof getDatabase !== 'function' || typeof saveAsync !== 'function' ||
      typeof resolveRequestIp !== 'function' || typeof randomUUID !== 'function' ||
      typeof now !== 'function') {
    throw new TypeError('login audit dependencies are required');
  }

  async function recordLoginEvent(req, name, type, mode = 'normal') {
    const database = getDatabase();
    const previous = database.loginHistory;
    try {
      const rawIp = resolveRequestIp(req);
      let ip = rawIp;
      if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(rawIp)) {
        ip = rawIp.split('.').slice(0, 3).join('.') + '.0';
      } else if (rawIp.includes(':')) {
        ip = rawIp.split(':').slice(0, 4).join(':') + '::';
      }
      database.loginHistory = [{
        id: randomUUID(),
        at: now(),
        name: String(name || '').slice(0, 32),
        type: String(type || 'member'),
        mode: String(mode || 'normal'),
        ip,
        agent: String(req.get('user-agent') || '').slice(0, 180)
      }, ...(Array.isArray(previous) ? previous : [])].slice(0, 1000);
      await saveAsync();
    } catch (error) {
      if (previous === undefined) delete database.loginHistory;
      else database.loginHistory = previous;
      logger.error('Login history save failed:', error.message);
      throw error;
    }
  }

  return { recordLoginEvent };
}

module.exports = { createLoginAuditRecorder };
