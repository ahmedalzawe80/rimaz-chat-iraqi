'use strict';

const { publicVirtualAccountPresence } = require('../admin/virtual-account-policy');

function registerRuntimeInfoRoutes(app, dependencies = {}) {
  const { requireAuth, getOnlineUsers, defaultStatus, db = {}, env = process.env } = dependencies;

  if (!app || typeof app.get !== 'function') {
    throw new TypeError('app.get is required');
  }
  if (typeof requireAuth !== 'function' || typeof getOnlineUsers !== 'function' ||
      typeof defaultStatus !== 'function') {
    throw new TypeError('runtime route dependencies must be functions');
  }

  app.get('/api/rtc-config', requireAuth, (req, res) => {
    const iceServers = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ];
    const turnUrls = String(env.TURN_URLS || env.TURN_URL || '')
      .split(',')
      .map(value => value.trim())
      .filter(Boolean);
    const turnUsername = String(env.TURN_USERNAME || '').trim();
    const turnCredential = String(env.TURN_CREDENTIAL || '');

    if (turnUrls.length && turnUsername && turnCredential) {
      iceServers.push({ urls: turnUrls, username: turnUsername, credential: turnCredential });
    }

    res.set('Cache-Control', 'no-store');
    return res.json({
      iceServers,
      turnConfigured: turnUrls.length > 0 && !!turnUsername && !!turnCredential
    });
  });

  app.get('/api/public-online', (req, res) => {
    const users = getOnlineUsers().map(user => ({
      name: user.name,
      type: user.type,
      memberNumber: user.memberNumber,
      displayName: user.displayName,
      avatar: user.profile?.avatar || '',
      status: user.profile?.status || defaultStatus(user.name),
      rank: user.profile?.rank || '',
      role: user.role || '',
      vip: !!user.vip
    }));
    const virtualAccounts = publicVirtualAccountPresence(db.virtualAccounts, db.rooms, [...Object.keys(db.users || {}), ...Object.keys(db.guests || {})], db.rankDefinitions);
    res.set('Cache-Control', 'no-store');
    return res.json({ users, virtualAccounts });
  });

  return { routes: 2 };
}

module.exports = { registerRuntimeInfoRoutes };
