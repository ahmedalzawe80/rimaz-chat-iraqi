'use strict';

const {
  MAX_VIRTUAL_ACCOUNTS,
  validateVirtualAccountInput,
  normalizeVirtualAccounts
} = require('./virtual-account-policy');

function registerVirtualAccountRoutes(app, {
  requireAdmin, isOwner, hasPermission, db, crypto,
  withChatPersistenceTransaction, saveAsync, io, logger = console
}) {
  const canManage = user => isOwner(user) || hasPermission(user, 'virtual_accounts_manage');

  app.get('/api/admin/virtual-accounts', requireAdmin, (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, accounts: normalizeVirtualAccounts(db.virtualAccounts, db.rooms), rooms: (Array.isArray(db.rooms) ? db.rooms : []).map(room => ({ id: String(room.id), name: String(room.name || room.id) })) });
  });

  app.post('/api/admin/virtual-accounts', requireAdmin, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    const current = normalizeVirtualAccounts(db.virtualAccounts, db.rooms);
    if (current.length >= MAX_VIRTUAL_ACCOUNTS) return res.status(409).json({ error: 'وصلت إلى الحد الأعلى للحسابات الوهمية' });
    const checked = validateVirtualAccountInput(req.body, { rooms: db.rooms, existing: current });
    if (checked.error) return res.status(400).json({ error: checked.error });
    const now = Date.now();
    const account = { id: crypto.randomUUID(), ...checked.value, enabled: req.body.enabled === true, speechMode: 'manual', createdAt: now, updatedAt: now };
    const result = await withChatPersistenceTransaction(async () => {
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
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ الحساب الوهمي' });
    io.emit('virtual-accounts-updated', { at: Date.now() });
    return res.status(201).json({ ok: true, account: result.account });
  });

  app.patch('/api/admin/virtual-accounts/:id', requireAdmin, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    const current = normalizeVirtualAccounts(db.virtualAccounts, db.rooms);
    const index = current.findIndex(item => item.id === String(req.params.id || ''));
    if (index < 0) return res.status(404).json({ error: 'الحساب الوهمي غير موجود' });
    const previousAccount = current[index];
    const input = { ...previousAccount, ...(req.body || {}) };
    const checked = validateVirtualAccountInput(input, { rooms: db.rooms, existing: current, excludeId: previousAccount.id });
    if (checked.error) return res.status(400).json({ error: checked.error });
    const updated = { ...previousAccount, ...checked.value, enabled: req.body?.enabled === undefined ? previousAccount.enabled : req.body.enabled === true, updatedAt: Date.now(), speechMode: 'manual' };
    const next = current.slice(); next[index] = updated;
    const result = await withChatPersistenceTransaction(async () => {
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
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ تعديل الحساب الوهمي' });
    io.emit('virtual-accounts-updated', { at: Date.now() });
    return res.json({ ok: true, account: result.account });
  });

  app.delete('/api/admin/virtual-accounts/:id', requireAdmin, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الحسابات الوهمية' });
    const current = normalizeVirtualAccounts(db.virtualAccounts, db.rooms);
    const next = current.filter(item => item.id !== String(req.params.id || ''));
    if (next.length === current.length) return res.status(404).json({ error: 'الحساب الوهمي غير موجود' });
    const result = await withChatPersistenceTransaction(async () => {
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
    if (result.error) return res.status(500).json({ error: 'تعذر حذف الحساب الوهمي' });
    io.emit('virtual-accounts-updated', { at: Date.now() });
    return res.json({ ok: true });
  });
}

module.exports = { registerVirtualAccountRoutes };
