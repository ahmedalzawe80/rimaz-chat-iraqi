'use strict';

function registerWelcomeMessageRoutes(app, dependencies) {
  const {
    requireAdmin,
    hasPermission,
    db,
    crypto,
    withChatPersistenceTransaction,
    saveAsync,
    logger = console
  } = dependencies;

  app.get('/api/admin/welcome-messages', requireAdmin, (req, res) => {
    if (!hasPermission(req.user, 'welcome_manage')) {
      return res.status(403).json({ error: 'ما عندك صلاحية عرض أو تعديل رسائل الترحيب' });
    }
    return res.json({ messages: db.welcomeMessages || [] });
  });

  app.put('/api/admin/welcome-messages', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'welcome_manage')) {
      return res.status(403).json({ error: 'ما عندك صلاحية تعديل رسائل الترحيب' });
    }

    try {
      if (!Array.isArray(req.body?.messages)) {
        return res.status(400).json({ error: 'قائمة رسائل الترحيب غير صالحة' });
      }
      const raw = req.body.messages;
      if (raw.length > 12) return res.status(400).json({ error: 'الحد الأعلى 12 رسالة ترحيب' });

      const messages = [];
      for (const item of raw) {
        const title = String(item?.title || '').trim().slice(0, 80);
        const text = String(item?.text || '').trim().slice(0, 1200);
        if (!title && !text) continue;
        if (!text) return res.status(400).json({ error: 'اكتب نص كل رسالة قبل الحفظ' });
        messages.push({
          id: String(item?.id || crypto.randomUUID()).slice(0, 80),
          title: title || 'الترحيب',
          text,
          enabled: item?.enabled !== false
        });
      }

      const result = await withChatPersistenceTransaction(async () => {
        const previous = db.welcomeMessages;
        db.welcomeMessages = messages;
        try {
          await saveAsync();
          return { ok: true };
        } catch (saveError) {
          db.welcomeMessages = previous;
          logger.error('Welcome messages save failed:', saveError);
          return { error: saveError };
        }
      });

      if (result.error) {
        return res.status(500).json({ error: 'تعذر حفظ الرسائل على التخزين. تحقق من صلاحية ومسار /data ثم أعد المحاولة.' });
      }
      return res.json({ ok: true, messages });
    } catch (error) {
      logger.error('Welcome messages update failed:', error);
      return res.status(500).json({ error: 'حدث خطأ أثناء معالجة رسائل الترحيب' });
    }
  });
}

module.exports = { registerWelcomeMessageRoutes };
