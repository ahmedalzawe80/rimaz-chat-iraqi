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
    return res.json({ messages: db.welcomeMessages || [], dailyMessages: db.dailyMessages || [], dailyMessageIntervalMinutes: Math.max(1, Math.min(1440, Number(db.siteSettings?.dailyMessageIntervalMinutes) || 60)) });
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
      const dailyRaw = req.body.dailyMessages === undefined ? (db.dailyMessages || []) : req.body.dailyMessages;
      if (!Array.isArray(dailyRaw)) return res.status(400).json({ error: 'قائمة الرسائل اليومية غير صالحة' });
      if (dailyRaw.length > 20) return res.status(400).json({ error: 'الحد الأعلى 20 رسالة يومية' });
      const intervalRaw = req.body.dailyMessageIntervalMinutes === undefined
        ? Number(db.siteSettings?.dailyMessageIntervalMinutes) || 60
        : Number(req.body.dailyMessageIntervalMinutes);
      if (!Number.isInteger(intervalRaw) || intervalRaw < 1 || intervalRaw > 1440) {
        return res.status(400).json({ error: 'فاصل الرسائل اليومية يجب أن يكون بين دقيقة و1440 دقيقة' });
      }

      const messages = [];
      const dailyMessages = [];
      for (const item of dailyRaw) {
        const text = String(item?.text || '').trim().slice(0, 1200);
        if (!text) return res.status(400).json({ error: 'اكتب نص كل رسالة يومية قبل الحفظ' });
        dailyMessages.push({ id: String(item?.id || crypto.randomUUID()).slice(0, 80), title: String(item?.title || 'رسالة يومية').trim().slice(0, 80) || 'رسالة يومية', text, enabled: item?.enabled !== false });
      }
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
        const previousDaily = db.dailyMessages;
        const previousSettings = db.siteSettings;
        db.welcomeMessages = messages;
        db.dailyMessages = dailyMessages;
        db.siteSettings = { ...(previousSettings || {}), dailyMessageIntervalMinutes: intervalRaw };
        try {
          await saveAsync();
          return { ok: true };
        } catch (saveError) {
          if (previous === undefined) delete db.welcomeMessages; else db.welcomeMessages = previous;
          if (previousDaily === undefined) delete db.dailyMessages; else db.dailyMessages = previousDaily;
          if (previousSettings === undefined) delete db.siteSettings; else db.siteSettings = previousSettings;
          logger.error('Welcome and daily messages save failed:', saveError);
          return { error: saveError };
        }
      });

      if (result.error) {
        return res.status(500).json({ error: 'تعذر حفظ الرسائل على التخزين. تحقق من صلاحية ومسار /data ثم أعد المحاولة.' });
      }
      return res.json({ ok: true, messages, dailyMessages, dailyMessageIntervalMinutes: intervalRaw });
    } catch (error) {
      logger.error('Welcome messages update failed:', error);
      return res.status(500).json({ error: 'حدث خطأ أثناء معالجة رسائل الترحيب' });
    }
  });
}

module.exports = { registerWelcomeMessageRoutes };
