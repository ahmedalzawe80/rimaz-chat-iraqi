'use strict';

const crypto = require('node:crypto');

function anonymizeIpAddress(value) {
  const ip = String(value || '').trim().toLowerCase();
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) {
    return ip.split('.').slice(0, 3).join('.') + '.0';
  }
  if (!ip.includes(':')) return ip;

  let address = ip;
  if (address.includes('.')) {
    const separator = address.lastIndexOf(':');
    const ipv4 = address.slice(separator + 1).split('.');
    if (ipv4.length !== 4 || ipv4.some(part => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return ip;
    const first = ((Number(ipv4[0]) << 8) | Number(ipv4[1])).toString(16);
    const second = ((Number(ipv4[2]) << 8) | Number(ipv4[3])).toString(16);
    address = address.slice(0, separator + 1) + first + ':' + second;
  }

  const halves = address.split('::');
  if (halves.length > 2) return ip;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  let groups;
  if (halves.length === 2) {
    const missing = 8 - left.length - right.length;
    if (missing < 1) return ip;
    groups = [...left, ...Array(missing).fill('0'), ...right];
  } else {
    groups = address.split(':');
    if (groups.length !== 8) return ip;
  }
  if (groups.length !== 8 || groups.some(group => !/^[a-f0-9]{1,4}$/.test(group))) return ip;
  return groups.slice(0, 4).join(':') + '::';
}

function hashDeviceIdentifier(value) {
  const id = String(value || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) return '';
  return crypto.createHash('sha256').update(id).digest('hex');
}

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
    const account = type === 'member' && mode !== 'register' ? database.users?.[name] : null;
    const hadLastLoginAt = !!account && Object.prototype.hasOwnProperty.call(account, 'lastLoginAt');
    const previousLastLoginAt = account?.lastLoginAt;
    try {
      const eventAt = now();
      const clientIp = String(resolveRequestIp(req) || '').slice(0, 64);
      const ip = anonymizeIpAddress(clientIp);
      const decoration = String(database.profiles?.[name]?.displayName || name || '').slice(0, 32);
      const deviceKeyHash = hashDeviceIdentifier(req.body?.deviceId);
      if (account && typeof account === 'object' && !Array.isArray(account)) account.lastLoginAt = eventAt;
      database.loginHistory = [{
        id: randomUUID(),
        at: eventAt,
        name: String(name || '').slice(0, 32),
        decoration,
        type: String(type || 'member'),
        mode: String(mode || 'normal'),
        status: 'success',
        ip,
        clientIp,
        agent: String(req.get('user-agent') || '').slice(0, 180),
        ...(deviceKeyHash ? { deviceKeyHash } : {})
      }, ...(Array.isArray(previous) ? previous : [])].slice(0, 1000);
      await saveAsync();
    } catch (error) {
      if (previous === undefined) delete database.loginHistory;
      else database.loginHistory = previous;
      if (account && typeof account === 'object' && !Array.isArray(account)) {
        if (hadLastLoginAt) account.lastLoginAt = previousLastLoginAt;
        else delete account.lastLoginAt;
      }
      logger.error('Login history save failed:', error.message);
      throw error;
    }
  }

  async function recordLoginFailure(req, name, type = 'member', mode = 'normal') {
    const database = getDatabase();
    const previous = database.loginHistory;
    try {
      const eventAt = now();
      const clientIp = String(resolveRequestIp(req) || '').slice(0, 64);
      const ip = anonymizeIpAddress(clientIp);
      const decoration = String(database.profiles?.[name]?.displayName || name || '').slice(0, 32);
      database.loginHistory = [{
        id: randomUUID(),
        at: eventAt,
        name: String(name || '').slice(0, 32),
        decoration,
        type: String(type || 'member'),
        mode: String(mode || 'normal'),
        status: 'failed',
        ip,
        clientIp,
        agent: String(req.get('user-agent') || '').slice(0, 180)
      }, ...(Array.isArray(previous) ? previous : [])].slice(0, 1000);
      await saveAsync();
    } catch (error) {
      if (previous === undefined) delete database.loginHistory;
      else database.loginHistory = previous;
      logger.error('Failed login audit save failed:', error.message);
      throw error;
    }
  }

  return { recordLoginEvent, recordLoginFailure };
}

module.exports = { createLoginAuditRecorder, anonymizeIpAddress, hashDeviceIdentifier };
