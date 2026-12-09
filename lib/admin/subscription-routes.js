'use strict';

function canManageSubscriptions(user, isOwner, hasPermission) {
  return !!(user && (isOwner(user) || hasPermission(user, 'subscriptions_manage')));
}

function summarizeActiveSubscriptionDuplicates(records, now, keyName) {
  const accounts = new Map();
  for (const item of Array.isArray(records) ? records : []) {
    const accountKey = keyName(item?.name);
    if (!accountKey || item?.status !== 'active' || !(Number(item.expiresAt) > now)) continue;
    let group = accounts.get(accountKey);
    if (!group) { group = { name: String(item.name || ''), ids: [] }; accounts.set(accountKey, group); }
    group.ids.push(String(item.id || ''));
  }
  return [...accounts.values()].filter(group => group.ids.length > 1)
    .map(group => ({ name: group.name, count: group.ids.length, ids: group.ids }));
}

function selectActiveSubscriptionForCancellation(records, name, subscriptionId, now, keyName) {
  const accountKey = keyName(name);
  if (!accountKey) return { status: 'not-found' };
  const activeIndexes = [];
  for (let index = 0; index < (Array.isArray(records) ? records.length : 0); index++) {
    const item = records[index], expiresAt = Number(item?.expiresAt);
    if (keyName(item?.name) === accountKey && item.status === 'active' && Number.isFinite(expiresAt) && expiresAt > now) activeIndexes.push(index);
  }
  if (!activeIndexes.length) return { status: 'not-found' };
  const requestedId = String(subscriptionId || '').trim();
  if (!requestedId && activeIndexes.length !== 1) return { status: 'ambiguous' };
  const index = requestedId ? activeIndexes.find(candidate => String(records[candidate]?.id || '') === requestedId) : activeIndexes[0];
  if (index === undefined) return { status: 'not-found' };
  return { status: 'ok', index, subscription: records[index] };
}

function prepareSubscriptionGrant(records, name, now, keyName, crypto) {
  const subscriptions = Array.isArray(records) ? records.slice() : [];
  const accountKey = keyName(name);
  let index = subscriptions.findIndex(item => keyName(item?.name) === accountKey && item.status === 'active' && Number(item.expiresAt) > now);
  const wasActive = index >= 0;
  if (index < 0) {
    let newestAt = -Infinity;
    for (let i = 0; i < subscriptions.length; i++) {
      const item = subscriptions[i];
      if (keyName(item?.name) !== accountKey) continue;
      const updatedAt = Number(item.updatedAt || item.createdAt) || 0;
      if (updatedAt >= newestAt) { newestAt = updatedAt; index = i; }
    }
  }
  let subscription;
  if (index >= 0) {
    const existing = subscriptions[index] || {};
    subscription = { ...existing, history: Array.isArray(existing.history) ? existing.history.slice() : [] };
    subscriptions[index] = subscription;
  } else {
    subscription = { id: crypto.randomUUID(), name, createdAt: now, history: [] };
    subscriptions.push(subscription);
  }
  return { subscriptions, subscription, wasActive };
}

function registerSubscriptionRoutes(app, deps) {
  const {
    requireAdmin, requireAuth, isOwner, hasPermission, db, keyName, cleanName,
    getUser, isOwnerName, profile, withChatPersistenceTransaction, crypto,
    saveAsync, subscriptionAudit, logger = console
  } = deps;
  if (!app || !db || typeof requireAdmin !== 'function' || typeof requireAuth !== 'function' ||
      typeof isOwner !== 'function' || typeof hasPermission !== 'function' ||
      typeof keyName !== 'function' || typeof cleanName !== 'function' ||
      typeof getUser !== 'function' || typeof isOwnerName !== 'function' ||
      typeof profile !== 'function' || typeof withChatPersistenceTransaction !== 'function' ||
      !crypto || typeof crypto.randomUUID !== 'function' || typeof crypto.randomBytes !== 'function' ||
      typeof saveAsync !== 'function' || typeof subscriptionAudit !== 'function') {
    throw new TypeError('registerSubscriptionRoutes requires the application route and persistence dependencies');
  }
  const canManage = user => canManageSubscriptions(user, isOwner, hasPermission);

  app.get('/api/admin/subscriptions', requireAdmin, (req, res) => {
    requireAuth(req, res, () => {
      if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الاشتراكات' });
      res.set('Cache-Control', 'no-store');
      const now = Date.now(), subscriptions = Array.isArray(db.subscriptions) ? db.subscriptions : [];
      const plans = Array.isArray(db.subscriptionPlans) ? db.subscriptionPlans : [];
      const planById = new Map(plans.map(plan => [String(plan.id), plan]));
      const subscriptionRows = subscriptions.map(item => {
        const startsAt = Number(item.startsAt || item.createdAt || item.updatedAt || now);
        const expiresAt = Number(item.expiresAt) || 0;
        const plan = planById.get(String(item.planId || ''));
        const durationDays = Number.isSafeInteger(Number(item.durationDays)) && Number(item.durationDays) >= 0
          ? Number(item.durationDays)
          : (Number.isSafeInteger(Number(plan?.days)) ? Number(plan.days) : Math.max(0, Math.round((expiresAt - startsAt) / 86400000)));
        return {
          ...item,
          decoration: String(db.profiles?.[item.name]?.displayName || item.name || '').slice(0, 32),
          durationDays,
          remainingDays: item.status === 'active' && expiresAt > now ? Math.max(0, Math.ceil((expiresAt - now) / 86400000)) : 0
        };
      }).sort((a, b) => Number(b.updatedAt || b.createdAt) - Number(a.updatedAt || a.createdAt));
      res.json({
        plans,
        subscriptions: subscriptionRows,
        subscriptionDiagnostics: { duplicateActiveAccounts: summarizeActiveSubscriptionDuplicates(subscriptions, now, keyName) },
        users: Object.keys(db.users || {}).map(name => ({
          name, subscription: subscriptions.find(x => keyName(x.name) === keyName(name) && x.status === 'active' && Number(x.expiresAt) > now) || null
        }))
      });
    });
  });

  app.post('/api/admin/subscriptions/plans', requireAdmin, requireAuth, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الخطط' });
    const b = req.body || {}, name = String(b.name || '').trim().slice(0, 50), days = Number(b.days);
    if (name.length < 2 || !Number.isInteger(days) || days < 1 || days > 3650) {
      return res.status(400).json({ error: 'اسم الخطة ومدة صحيحة من يوم إلى 3650 يوماً مطلوبان' });
    }
    const id = String(b.id || '').trim() || ('plan_' + crypto.randomBytes(6).toString('hex'));
    const result = await withChatPersistenceTransaction(async () => {
      // Recheck authorization after waiting for the persistence lock.
      if (!canManage(req.user)) return { forbidden: true };
      const previousPlans = db.subscriptionPlans, previousAudit = db.adminAuditLogs;
      db.subscriptionPlans = (db.subscriptionPlans || []).map(x => ({ ...x }));
      let plan = db.subscriptionPlans.find(x => x.id === id);
      if (!plan) { plan = { id, createdAt: Date.now() }; db.subscriptionPlans.push(plan); }
      Object.assign(plan, {
        name, days, description: String(b.description || '').trim().slice(0, 180),
        priceLabel: String(b.priceLabel || '').trim().slice(0, 40),
        enabled: b.enabled !== false, grantsVip: b.grantsVip !== false, updatedAt: Date.now()
      });
      subscriptionAudit(req.user, 'حفظ خطة اشتراك', id, name + ' · ' + days + ' يوم');
      try { await saveAsync(); return { plan }; }
      catch (error) {
        if (previousPlans === undefined) delete db.subscriptionPlans; else db.subscriptionPlans = previousPlans;
        if (previousAudit === undefined) delete db.adminAuditLogs; else db.adminAuditLogs = previousAudit;
        logger.error('Subscription plan save failed:', error.message); return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الخطط' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ الخطة' });
    return res.json({ ok: true, plan: result.plan });
  });

  app.delete('/api/admin/subscriptions/plans/:id', requireAdmin, requireAuth, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الخطط' });
    const result = await withChatPersistenceTransaction(async () => {
      // Recheck authorization after waiting for the persistence lock.
      if (!canManage(req.user)) return { forbidden: true };
      const previousPlans = db.subscriptionPlans, previousAudit = db.adminAuditLogs, plan = (db.subscriptionPlans || []).find(x => x.id === req.params.id);
      if (!plan) return { missing: true };
      db.subscriptionPlans = (db.subscriptionPlans || []).filter(x => x.id !== req.params.id);
      subscriptionAudit(req.user, 'حذف خطة اشتراك', plan.id, plan.name);
      try { await saveAsync(); return { ok: true }; }
      catch (error) {
        if (previousPlans === undefined) delete db.subscriptionPlans; else db.subscriptionPlans = previousPlans;
        if (previousAudit === undefined) delete db.adminAuditLogs; else db.adminAuditLogs = previousAudit;
        logger.error('Subscription plan deletion failed:', error.message); return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الخطط' });
    if (result.missing) return res.status(404).json({ error: 'الخطة غير موجودة' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ حذف الخطة' });
    return res.json({ ok: true });
  });

  app.post('/api/admin/subscriptions/assign', requireAdmin, requireAuth, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية منح الاشتراكات' });
    const name = cleanName(req.body?.name || ''), user = getUser(name);
    if (!user) return res.status(404).json({ error: 'الحساب المسجل غير موجود' });
    if (isOwnerName(name)) return res.status(403).json({ error: 'حساب صاحب الموقع محمي' });
    const result = await withChatPersistenceTransaction(async () => {
      // Recheck authorization after waiting for the persistence lock.
      if (!canManage(req.user)) return { forbidden: true };
      const plan = (db.subscriptionPlans || []).find(x => x.id === String(req.body?.planId || '') && x.enabled !== false);
      if (!plan) return { missingPlan: true };
      const requestedDays = req.body?.days === undefined || req.body?.days === null || req.body?.days === ''
        ? plan.days : req.body.days;
      const days = Number(requestedDays);
      if (!Number.isInteger(days) || days < 1 || days > 3650) return { invalidDays: true };
      const previousSubscriptions = db.subscriptions, previousAudit = db.adminAuditLogs;
      const hadProfile = Object.prototype.hasOwnProperty.call(db.profiles, name), originalProfile = db.profiles[name], profileSnapshot = originalProfile ? { ...originalProfile } : null;
      const now = Date.now(), prepared = prepareSubscriptionGrant(previousSubscriptions, name, now, keyName, crypto);
      db.subscriptions = prepared.subscriptions;
      const sub = prepared.subscription, start = Math.max(now, Number(sub.expiresAt) || now);
      sub.planId = plan.id; sub.planName = plan.name; sub.startsAt = prepared.wasActive ? (sub.startsAt || now) : now;
      sub.expiresAt = start + days * 86400000; sub.durationDays = days; sub.status = 'active'; sub.updatedAt = now; sub.updatedBy = req.user.name;
      sub.history = Array.isArray(sub.history) ? sub.history : [];
      sub.history.unshift({ at: now, action: 'grant-or-renew', days, plan: plan.name, by: req.user.name }); sub.history = sub.history.slice(0, 100);
      const memberProfile = profile(name); sub.grantsVip = plan.grantsVip !== false;
      if (sub.grantsVip) {
        memberProfile.vipUntil = sub.expiresAt; memberProfile.vipSubscriptionId = sub.id;
        memberProfile.vipGrantedAt = now; memberProfile.vipGrantedBy = req.user.name;
      } else if (memberProfile.vipSubscriptionId === sub.id) {
        delete memberProfile.vipSubscriptionId; delete memberProfile.vipUntil; delete memberProfile.vipGrantedAt; delete memberProfile.vipGrantedBy;
      }
      subscriptionAudit(req.user, 'منح أو تجديد اشتراك', name, plan.name + ' · ' + days + ' يوم');
      try { await saveAsync(); return { subscription: sub }; }
      catch (error) {
        if (previousSubscriptions === undefined) delete db.subscriptions; else db.subscriptions = previousSubscriptions;
        if (hadProfile) db.profiles[name] = originalProfile; else delete db.profiles[name];
        if (originalProfile && profileSnapshot) { for (const key of Object.keys(originalProfile)) delete originalProfile[key]; Object.assign(originalProfile, profileSnapshot); }
        if (previousAudit === undefined) delete db.adminAuditLogs; else db.adminAuditLogs = previousAudit;
        logger.error('Subscription assignment failed:', error.message); return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية منح الاشتراكات' });
    if (result.missingPlan) return res.status(404).json({ error: 'خطة الاشتراك غير موجودة أو متوقفة' });
    if (result.invalidDays) return res.status(400).json({ error: 'مدة الاشتراك غير صحيحة' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ الاشتراك' });
    return res.json({ ok: true, subscription: result.subscription });
  });

  app.post('/api/admin/subscriptions/cancel', requireAdmin, requireAuth, async (req, res) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'ما عندك صلاحية إلغاء الاشتراكات' });
    const name = cleanName(req.body?.name || ''), subscriptionId = String(req.body?.subscriptionId || '').trim();
    if (isOwnerName(name)) return res.status(403).json({ error: 'حساب صاحب الموقع محمي' });
    const result = await withChatPersistenceTransaction(async () => {
      // Recheck authorization after waiting for the persistence lock.
      if (!canManage(req.user)) return { forbidden: true };
      const selection = selectActiveSubscriptionForCancellation(db.subscriptions, name, subscriptionId, Date.now(), keyName);
      if (selection.status === 'ambiguous') return { ambiguous: true };
      if (selection.status !== 'ok') return { missing: true };
      const previousSubscriptions = db.subscriptions, previousAudit = db.adminAuditLogs;
      const hadProfile = Object.prototype.hasOwnProperty.call(db.profiles, name), originalProfile = db.profiles[name], profileSnapshot = originalProfile ? { ...originalProfile } : null;
      db.subscriptions = (Array.isArray(previousSubscriptions) ? previousSubscriptions : []).map((x, index) => index === selection.index ? { ...x, history: Array.isArray(x.history) ? x.history.slice() : [] } : x);
      const sub = db.subscriptions[selection.index];
      sub.status = 'cancelled'; sub.expiresAt = Date.now(); sub.updatedAt = Date.now(); sub.updatedBy = req.user.name;
      sub.history = Array.isArray(sub.history) ? sub.history : [];
      sub.history.unshift({ at: Date.now(), action: 'cancel', by: req.user.name }); sub.history = sub.history.slice(0, 100);
      const memberProfile = profile(name);
      if (memberProfile.vipSubscriptionId === sub.id) {
        delete memberProfile.vipSubscriptionId; delete memberProfile.vipUntil; delete memberProfile.vipGrantedAt; delete memberProfile.vipGrantedBy;
      }
      subscriptionAudit(req.user, 'إلغاء اشتراك', name, sub.planName || '');
      try { await saveAsync(); return { ok: true }; }
      catch (error) {
        if (previousSubscriptions === undefined) delete db.subscriptions; else db.subscriptions = previousSubscriptions;
        if (hadProfile) db.profiles[name] = originalProfile; else delete db.profiles[name];
        if (originalProfile && profileSnapshot) { for (const key of Object.keys(originalProfile)) delete originalProfile[key]; Object.assign(originalProfile, profileSnapshot); }
        if (previousAudit === undefined) delete db.adminAuditLogs; else db.adminAuditLogs = previousAudit;
        logger.error('Subscription cancellation failed:', error.message); return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إلغاء الاشتراكات' });
    if (result.ambiguous) return res.status(409).json({ error: 'يوجد أكثر من اشتراك فعال؛ حدّد رقم الاشتراك المراد إلغاؤه' });
    if (result.missing) return res.status(404).json({ error: 'لا يوجد اشتراك فعال مطابق لهذا الحساب' });
    if (result.error) return res.status(500).json({ error: 'تعذر إلغاء الاشتراك' });
    return res.json({ ok: true });
  });
}

module.exports = { registerSubscriptionRoutes };
