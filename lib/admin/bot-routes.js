'use strict';

function registerBotRoutes(app, dependencies) {
  const {
    requireAdmin,
    isOwner,
    hasPermission,
    db,
    normalizedBotSettings,
    withChatPersistenceTransaction,
    saveAsync,
    io,
    logger = console
  } = dependencies;

  const canManageBots = user => isOwner(user) || hasPermission(user, 'bots_manage');

  app.get('/api/admin/bots', requireAdmin, (req, res) => {
    if (!canManageBots(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة البوتات' });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, bots: normalizedBotSettings(db.botSettings) });
  });

  app.put('/api/admin/bots', requireAdmin, async (req, res) => {
    if (!canManageBots(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة البوتات' });
    const bots = req.body?.bots;
    if (!bots || typeof bots !== 'object' || Array.isArray(bots)) {
      return res.status(400).json({ error: 'إعدادات البوتات غير صالحة' });
    }

    const result = await withChatPersistenceTransaction(async () => {
      // Recheck authorization after waiting for the persistence lock; permissions may have changed.
      if (!canManageBots(req.user)) return { forbidden: true };
      const previous = db.botSettings;
      db.botSettings = normalizedBotSettings(bots);
      try {
        await saveAsync();
        return { bots: db.botSettings };
      } catch (error) {
        if (previous === undefined) delete db.botSettings;
        else db.botSettings = previous;
        logger.error('Bot settings save failed:', error.message);
        return { error };
      }
    });

    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة البوتات' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ إعدادات البوتات' });
    io.emit('bots-settings-updated', { at: Date.now() });
    return res.json({ ok: true, bots: result.bots });
  });
}

module.exports = { registerBotRoutes };
