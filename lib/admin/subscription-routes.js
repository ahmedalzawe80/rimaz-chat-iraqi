'use strict';

const { hasSubscriptionRank } = require('./subscription-rank-migration');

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
    rankDefinition, allPermissionKeys = [], higherRankTargetError = () => false,
    io, emitMemberNotification, displayName = name => name, roleOf = () => 'member',
    isMemberNotificationsEnabled = () => false,
    saveAsync, subscriptionAudit, logger = console
  } = deps;
  if (!app || !db || typeof requireAdmin !== 'function' || typeof requireAuth !== 'function' ||
      typeof isOwner !== 'function' || typeof hasPermission !== 'function' ||
      typeof keyName !== 'function' || typeof cleanName !== 'function' ||
      typeof getUser !== 'function' || typeof isOwnerName !== 'function' ||
      typeof profile !== 'function' || typeof rankDefinition !== 'function' ||
      typeof withChatPersistenceTransaction !== 'function' ||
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
      const rankDefinitions = (Array.isArray(db.rankDefinitions) ? db.rankDefinitions : [])
        .filter(item => hasSubscriptionRank(db, item?.id) && rankDefinition(item?.id))
        .map(item => ({ id: item.id, name: item.name, level: item.level, icon: item.icon }));
      const rankById = new Map(rankDefinitions.map(item => [String(item.id), item]));
      const plans = (Array.isArray(db.subscriptionPlans) ? db.subscriptionPlans : []).map(plan => ({
        ...plan,
        rankName: rankById.get(String(plan.rankId || ''))?.name || (plan.legacyType === 'vip' ? 'VIP قديم — غير قابل للمنح' : 'خطة قديمة — غير قابلة للمنح')
      }));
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
          rankName: rankById.get(String(item.rankId || plan?.rankId || ''))?.name || (item.status === 'legacy-vip' ? 'VIP قديم' : '—'),
          decoration: String(db.profiles?.[item.name]?.displayName || item.name || '').slice(0, 32),
          durationDays,
          remainingDays: item.status === 'active' && expiresAt > now ? Math.max(0, Math.ceil((expiresAt - now) / 86400000)) : 0
        };
      }).sort((a, b) => Number(b.updatedAt || b.createdAt) - Number(a.updatedAt || a.createdAt));
      res.json({
        plans,
        rankDefinitions,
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
    const rankId = String(b.rankId || '').trim(), rank = hasSubscriptionRank(db, rankId) ? rankDefinition(rankId) : null;
    if (name.length < 2 || !Number.isInteger(days) || days < 1 || days > 3650 || !rank) {
      return res.status(400).json({ error: 'اسم الخطة والرتبة ومدة صحيحة من يوم إلى 3650 يوماً مطلوبة' });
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
        enabled: b.enabled !== false, rankId, updatedAt: Date.now()
      });
      delete plan.grantsVip;
      delete plan.legacyType;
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
    if (higherRankTargetError(req.user, name)) return res.status(403).json({ error: 'لا يمكنك منح اشتراك لعضو رتبته أعلى منك' });
    const result = await withChatPersistenceTransaction(async () => {
      // Recheck authorization after waiting for the persistence lock.
      if (!canManage(req.user)) return { forbidden: true };
      const currentUser = getUser(name);
      if (!currentUser) return { missingUser: true };
      if (isOwnerName(name) || isOwner({ name, role: currentUser.role })) return { protectedUser: true };
      const plan = (db.subscriptionPlans || []).find(x => x.id === String(req.body?.planId || '') && x.enabled !== false);
      if (!plan) return { missingPlan: true };
      const rank = hasSubscriptionRank(db, plan.rankId) ? rankDefinition(plan.rankId) : null;
      if (!rank) return { missingRank: true };
      if (higherRankTargetError(req.user, name)) return { higherRank: true };
      const actorPermissions = (Array.isArray(allPermissionKeys) ? allPermissionKeys : []).filter(permission => hasPermission(req.user, permission));
      if (!isOwner(req.user) && rank.permissions.some(permission => !actorPermissions.includes(permission))) return { rankForbidden: true };
      const requestedDays = req.body?.days === undefined || req.body?.days === null || req.body?.days === ''
        ? plan.days : req.body.days;
      const days = Number(requestedDays);
      if (!Number.isInteger(days) || days < 1 || days > 3650) return { invalidDays: true };
      const previousSubscriptions = db.subscriptions, previousAudit = db.adminAuditLogs, previousRankAudit = db.rankAudit;
      const hadProfile = Object.prototype.hasOwnProperty.call(db.profiles, name), originalProfile = db.profiles[name], profileSnapshot = originalProfile ? { ...originalProfile } : null;
      const hadNotificationsRoot = Object.prototype.hasOwnProperty.call(db, 'notifications');
      const hadMemberNotifications = Object.prototype.hasOwnProperty.call(db.notifications || {}, name);
      const previousNotifications = hadMemberNotifications ? db.notifications[name] : undefined;
      const now = Date.now(), prepared = prepareSubscriptionGrant(previousSubscriptions, name, now, keyName, crypto);
      const memberProfile = profile(name);
      const activeRank = memberProfile.rank && memberProfile.rank !== 'none' && (!memberProfile.rankUntil || Number(memberProfile.rankUntil) > now);
      if (activeRank && String(memberProfile.rankSubscriptionId || '') !== String(prepared.subscription.id || '')) return { rankConflict: true };
      db.subscriptions = prepared.subscriptions;
      const sub = prepared.subscription, start = Math.max(now, Number(sub.expiresAt) || now);
      sub.planId = plan.id; sub.planName = plan.name; sub.rankId = rank.id; sub.rankName = rank.name;
      sub.startsAt = prepared.wasActive ? (sub.startsAt || now) : now;
      sub.expiresAt = start + days * 86400000; sub.durationDays = days; sub.status = 'active'; sub.updatedAt = now; sub.updatedBy = req.user.name;
      delete sub.grantsVip;
      sub.history = Array.isArray(sub.history) ? sub.history : [];
      sub.history.unshift({ at: now, action: 'grant-or-renew', days, plan: plan.name, rankId: rank.id, by: req.user.name }); sub.history = sub.history.slice(0, 100);
      const grantedAt = now;
      memberProfile.rank = rank.id; memberProfile.rankSubscriptionId = sub.id;
      memberProfile.rankGrantedBy = cleanName(req.user.name); memberProfile.rankGrantedAt = grantedAt;
      memberProfile.rankGrantedName = rank.name; memberProfile.rankGrantedIcon = rank.icon || '★'; memberProfile.rankGrantedArt = rank.artUrl || ''; memberProfile.rankDurationDays = days;
      memberProfile.rankUntil = sub.expiresAt;
      db.rankAudit = Array.isArray(db.rankAudit) ? db.rankAudit.slice() : [];
      db.rankAudit.unshift({ id: crypto.randomUUID(), member: name, rank: rank.id, rankName: rank.name, by: cleanName(req.user.name), at: grantedAt, durationDays: days, until: sub.expiresAt, source: 'subscription', subscriptionId: sub.id });
      db.rankAudit = db.rankAudit.slice(0, 1000);
      const inboxItem = isMemberNotificationsEnabled(memberProfile) ? {
        id: crypto.randomUUID(), type: 'rank-granted', title: '🏅 تم منحك رتبة', from: req.user.name,
        text: 'لقد منحك ' + req.user.name + ' رتبة ' + rank.name + ' · لمدة ' + days + ' يوم',
        rank: rank.id, rankUntil: sub.expiresAt, at: grantedAt
      } : null;
      if (inboxItem) {
        db.notifications = db.notifications || {};
        db.notifications[name] = [inboxItem, ...(Array.isArray(db.notifications[name]) ? db.notifications[name] : [])].slice(0, 100);
      }
      subscriptionAudit(req.user, 'منح أو تجديد اشتراك رتبة', name, rank.name + ' · ' + days + ' يوم');
      try { await saveAsync(); return { subscription: sub, profile: memberProfile, inboxItem, rank }; }
      catch (error) {
        if (previousSubscriptions === undefined) delete db.subscriptions; else db.subscriptions = previousSubscriptions;
        if (hadProfile) db.profiles[name] = originalProfile; else delete db.profiles[name];
        if (originalProfile && profileSnapshot) { for (const key of Object.keys(originalProfile)) delete originalProfile[key]; Object.assign(originalProfile, profileSnapshot); }
        if (previousAudit === undefined) delete db.adminAuditLogs; else db.adminAuditLogs = previousAudit;
        if (previousRankAudit === undefined) delete db.rankAudit; else db.rankAudit = previousRankAudit;
        if (hadNotificationsRoot) { if (hadMemberNotifications) db.notifications[name] = previousNotifications; else delete db.notifications[name]; } else delete db.notifications;
        logger.error('Subscription assignment failed:', error.message); return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية منح الاشتراكات' });
    if (result.missingUser) return res.status(404).json({ error: 'الحساب المسجل غير موجود' });
    if (result.protectedUser) return res.status(403).json({ error: 'حساب صاحب الموقع محمي' });
    if (result.missingPlan) return res.status(404).json({ error: 'خطة الاشتراك غير موجودة أو متوقفة' });
    if (result.missingRank) return res.status(400).json({ error: 'الخطة لا ترتبط برتبة صالحة؛ حدّث الخطة أولاً' });
    if (result.rankForbidden) return res.status(403).json({ error: 'لا يمكنك منح رتبة تحتوي صلاحيات أعلى من صلاحياتك' });
    if (result.higherRank) return res.status(403).json({ error: 'لا يمكنك منح اشتراك لعضو رتبته أعلى منك' });
    if (result.rankConflict) return res.status(409).json({ error: 'العضو لديه رتبة فعالة مُنحت خارج الاشتراكات؛ أزلها أو انتظر انتهائها قبل منحه اشتراك رتبة' });
    if (result.invalidDays) return res.status(400).json({ error: 'مدة الاشتراك غير صحيحة' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ الاشتراك' });
    io?.emit('profile-changed', { name, profile: result.profile });
    if (result.inboxItem && typeof emitMemberNotification === 'function') emitMemberNotification(name, 'rank-granted', {
      id: result.inboxItem.id, name, rank: result.rank.id, rankName: result.rank.name,
      durationText: 'لمدة ' + result.subscription.durationDays + ' يوم',
      from: req.user.name, fromDisplayName: displayName(req.user.name),
      fromProfile: { ...profile(req.user.name) }, fromRole: roleOf(req.user), awardedAt: result.inboxItem.at
    });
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
      const previousSubscriptions = db.subscriptions, previousAudit = db.adminAuditLogs, previousRankAudit = db.rankAudit;
      const hadProfile = Object.prototype.hasOwnProperty.call(db.profiles, name), originalProfile = db.profiles[name], profileSnapshot = originalProfile ? { ...originalProfile } : null;
      db.subscriptions = (Array.isArray(previousSubscriptions) ? previousSubscriptions : []).map((x, index) => index === selection.index ? { ...x, history: Array.isArray(x.history) ? x.history.slice() : [] } : x);
      const sub = db.subscriptions[selection.index];
      sub.status = 'cancelled'; sub.expiresAt = Date.now(); sub.updatedAt = Date.now(); sub.updatedBy = req.user.name;
      sub.history = Array.isArray(sub.history) ? sub.history : [];
      sub.history.unshift({ at: Date.now(), action: 'cancel', by: req.user.name }); sub.history = sub.history.slice(0, 100);
      const memberProfile = profile(name);
      const rankChanged = String(memberProfile.rankSubscriptionId || '') === String(sub.id || '');
      if (rankChanged) {
        memberProfile.rank = 'none';
        delete memberProfile.rankSubscriptionId; delete memberProfile.rankUntil;
        delete memberProfile.rankGrantedBy; delete memberProfile.rankGrantedAt;
        memberProfile.rankGrantedName = 'بدون رتبة إضافية'; delete memberProfile.rankGrantedIcon; delete memberProfile.rankGrantedArt; memberProfile.rankDurationDays = 0;
        db.rankAudit = Array.isArray(db.rankAudit) ? db.rankAudit.slice() : [];
        db.rankAudit.unshift({ id: crypto.randomUUID(), member: name, rank: 'none', rankName: 'بدون رتبة إضافية', by: cleanName(req.user.name), at: Date.now(), durationDays: 0, until: null, source: 'subscription-cancel', subscriptionId: sub.id });
        db.rankAudit = db.rankAudit.slice(0, 1000);
      }
      subscriptionAudit(req.user, 'إلغاء اشتراك رتبة', name, sub.rankName || sub.planName || '');
      try { await saveAsync(); return { ok: true, profile: memberProfile, rankChanged }; }
      catch (error) {
        if (previousSubscriptions === undefined) delete db.subscriptions; else db.subscriptions = previousSubscriptions;
        if (hadProfile) db.profiles[name] = originalProfile; else delete db.profiles[name];
        if (originalProfile && profileSnapshot) { for (const key of Object.keys(originalProfile)) delete originalProfile[key]; Object.assign(originalProfile, profileSnapshot); }
        if (previousAudit === undefined) delete db.adminAuditLogs; else db.adminAuditLogs = previousAudit;
        if (previousRankAudit === undefined) delete db.rankAudit; else db.rankAudit = previousRankAudit;
        logger.error('Subscription cancellation failed:', error.message); return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إلغاء الاشتراكات' });
    if (result.ambiguous) return res.status(409).json({ error: 'يوجد أكثر من اشتراك فعال؛ حدّد رقم الاشتراك المراد إلغاؤه' });
    if (result.missing) return res.status(404).json({ error: 'لا يوجد اشتراك فعال مطابق لهذا الحساب' });
    if (result.error) return res.status(500).json({ error: 'تعذر إلغاء الاشتراك' });
    if (result.rankChanged) io?.emit('profile-changed', { name, profile: result.profile });
    return res.json({ ok: true, rankRemoved: !!result.rankChanged });
  });
}

module.exports = { registerSubscriptionRoutes };
