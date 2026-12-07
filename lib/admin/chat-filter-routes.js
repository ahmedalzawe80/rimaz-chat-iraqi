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

  app.delete('/api/admin/chat-filter', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'chat_filter_manage')) return res.status(403).json({ error: 'ما عندك صلاحية حذف إعدادات الفلتر' });
    const result = await withChatPersistenceTransaction(async () => {
      if (!hasPermission(req.user, 'chat_filter_manage')) return { forbidden: true };
      const previous = db.chatFilter;
      const current = previous && typeof previous === 'object' ? previous : {};
      db.chatFilter = { ...current, enabled: false, words: [], blockedWords: [], allowedWords: [], monitoredWords: [], monitorLog: Array.isArray(current.monitorLog) ? current.monitorLog.slice(-200) : [] };
      try { await saveAsync(); return { ok: true, filter: db.chatFilter }; }
      catch (error) { db.chatFilter = previous; logger.error('chat filter delete failed:', error); return { error }; }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية حذف إعدادات الفلتر' });
    if (result.error) return res.status(500).json({ error: 'تعذر حذف إعدادات الفلتر؛ بقيت الإعدادات السابقة محفوظة' });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, chatFilter: result.filter });
  });

  app.put('/api/admin/chat-filter', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'chat_filter_manage')) return res.status(403).json({ error: 'ما عندك صلاحية إدارة فلتر الكلمات' });
    const enabled = req.body?.enabled === true;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const has = key => Object.prototype.hasOwnProperty.call(body, key);
    if ((has('blockedWords') && !Array.isArray(body.blockedWords)) ||
        (!has('blockedWords') && has('words') && !Array.isArray(body.words)) ||
        (has('allowedWords') && !Array.isArray(body.allowedWords)) ||
        (has('monitoredWords') && !Array.isArray(body.monitoredWords))) {
      return res.status(400).json({ error: 'قوائم الفلتر يجب أن تكون قوائم نصية صحيحة' });
    }
    const blockedRaw = has('blockedWords') ? body.blockedWords : (Array.isArray(body.words) ? body.words : []);
    const allowedRaw = has('allowedWords') ? body.allowedWords : [];
    const monitoredRaw = has('monitoredWords') ? body.monitoredWords : [];
    if (blockedRaw.length > 200 || allowedRaw.length > 200 || monitoredRaw.length > 200) return res.status(400).json({ error: 'الحد الأعلى 200 عبارة لكل قائمة' });
    const normalizeList = value => {
      const result = [];
      const seen = new Set();
      for (const item of value) {
        if (typeof item !== 'string') return null;
        const normalized = item.trim().replace(/\s+/g, ' ');
        if (normalized.length > 60) return null;
        if (normalized && !seen.has(normalized)) { seen.add(normalized); result.push(normalized); }
      }
      return result;
    };
    const blockedWords = normalizeList(blockedRaw), allowedWords = normalizeList(allowedRaw), monitoredWords = normalizeList(monitoredRaw);
    if (!blockedWords || !allowedWords || !monitoredWords) return res.status(400).json({ error: 'كل عبارة يجب أن تكون نصاً لا يتجاوز 60 حرفاً' });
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
