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

  app.put('/api/admin/bots/repeat-limit', requireAdmin, async (req, res) => {
    if (!canManageBots(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية تعديل عدد مرات التكرار' });
    const raw = req.body?.repeatLimit;
    const repeatLimit = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
    if (!Number.isSafeInteger(repeatLimit) || repeatLimit < 1 || repeatLimit > 10) {
      return res.status(400).json({ error: 'عدد مرات التكرار يجب أن يكون رقماً صحيحاً بين 1 و10' });
    }

    const result = await withChatPersistenceTransaction(async () => {
      if (!canManageBots(req.user)) return { forbidden: true };
      const previous = db.botSettings;
      const current = normalizedBotSettings(previous);
      db.botSettings = { ...current, antiSpam: { ...current.antiSpam, repeatLimit } };
      try {
        await saveAsync();
        return { repeatLimit };
      } catch (error) {
        if (previous === undefined) delete db.botSettings;
        else db.botSettings = previous;
        logger.error('Repeat limit save failed:', error.message);
        return { error };
      }
    });

    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية تعديل عدد مرات التكرار' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ عدد مرات التكرار' });
    io.emit('bots-settings-updated', { at: Date.now() });
    return res.json({ ok: true, repeatLimit: result.repeatLimit });
  });

  app.put('/api/admin/bots', requireAdmin, async (req, res) => {
    if (!canManageBots(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة البوتات' });
    const bots = req.body?.bots;
    if (!bots || typeof bots !== 'object' || Array.isArray(bots)) {
      return res.status(400).json({ error: 'إعدادات البوتات غير صالحة' });
    }

    const result = await withChatPersistenceTransaction(async () => {
      const previous = db.botSettings;
      const current = normalizedBotSettings(previous);
      const next = {
        ...current,
        ...bots,
        antiSpam: { ...current.antiSpam, ...(bots.antiSpam && typeof bots.antiSpam === 'object' && !Array.isArray(bots.antiSpam) ? bots.antiSpam : {}) }
      };
      db.botSettings = normalizedBotSettings(next);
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

    if (result.error) return res.status(500).json({ error: 'تعذر حفظ إعدادات البوتات' });
    io.emit('bots-settings-updated', { at: Date.now() });
    return res.json({ ok: true, bots: result.bots });
  });
}

module.exports = { registerBotRoutes };
