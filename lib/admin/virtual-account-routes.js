'use strict';

const {
  MAX_VIRTUAL_ACCOUNTS,
  validateVirtualAccountInput,
  normalizeVirtualAccounts,
  virtualAccountRankLabel
} = require('./virtual-account-policy');

function registerVirtualAccountRoutes(app, {
  requireAdmin, isOwner, hasPermission, db, crypto, getRankIds = () => [],
  withChatPersistenceTransaction, saveAsync, addMessage, blockedChatTerm = () => false, recordMonitoredChatTerms = async () => {}, now = Date.now, io,
  uploadImage, validateUploadedContent, removeUploadedFile, removePublicUploadIfUnreferenced, logger = console
}) {
  const canManage = user => isOwner(user) || hasPermission(user, 'virtual_accounts_manage');
  const rankIds = () => Array.isArray(getRankIds()) ? getRankIds() : [];

  app.get('/api/admin/virtual-accounts', requireAdmin, (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, accounts: normalizeVirtualAccounts(db.virtualAccounts, db.rooms, rankIds()), rooms: (Array.isArray(db.rooms) ? db.rooms : []).map(room => ({ id: String(room.id), name: String(room.name || room.id) })) });
  });

  app.post('/api/admin/virtual-accounts', requireAdmin, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    const result = await withChatPersistenceTransaction(async () => {
      if (!canManage(req.user)) return { forbidden: true };
      const current = normalizeVirtualAccounts(db.virtualAccounts, db.rooms, rankIds());
      if (current.length >= MAX_VIRTUAL_ACCOUNTS) return { limit: true };
      const checked = validateVirtualAccountInput(req.body, { rooms: db.rooms, existing: current, reservedNames: [...Object.keys(db.users || {}), ...Object.keys(db.guests || {})], rankIds: rankIds() });
      if (checked.error) return { invalid: checked.error };
      const timestamp = now();
      const account = { id: crypto.randomUUID(), ...checked.value, enabled: req.body.enabled === true, speechMode: 'manual', createdAt: timestamp, updatedAt: timestamp };
      const previous = db.virtualAccounts;
      db.virtualAccounts = [...current, account];
      try { await saveAsync(); return { account }; }
      catch (error) {
        if (previous === undefined) delete db.virtualAccounts;
        else db.virtualAccounts = previous;
        logger.error('Virtual account create failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    if (result.limit) return res.status(409).json({ error: 'وصلت إلى الحد الأعلى للحسابات الوهمية' });
    if (result.invalid) return res.status(400).json({ error: result.invalid });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ الحساب الوهمي' });
    io.emit('virtual-accounts-updated', { at: Date.now() });
    return res.status(201).json({ ok: true, account: result.account });
  });

  if (uploadImage && validateUploadedContent) {
    app.post('/api/admin/virtual-accounts/:id/image', requireAdmin, uploadImage.single('file'), validateUploadedContent('image'), async (req, res) => {
      if (!canManage(req.user)) {
        if (req.file) removeUploadedFile?.(req.file);
        return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
      }
      if (!req.file) return res.status(400).json({ error: 'اختر صورة للحساب الوهمي' });
      const image = '/uploads/' + req.file.filename;
      const result = await withChatPersistenceTransaction(async () => {
        if (!canManage(req.user)) return { forbidden: true };
        const current = normalizeVirtualAccounts(db.virtualAccounts, db.rooms, rankIds());
        const index = current.findIndex(item => item.id === String(req.params.id || ''));
        if (index < 0) return { missing: true };
        const previousImage = current[index].image;
        const next = current.slice();
        next[index] = { ...next[index], image, updatedAt: now() };
        const previous = db.virtualAccounts;
        db.virtualAccounts = next;
        try { await saveAsync(); return { previousImage }; }
        catch (error) {
          if (previous === undefined) delete db.virtualAccounts;
          else db.virtualAccounts = previous;
          logger.error('Virtual account image update failed:', error.message);
          return { error };
        }
      });
      if (result.forbidden || result.missing || result.error) {
        removeUploadedFile?.(req.file);
        if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
        if (result.missing) return res.status(404).json({ error: 'الحساب الوهمي غير موجود' });
        return res.status(500).json({ error: 'تعذر حفظ صورة الحساب الوهمي' });
      }
      if (result.previousImage && result.previousImage !== image) removePublicUploadIfUnreferenced?.(result.previousImage);
      io.emit('virtual-accounts-updated', { at: now() });
      return res.json({ ok: true, image });
    });
  }

  app.patch('/api/admin/virtual-accounts/:id', requireAdmin, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    const result = await withChatPersistenceTransaction(async () => {
      if (!canManage(req.user)) return { forbidden: true };
      const current = normalizeVirtualAccounts(db.virtualAccounts, db.rooms, rankIds());
      const index = current.findIndex(item => item.id === String(req.params.id || ''));
      if (index < 0) return { missing: true };
      const previousAccount = current[index];
      const input = { ...previousAccount, ...(req.body || {}) };
      const checked = validateVirtualAccountInput(input, { rooms: db.rooms, existing: current, excludeId: previousAccount.id, reservedNames: [...Object.keys(db.users || {}), ...Object.keys(db.guests || {})], rankIds: rankIds() });
      if (checked.error) return { invalid: checked.error };
      const updated = { ...previousAccount, ...checked.value, enabled: req.body?.enabled === undefined ? previousAccount.enabled : req.body.enabled === true, updatedAt: now(), speechMode: 'manual' };
      const next = current.slice(); next[index] = updated;
      const previous = db.virtualAccounts;
      db.virtualAccounts = next;
      try { await saveAsync(); return { account: updated }; }
      catch (error) {
        if (previous === undefined) delete db.virtualAccounts;
        else db.virtualAccounts = previous;
        logger.error('Virtual account update failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    if (result.missing) return res.status(404).json({ error: 'الحساب الوهمي غير موجود' });
    if (result.invalid) return res.status(400).json({ error: result.invalid });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ تعديل الحساب الوهمي' });
    io.emit('virtual-accounts-updated', { at: Date.now() });
    return res.json({ ok: true, account: result.account });
  });

  const lastSpeechAt = new Map();

  app.post('/api/admin/virtual-accounts/:id/speak', requireAdmin, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    const account = normalizeVirtualAccounts(db.virtualAccounts, db.rooms, rankIds()).find(item => item.id === String(req.params.id || ''));
    if (!account) return res.status(404).json({ error: 'الحساب الوهمي غير موجود' });
    if (!account.enabled || account.status === 'offline') return res.status(409).json({ error: 'فعّل الحساب واختر حالة متاحة أو مشغول أو بالخارج حتى يستطيع الكلام' });
    const text = String(req.body?.text || '').trim();
    if (!text || text.length > 500) return res.status(400).json({ error: 'اكتب رسالة بين حرف واحد و500 حرف' });
    if (blockedChatTerm(text)) return res.status(400).json({ error: 'الرسالة تحتوي كلمة يمنعها فلتر الدردشة' });
    const timestamp = now();
    const previousSpeechAt = lastSpeechAt.get(account.id) || 0;
    if (timestamp - previousSpeechAt < 10000) return res.status(429).json({ error: 'انتظر 10 ثوانٍ قبل إرسال رسالة أخرى من هذا الحساب' });
    // Reserve the cooldown before awaiting persistence so concurrent requests cannot both pass.
    lastSpeechAt.set(account.id, timestamp);
    const message = {
      id: crypto.randomUUID(), room: account.roomId, from: account.name,
      displayName: '🤖 ' + account.name + ' · حساب افتراضي', type: 'text', text, at: timestamp,
      role: 'virtual', virtualAccount: true, virtualAccountId: account.id,
      virtualAccountLabel: 'حساب افتراضي',
      profile: { displayName: account.name, nameColor: account.rankColor, avatar: account.image, rank: '', rankLabel: virtualAccountRankLabel(account.rankId, db.rankDefinitions), rankColor: account.rankColor }
    };
    try {
      await addMessage(message);
    } catch (error) {
      if (lastSpeechAt.get(account.id) === timestamp) {
        if (previousSpeechAt) lastSpeechAt.set(account.id, previousSpeechAt);
        else lastSpeechAt.delete(account.id);
      }
      logger.error('Virtual account speech failed:', error.message);
      return res.status(500).json({ error: 'تعذر إرسال رسالة الحساب الوهمي' });
    }
    try {
      await recordMonitoredChatTerms({ name: account.name }, account.roomId, text, 'virtual');
    } catch (error) {
      // Monitoring is auxiliary: it must not turn a successfully persisted message into a false failure.
      logger.error('Virtual account monitoring record failed:', error.message);
    }
    io.to(account.roomId).emit('message', message);
    return res.json({ ok: true, message });
  });

  app.delete('/api/admin/virtual-accounts/:id', requireAdmin, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    const result = await withChatPersistenceTransaction(async () => {
      if (!canManage(req.user)) return { forbidden: true };
      const current = normalizeVirtualAccounts(db.virtualAccounts, db.rooms, rankIds());
      const next = current.filter(item => item.id !== String(req.params.id || ''));
      if (next.length === current.length) return { missing: true };
      const previous = db.virtualAccounts;
      db.virtualAccounts = next;
      try { await saveAsync(); return { ok: true }; }
      catch (error) {
        if (previous === undefined) delete db.virtualAccounts;
        else db.virtualAccounts = previous;
        logger.error('Virtual account delete failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    if (result.missing) return res.status(404).json({ error: 'الحساب الوهمي غير موجود' });
    if (result.error) return res.status(500).json({ error: 'تعذر حذف الحساب الوهمي' });
    io.emit('virtual-accounts-updated', { at: Date.now() });
    return res.json({ ok: true });
  });
}

module.exports = { registerVirtualAccountRoutes };
