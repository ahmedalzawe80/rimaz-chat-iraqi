'use strict';

function registerChatFilterRoutes(app, dependencies = {}) {
  const {
    requireAdmin, hasPermission, db, withChatPersistenceTransaction,
    saveAsync, logger = console
  } = dependencies;
  if (!app || typeof app.put !== 'function' || typeof app.delete !== 'function' ||
      typeof requireAdmin !== 'function' || typeof hasPermission !== 'function' ||
      !db || typeof withChatPersistenceTransaction !== 'function' ||
      typeof saveAsync !== 'function') {
    throw new TypeError('Chat filter routes require admin authorization and persistence dependencies');
  }

  app.delete('/api/admin/chat-filter', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'chat_filter_manage')) return res.status(403).json({ error: 'ما عندك صلاحية حذف إعدادات الفلتر' });
    const result = await withChatPersistenceTransaction(async () => {
      if (!hasPermission(req.user, 'chat_filter_manage')) return { forbidden: true };
      const previous = db.chatFilter;
      const current = previous && typeof previous === 'object' ? previous : {};
      db.chatFilter = {
        ...current,
        enabled: false,
        words: [],
        blockedWords: [],
        allowedWords: [],
        monitoredWords: [],
        monitorLog: Array.isArray(current.monitorLog) ? current.monitorLog : []
      };
      try {
        await saveAsync();
        return { ok: true };
      } catch (error) {
        if (previous === undefined) delete db.chatFilter;
        else db.chatFilter = previous;
        logger.error('Chat filter rules clear failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية حذف إعدادات الفلتر' });
    if (result.error) return res.status(500).json({ error: 'تعذر حذف إعدادات الفلتر؛ بقيت الإعدادات السابقة محفوظة' });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, chatFilter: db.chatFilter });
  });

  app.delete('/api/admin/chat-filter/monitor-log', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'chat_filter_manage')) return res.status(403).json({ error: 'ما عندك صلاحية مسح سجل مراقبة الفلتر' });
    const result = await withChatPersistenceTransaction(async () => {
      if (!hasPermission(req.user, 'chat_filter_manage')) return { forbidden: true };
      const previous = db.chatFilter;
      const current = previous && typeof previous === 'object' ? previous : {};
      db.chatFilter = { ...current, monitorLog: [] };
      try {
        await saveAsync();
        return { ok: true };
      } catch (error) {
        db.chatFilter = previous;
        logger.error('Chat filter monitor log clear failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية مسح سجل مراقبة الفلتر' });
    if (result.error) return res.status(500).json({ error: 'تعذر مسح سجل المراقبة؛ بقي السجل السابق محفوظاً' });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, monitorLog: [] });
  });

  app.put('/api/admin/chat-filter', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'chat_filter_manage')) return res.status(403).json({ error: 'ما عندك صلاحية إدارة فلتر الكلمات' });
    const enabled = req.body?.enabled === true;
    const normalizeList = value => [...new Set((Array.isArray(value) ? value : [])
      .map(item => String(item || '').trim().replace(/\s+/g, ' ').slice(0, 60))
      .filter(Boolean))];
    const blockedRaw = Array.isArray(req.body?.blockedWords) ? req.body.blockedWords : (Array.isArray(req.body?.words) ? req.body.words : []);
    const allowedRaw = Array.isArray(req.body?.allowedWords) ? req.body.allowedWords : [];
    const monitoredRaw = Array.isArray(req.body?.monitoredWords) ? req.body.monitoredWords : [];
    if (blockedRaw.length > 200 || allowedRaw.length > 200 || monitoredRaw.length > 200) return res.status(400).json({ error: 'الحد الأعلى 200 عبارة لكل قائمة' });
    const blockedWords = normalizeList(blockedRaw), allowedWords = normalizeList(allowedRaw), monitoredWords = normalizeList(monitoredRaw);
    const result = await withChatPersistenceTransaction(async () => {
      if (!hasPermission(req.user, 'chat_filter_manage')) return { forbidden: true };
      const old = db.chatFilter;
      const previous = old && typeof old === 'object' ? old : {};
      db.chatFilter = {
        ...previous, enabled, words: blockedWords, blockedWords, allowedWords, monitoredWords,
        monitorLog: Array.isArray(previous.monitorLog) ? previous.monitorLog.slice(-200) : []
      };
      try {
        await saveAsync();
        return { filter: db.chatFilter };
      } catch (error) {
        db.chatFilter = old;
        logger.error('chat filter save failed:', error);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة فلتر الكلمات' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ إعدادات الفلتر' });
    return res.json({ ok: true, chatFilter: result.filter });
  });
}

module.exports = { registerChatFilterRoutes };
