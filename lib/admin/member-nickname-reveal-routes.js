'use strict';

function registerMemberNicknameRevealRoutes(app, dependencies = {}) {
  const {
    requireAdmin,
    hasPermission,
    isOwner,
    isOwnerName,
    denyHigherRankTarget,
    higherRankTargetError,
    keyName,
    db,
    withChatPersistenceTransaction,
    saveAsync,
    logger = console
  } = dependencies;

  if (!app || typeof app.get !== 'function' || typeof app.delete !== 'function' ||
      typeof requireAdmin !== 'function' ||
      typeof hasPermission !== 'function' ||
      typeof isOwner !== 'function' ||
      typeof isOwnerName !== 'function' ||
      typeof denyHigherRankTarget !== 'function' ||
      typeof higherRankTargetError !== 'function' ||
      typeof keyName !== 'function' ||
      !db || typeof db !== 'object' ||
      typeof withChatPersistenceTransaction !== 'function' ||
      typeof saveAsync !== 'function') {
    throw new TypeError('member nickname reveal route requires authorization and persistence dependencies');
  }

  async function persistRevealLog(actor, target, deviceCount, accountCount) {
    return withChatPersistenceTransaction(async () => {
      if (!isOwner(actor) && !hasPermission(actor, 'member_nicknames_view')) return { forbidden: true };
      const previous = db.memberNicknameRevealLogs;
      const current = Array.isArray(previous) ? previous : [];
      const entry = {
        at: Date.now(),
        actor: String(actor?.name || actor?.username || 'admin').trim().slice(0, 32),
        target: String(target || '').trim().slice(0, 32),
        deviceCount: Math.max(0, Number(deviceCount) || 0),
        accountCount: Math.max(0, Number(accountCount) || 0)
      };
      db.memberNicknameRevealLogs = [entry, ...current].slice(0, 500);
      try {
        await saveAsync();
        return { ok: true };
      } catch (error) {
        if (previous === undefined) delete db.memberNicknameRevealLogs;
        else db.memberNicknameRevealLogs = previous;
        logger.error('Member nickname reveal log save failed:', error.message);
        return { error };
      }
    });
  }

  app.get('/api/admin/member-nicknames/:name', requireAdmin, async (req, res) => {
    const actor = req.user;
    if (!isOwner(actor) && !hasPermission(actor, 'member_nicknames_view')) {
      return res.status(403).json({ error: 'ما عندك صلاحية كشف النكات' });
    }

    const requestedName = String(req.params?.name || '').trim().slice(0, 32);
    const targetKey = keyName(requestedName);
    if (!targetKey) return res.status(400).json({ error: 'اسم العضو مطلوب' });

    const targetName = [...Object.keys(db.users || {}), ...Object.keys(db.guests || {})]
      .find(name => keyName(name) === targetKey);
    if (!targetName) return res.status(404).json({ error: 'العضو غير موجود' });
    if (!isOwner(actor) && isOwnerName(targetName)) {
      return res.status(403).json({ error: 'حساب صاحب الموقع محمي' });
    }
    if (denyHigherRankTarget(actor, targetName, res)) return;

    const viewerIsOwner = isOwner(actor);
    const successfulEvents = (Array.isArray(db.loginHistory) ? db.loginHistory : [])
      .filter(event => event && event.status === 'success' &&
        (event.type === 'member' || event.type === 'guest') &&
        /^[a-f0-9]{64}$/i.test(String(event.deviceKeyHash || '')) &&
        (viewerIsOwner || !['hidden', 'ghost'].includes(String(event.mode || ''))));

    const deviceHashes = new Set(successfulEvents
      .filter(event => keyName(event.name) === targetKey)
      .map(event => String(event.deviceKeyHash).toLowerCase()));

    const notice = 'الربط يعتمد على معرّف عشوائي محفوظ في هذا المتصفح، وليس بصمة مادية للجهاز. قد يستخدم أكثر من شخص المتصفح نفسه، لذلك لا يثبت الربط هوية شخص واحد. قد يتغير عند مسح بيانات المتصفح أو استخدام متصفح آخر.';
    let responseBody;

    if (!deviceHashes.size) {
      responseBody = {
        target: targetName,
        deviceCount: 0,
        accountCount: 0,
        devices: [],
        accounts: [],
        notice,
        message: 'لا توجد بيانات ارتباط محفوظة لهذا الحساب بعد. ستظهر بعد تسجيل الدخول من هذا المتصفح.'
      };
    } else {
      const devices = [];
      const allAccounts = new Map();
      for (const hash of deviceHashes) {
        const grouped = new Map();
        for (const event of successfulEvents) {
          if (String(event.deviceKeyHash || '').toLowerCase() !== hash) continue;
          const name = String(event.name || '').trim().slice(0, 32);
          const accountKey = keyName(name);
          if (!accountKey) continue;
          if (!viewerIsOwner && (isOwnerName(name) || higherRankTargetError(actor, name))) continue;

          const at = Number(event.at) || 0;
          const current = grouped.get(accountKey) || {
            name,
            type: event.type === 'guest' ? 'guest' : 'member',
            lastSeenAt: 0,
            decoration: String(db.profiles?.[name]?.displayName || event.decoration || name).slice(0, 32)
          };
          current.lastSeenAt = Math.max(current.lastSeenAt, at);
          grouped.set(accountKey, current);
        }

        const accounts = [...grouped.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt);
        for (const account of accounts) {
          const accountKey = keyName(account.name);
          const total = allAccounts.get(accountKey) || { ...account, deviceMatches: 0 };
          total.lastSeenAt = Math.max(total.lastSeenAt, account.lastSeenAt);
          total.deviceMatches++;
          allAccounts.set(accountKey, total);
        }
        devices.push({
          number: devices.length + 1,
          accountCount: accounts.length,
          lastSeenAt: accounts.reduce((latest, account) => Math.max(latest, account.lastSeenAt), 0),
          accounts
        });
      }

      devices.sort((a, b) => b.lastSeenAt - a.lastSeenAt);
      devices.forEach((device, index) => { device.number = index + 1; });
      const accounts = [...allAccounts.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt);
      responseBody = {
        target: targetName,
        deviceCount: devices.length,
        accountCount: accounts.length,
        devices,
        accounts,
        notice
      };
    }

    const logged = await persistRevealLog(actor, targetName, responseBody.deviceCount, responseBody.accountCount);
    if (logged.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية كشف النكات' });
    if (logged.error) return res.status(500).json({ error: 'تعذر حفظ سجل كشف الأسماء؛ لم يتم عرض النتائج' });
    res.set('Cache-Control', 'no-store');
    return res.json(responseBody);
  });

  app.delete('/api/admin/member-nickname-reveal-log', requireAdmin, async (req, res) => {
    if (!isOwner(req.user) && !hasPermission(req.user, 'member_nicknames_log_clear')) {
      return res.status(403).json({ error: 'ما عندك صلاحية مسح سجل كشف الأسماء' });
    }

    const result = await withChatPersistenceTransaction(async () => {
      if (!isOwner(req.user) && !hasPermission(req.user, 'member_nicknames_log_clear')) return { forbidden: true };
      const previous = db.memberNicknameRevealLogs;
      const cleared = Array.isArray(previous) ? previous.length : 0;
      db.memberNicknameRevealLogs = [];
      try {
        await saveAsync();
        return { ok: true, cleared };
      } catch (error) {
        if (previous === undefined) delete db.memberNicknameRevealLogs;
        else db.memberNicknameRevealLogs = previous;
        logger.error('Member nickname reveal log clear failed:', error.message);
        return { error };
      }
    });

    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية مسح سجل كشف الأسماء' });
    if (result.error) return res.status(500).json({ error: 'تعذر مسح سجل كشف الأسماء؛ بقي السجل السابق محفوظاً' });
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, cleared: result.cleared });
  });
}

module.exports = { registerMemberNicknameRevealRoutes };
