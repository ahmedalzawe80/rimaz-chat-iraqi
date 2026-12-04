'use strict';

function registerChatReadRoutes(app, dependencies = {}) {
  const { requireAuth, roomHistoryWithAnnouncements, visibleRooms } = dependencies;

  if (!app || typeof app.get !== 'function') {
    throw new TypeError('app.get is required');
  }
  if (typeof requireAuth !== 'function' ||
      typeof roomHistoryWithAnnouncements !== 'function' ||
      typeof visibleRooms !== 'function') {
    throw new TypeError('chat read route dependencies must be functions');
  }

  app.get('/api/history', requireAuth, (req, res) => {
    const room = String(req.query.room || 'public');
    const started = Number(req.user.created) || 0;
    res.set('Cache-Control', 'no-store');
    return res.json(roomHistoryWithAnnouncements(room, req.user, started));
  });

  app.get('/api/rooms', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    return res.json(visibleRooms(req.user));
  });

  return { routes: 2 };
}

module.exports = { registerChatReadRoutes };
