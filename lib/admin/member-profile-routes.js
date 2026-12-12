'use strict';

function registerAdminMemberProfileRoutes(app, dependencies) {
  const {
    requireAdmin,
    accountKey,
    keyName,
    getUser,
    getGuest,
    isOwnerName,
    isOwner,
    denyHigherRankTarget,
    higherRankTargetError,
    notifyOwnerProtectedAttempt,
    cleanName,
    profile,
    db,
    bcrypt,
    withChatPersistenceTransaction,
    saveAsync,
    io,
    hasPermission,
    level,
    emitState,
    removePublicUploadIfUnreferenced,
    uploadImage,
    validateUploadedContent,
    removeUploadedFile,
    defaultStatus,
    roleOf,
    sessions,
    socketUsers,
    socketBySession,
    env = process.env,
    logger = console
  } = dependencies;

  function mutationTargetGuard(actor, name, allowOwnerSelf = false) {
    const target = getUser(name) || getGuest(name);
    if (!target) return { missing: true };
    if (typeof higherRankTargetError === 'function' && higherRankTargetError(actor, name)) return { higherRank: true };
    if ((isOwnerName(name) || isOwner({ name, role: target.role })) &&
        !(allowOwnerSelf && isOwner(actor) && keyName(actor.name) === keyName(name))) return { protected: true };
    return null;
  }

  function captureMemberSessions(name) {
    const ids = new Set([
      ...[...sessions.entries()].filter(([, session]) => session?.type === 'member' && keyName(session.name) === keyName(name)).map(([sid]) => sid),
      ...[...socketUsers.entries()].filter(([, active]) => keyName(active?.name) === keyName(name)).map(([sid]) => sid)
    ]);
    return {
      ids: [...ids],
      sessions: [...ids].filter(sid => sessions.has(sid)).map(sid => [sid, sessions.get(sid)]),
      databaseSessions: [...ids].filter(sid => Object.prototype.hasOwnProperty.call(db.sessions || {}, sid)).map(sid => [sid, db.sessions[sid]])
    };
  }

  function revokeCapturedMemberSessions(snapshot) {
    for (const [sid] of snapshot.sessions) sessions.delete(sid);
    for (const [sid] of snapshot.databaseSessions) delete db.sessions[sid];
  }

  function restoreCapturedMemberSessions(snapshot) {
    for (const [sid, session] of snapshot.sessions) sessions.set(sid, session);
    if (snapshot.databaseSessions.length) {
      db.sessions = db.sessions || {};
      for (const [sid, session] of snapshot.databaseSessions) db.sessions[sid] = session;
    }
  }

  function disconnectCapturedMemberSessions(snapshot, reason) {
    for (const sid of snapshot.ids) {
      try {
        const socket = socketBySession(sid);
        if (!socket) continue;
        socket.emit('kicked', { global: true, banned: false, reason });
        socket.disconnect(true);
      } catch (error) {
        logger.error('Could not disconnect member session:', error.message);
      }
    }
  }

  app.patch('/api/admin/profile/:name', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'profile_edit')) return res.status(403).json({ error: 'ما عندك صلاحية تعديل ملفات الأعضاء' });
    const name = accountKey(req.params.name);
    const protectedTarget = getUser(name) || getGuest(name);
    if ((isOwnerName(name) || isOwner({ name, role: protectedTarget?.role })) && !isOwner(req.user)) {
      const action = req.body?.displayName !== undefined
        ? 'تغيير زخرفة اسمك'
        : (req.body?.nameColor !== undefined || req.body?.fontColor !== undefined || req.body?.bgColor !== undefined
          ? 'تغيير ألوان ملفك'
          : 'تعديل ملفك');
      notifyOwnerProtectedAttempt(req.user, action);
      return res.status(403).json({ error: 'ملف صاحب الموقع محمي من الإداريين' });
    }
    if (denyHigherRankTarget(req.user, name, res)) return;
    if (!getUser(name) && !getGuest(name)) return res.status(404).json({ error: 'العضو غير موجود' });

    const updates = {};
    if (req.body.displayName !== undefined) {
      const displayName = cleanName(req.body.displayName);
      if (!displayName) return res.status(400).json({ error: 'الزخرفة لا يمكن أن تكون فارغة' });
      updates.displayName = displayName;
    }
    for (const [field, label] of [['nameColor', 'لون الاسم'], ['fontColor', 'لون الخط'], ['bgColor', 'لون الخلفية']]) {
      if (req.body[field] === undefined) continue;
      const color = String(req.body[field] || '');
      if (!/^#[0-9a-fA-F]{6}$/.test(color)) return res.status(400).json({ error: label + ' غير صحيح' });
      updates[field] = color;
    }

    const result = await withChatPersistenceTransaction(async () => {
      if (!hasPermission(req.user, 'profile_edit')) return { forbidden: true };
      const guard = mutationTargetGuard(req.user, name, true); if (guard) return guard;
      const current = profile(name);
      const previous = { ...current };
      Object.assign(current, updates);
      try {
        await saveAsync();
        return { profile: current };
      } catch (error) {
        for (const key of Object.keys(current)) delete current[key];
        Object.assign(current, previous);
        logger.error('Admin profile update save failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'تغيّرت صلاحياتك قبل الحفظ؛ لم يتم تطبيق التعديل' });
    if (result.missing) return res.status(404).json({ error: 'العضو غير موجود' });
    if (result.higherRank) return res.status(403).json({ error: 'لا يمكنك تعديل ملف عضو رتبته أعلى منك' });
    if (result.protected) return res.status(403).json({ error: 'ملف صاحب الموقع محمي من الإداريين' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ تعديلات الملف الشخصي' });
    io.emit('profile-changed', {
      name,
      profile: result.profile,
      displayName: result.profile.displayName || cleanName(name)
    });
    return res.json({
      ok: true,
      profile: result.profile,
      displayName: result.profile.displayName || cleanName(name)
    });
  });

  app.patch('/api/admin/member-stats/:name', requireAdmin, async (req, res) => {
    const name = accountKey(req.params.name);
    if (denyHigherRankTarget(req.user, name, res)) return;
    const field = String(req.body.field || '');
    const value = Number(req.body.value);
    const user = getUser(name);
    const guest = getGuest(name);
    const target = user || guest;
    if (!target) return res.status(404).json({ error: 'العضو غير موجود' });
    if (isOwner({ name, role: target.role }) && !(isOwner(req.user) && keyName(req.user.name) === keyName(name))) {
      return res.status(403).json({ error: 'حساب صاحب الموقع محمي من تعديل البيانات' });
    }
    if (!Number.isInteger(value) || value < 0 || value > 1000000) {
      return res.status(400).json({ error: 'القيمة يجب أن تكون عدداً صحيحاً بين 0 و1000000' });
    }
    if (field !== 'likes' && field !== 'points') return res.status(400).json({ error: 'نوع القيمة غير معروف' });
    if (field === 'likes' && !hasPermission(req.user, 'grant_likes')) {
      return res.status(403).json({ error: 'ما عندك صلاحية تعديل اللايكات' });
    }
    if (field === 'points' && !hasPermission(req.user, 'member_points_manage')) {
      return res.status(403).json({ error: 'ما عندك صلاحية تعديل النقاط' });
    }

    const result = await withChatPersistenceTransaction(async () => {
      // Revalidate mutable authorization and target state after waiting for
      // the shared persistence queue.
      const permission = field === 'likes' ? 'grant_likes' : 'member_points_manage';
      if (!hasPermission(req.user, permission)) return { forbidden: true };
      const currentTarget = getUser(name) || getGuest(name);
      if (!currentTarget) return { missing: true };
      if (typeof higherRankTargetError === 'function' && higherRankTargetError(req.user, name)) return { higherRank: true };
      if (isOwner({ name, role: currentTarget.role }) &&
          !(isOwner(req.user) && keyName(req.user.name) === keyName(name))) {
        return { protected: true };
      }
      const previous = currentTarget[field];
      currentTarget[field] = value;
      try {
        await saveAsync();
        return { ok: true };
      } catch (error) {
        currentTarget[field] = previous;
        logger.error('Member stats save failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'تغيّرت صلاحياتك قبل الحفظ؛ لم يتم تطبيق التعديل' });
    if (result.missing) return res.status(404).json({ error: 'العضو غير موجود' });
    if (result.higherRank) return res.status(403).json({ error: 'لا يمكنك تعديل بيانات عضو رتبته أعلى منك' });
    if (result.protected) return res.status(403).json({ error: 'حساب صاحب الموقع محمي من تعديل البيانات' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ بيانات العضو' });
    if (field === 'likes') io.emit('likes-changed', { name, likes: value, level: level(value) });
    else io.emit('member-stats-changed', { name, points: value });
    emitState();
    return res.json({ ok: true, field, [field]: value });
  });


  app.post('/api/admin/member-banner/:name', requireAdmin, (req, res, next) => {
    if (!hasPermission(req.user, 'member_banner_manage')) return res.status(403).json({ error: 'ما عندك صلاحية إدارة بنر الأعضاء' });
    return next();
  }, uploadImage.single('file'), validateUploadedContent('image'), async (req, res) => {
    if (!hasPermission(req.user, 'member_banner_manage')) { if (req.file) removeUploadedFile(req.file); return res.status(403).json({ error: 'ما عندك صلاحية إدارة بنر الأعضاء' }); }
    if (!req.file) return res.status(400).json({ error: 'اختر صورة للبنر' });
    const name = accountKey(req.params.name), target = getUser(name) || getGuest(name);
    if (!name || !target) { removeUploadedFile(req.file); return res.status(404).json({ error: 'العضو غير موجود' }); }
    if (isOwnerName(name) || roleOf({ name, role: target.role }) === 'owner' || isOwner({ name, role: target.role })) {
      removeUploadedFile(req.file);
      if (!isOwner(req.user)) notifyOwnerProtectedAttempt(req.user, 'تغيير بنر صاحب الموقع');
      return res.status(403).json({ error: 'بنر صاحب الموقع محمي' });
    }
    if (denyHigherRankTarget(req.user, name, res)) { removeUploadedFile(req.file); return; }
    const result = await withChatPersistenceTransaction(async () => {
      if (!hasPermission(req.user, 'member_banner_manage')) return { forbidden: true };
      const guard = mutationTargetGuard(req.user, name); if (guard) return guard;
      const hadProfile = Object.prototype.hasOwnProperty.call(dbProfiles(), name), current = profile(name), previous = current.banner || '';
      current.banner = '/uploads/' + req.file.filename;
      try { await saveAsync(); return { previous, profile: current }; }
      catch (error) { if (hadProfile) current.banner = previous; else delete dbProfiles()[name]; logger.error('Admin member banner save failed:', error.message); return { error }; }
    });
    if (result.forbidden || result.missing || result.higherRank || result.protected) { removeUploadedFile(req.file); if (result.forbidden) return res.status(403).json({ error: 'تغيّرت صلاحياتك قبل الحفظ' }); if (result.missing) return res.status(404).json({ error: 'العضو غير موجود' }); return res.status(403).json({ error: 'لا يمكنك تعديل بنر عضو رتبته أعلى منك أو حساب صاحب الموقع' }); }
    if (result.error) { removeUploadedFile(req.file); return res.status(500).json({ error: 'تعذر حفظ بنر العضو' }); }
    if (result.previous.startsWith('/uploads/')) removePublicUploadIfUnreferenced(result.previous);
    io.emit('profile-changed', { name, profile: result.profile, displayName: result.profile.displayName || cleanName(name) });
    return res.json({ ok: true, name, banner: result.profile.banner });
  });

  app.delete('/api/admin/member-banner/:name', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'member_banner_manage')) return res.status(403).json({ error: 'ما عندك صلاحية إدارة بنر الأعضاء' });
    const name = accountKey(req.params.name), target = getUser(name) || getGuest(name);
    if (!name || !target) return res.status(404).json({ error: 'العضو غير موجود' });
    if (isOwnerName(name) || roleOf({ name, role: target.role }) === 'owner' || isOwner({ name, role: target.role })) {
      if (!isOwner(req.user)) notifyOwnerProtectedAttempt(req.user, 'حذف بنر صاحب الموقع');
      return res.status(403).json({ error: 'بنر صاحب الموقع محمي' });
    }
    if (denyHigherRankTarget(req.user, name, res)) return;
    const result = await withChatPersistenceTransaction(async () => {
      if (!hasPermission(req.user, 'member_banner_manage')) return { forbidden: true };
      const guard = mutationTargetGuard(req.user, name); if (guard) return guard;
      const hadProfile = Object.prototype.hasOwnProperty.call(dbProfiles(), name), current = profile(name), previous = current.banner || '';
      current.banner = '';
      try { await saveAsync(); return { previous, profile: current }; }
      catch (error) { if (hadProfile) current.banner = previous; else delete dbProfiles()[name]; logger.error('Admin member banner deletion failed:', error.message); return { error }; }
    });
    if (result.forbidden) return res.status(403).json({ error: 'تغيّرت صلاحياتك قبل الحفظ' });
    if (result.missing) return res.status(404).json({ error: 'العضو غير موجود' });
    if (result.higherRank || result.protected) return res.status(403).json({ error: 'لا يمكنك حذف بنر عضو رتبته أعلى منك أو حساب صاحب الموقع' });
    if (result.error) return res.status(500).json({ error: 'تعذر حذف بنر العضو' });
    if (result.previous.startsWith('/uploads/')) removePublicUploadIfUnreferenced(result.previous);
    io.emit('profile-changed', { name, profile: result.profile, displayName: result.profile.displayName || cleanName(name) });
    return res.json({ ok: true, name, banner: '' });
  });

  app.delete('/api/admin/avatar/:name', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'avatar_delete')) return res.status(403).json({ error: 'ما عندك صلاحية حذف الصور' });
    const name = accountKey(req.params.name);
    const target = getUser(name) || getGuest(name);
    const ownerNames = new Set(['owner', keyName(env.OWNER_NAME || 'owner')]);
    if ((ownerNames.has(keyName(name)) || isOwnerName(name) || isOwner({ name, role: target?.role })) && !isOwner(req.user)) {
      notifyOwnerProtectedAttempt(req.user, 'حذف صورتك الشخصية');
      return res.status(403).json({ error: 'صورة صاحب الموقع محمية من الإداريين' });
    }
    if (denyHigherRankTarget(req.user, name, res)) return;
    if (!target) return res.status(404).json({ error: 'العضو غير موجود' });

    const result = await withChatPersistenceTransaction(async () => {
      const guard = mutationTargetGuard(req.user, name, true); if (guard) return guard;
      const current = profile(name);
      const previous = current.avatar || '';
      current.avatar = '';
      try {
        await saveAsync();
        return { previous, profile: current };
      } catch (error) {
        current.avatar = previous;
        logger.error('Admin avatar deletion save failed:', error.message);
        return { error };
      }
    });
    if (result.missing) return res.status(404).json({ error: 'العضو غير موجود' });
    if (result.higherRank || result.protected) return res.status(403).json({ error: 'لا يمكنك حذف صورة عضو رتبته أعلى منك أو حساب صاحب الموقع' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ حذف الصورة' });
    if (result.previous.startsWith('/uploads/')) removePublicUploadIfUnreferenced(result.previous);
    io.emit('profile-changed', { name, profile: result.profile });
    return res.json({ ok: true });
  });

  app.post('/api/admin/profile/status', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'member_status_manage')) return res.status(403).json({ error: 'ما عندك صلاحية إدارة حالات الأعضاء' });
    const name = accountKey(cleanName(req.body?.name));
    const target = getUser(name) || getGuest(name);
    if (!name || !target) return res.status(404).json({ error: 'العضو غير موجود' });
    if (isOwnerName(name) || roleOf({ name, role: target.role }) === 'owner') {
      if (!isOwner(req.user)) notifyOwnerProtectedAttempt(req.user, 'تغيير حالتك الشخصية');
      return res.status(403).json({ error: 'حالة صاحب الموقع محمية' });
    }
    if (denyHigherRankTarget(req.user, name, res)) return;
    const status = String(req.body?.status || '').trim().slice(0, 100);
    const result = await withChatPersistenceTransaction(async () => {
      if (!hasPermission(req.user, 'member_status_manage')) return { forbidden: true };
      const guard = mutationTargetGuard(req.user, name); if (guard) return guard;
      const hadProfile = Object.prototype.hasOwnProperty.call(dbProfiles(), name);
      const current = profile(name);
      const previous = { ...current };
      current.status = status || defaultStatus(name);
      current.statusUpdatedAt = Date.now();
      current.statusUpdatedBy = String(req.user?.name || '').slice(0, 32);
      try {
        await saveAsync();
        return { profile: current };
      } catch (error) {
        if (hadProfile) {
          for (const key of Object.keys(current)) delete current[key];
          Object.assign(current, previous);
        } else {
          delete dbProfiles()[name];
        }
        logger.error('Admin profile status save failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'تغيّرت صلاحياتك قبل الحفظ' });
    if (result.missing) return res.status(404).json({ error: 'العضو غير موجود' });
    if (result.higherRank || result.protected) return res.status(403).json({ error: 'لا يمكنك تغيير حالة عضو رتبته أعلى منك أو حساب صاحب الموقع' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ الحالة' });
    io.emit('profile-changed', {
      name,
      profile: result.profile,
      displayName: result.profile.displayName || cleanName(name)
    });
    return res.json({ ok: true, name, status: result.profile.status });
  });

  app.patch('/api/admin/member-preferences/:name', requireAdmin, async (req, res) => {
    const body = req.body || {};
    const fields = [];
    if (body.privateOpen !== undefined) fields.push(['privateOpen', 'private_chat_manage']);
    if (body.notificationsOpen !== undefined) fields.push(['notificationsOpen', 'member_notifications_manage']);
    if (!fields.length || Object.keys(body).some(key => !['privateOpen', 'notificationsOpen'].includes(key))) return res.status(400).json({ error: 'حدد إعداداً صحيحاً للعضو' });
    for (const [field, permission] of fields) {
      if (typeof body[field] !== 'boolean') return res.status(400).json({ error: 'قيمة الإعداد غير صحيحة' });
      if (!hasPermission(req.user, permission)) return res.status(403).json({ error: 'ما عندك صلاحية تعديل هذا الإعداد' });
    }
    const name = accountKey(req.params.name);
    const target = getUser(name) || getGuest(name);
    if (!name || !target) return res.status(404).json({ error: 'العضو غير موجود' });
    if (isOwnerName(name) || roleOf({ name, role: target.role }) === 'owner') { if (!isOwner(req.user)) notifyOwnerProtectedAttempt(req.user, 'تغيير إعدادات خصوصيتك'); return res.status(403).json({ error: 'إعدادات صاحب الموقع محمية' }); }
    if (denyHigherRankTarget(req.user, name, res)) return;
    const result = await withChatPersistenceTransaction(async () => {
      for (const [, permission] of fields) if (!hasPermission(req.user, permission)) return { forbidden: true };
      const guard = mutationTargetGuard(req.user, name); if (guard) return guard;
      const current = profile(name); const previous = { ...current };
      for (const [field] of fields) current[field] = body[field];
      try { await saveAsync(); return { profile: current }; }
      catch (error) { for (const key of Object.keys(current)) delete current[key]; Object.assign(current, previous); logger.error('Admin member preference save failed:', error.message); return { error }; }
    });
    if (result.forbidden) return res.status(403).json({ error: 'تغيّرت صلاحياتك قبل الحفظ' });
    if (result.missing) return res.status(404).json({ error: 'العضو غير موجود' });
    if (result.higherRank || result.protected) return res.status(403).json({ error: 'لا يمكنك تعديل إعدادات عضو رتبته أعلى منك أو حساب صاحب الموقع' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ إعدادات العضو' });
    io.emit('profile-changed', { name, profile: result.profile, displayName: result.profile.displayName || cleanName(name) });
    emitState(); return res.json({ ok: true, name, profile: result.profile });
  });

  app.patch('/api/admin/member-account/:name', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'member_account_lock')) return res.status(403).json({ error: 'ما عندك صلاحية قفل وفتح حسابات الأعضاء' });
    const name = accountKey(req.params.name);
    const target = getUser(name);
    if (!name || !target) return res.status(404).json({ error: 'الحساب المسجل غير موجود' });
    if (isOwnerName(name) || roleOf({ name, role: target.role }) === 'owner') {
      if (!isOwner(req.user)) notifyOwnerProtectedAttempt(req.user, 'قفل حساب صاحب الموقع');
      return res.status(403).json({ error: 'حساب صاحب الموقع محمي ولا يمكن قفله' });
    }
    if (denyHigherRankTarget(req.user, name, res)) return;
    if (typeof req.body?.locked !== 'boolean') return res.status(400).json({ error: 'حدد حالة الحساب بشكل صحيح' });

    const locked = req.body.locked === true;
    const result = await withChatPersistenceTransaction(async () => {
      if (!hasPermission(req.user, 'member_account_lock')) return { forbidden: true };
      const guard = mutationTargetGuard(req.user, name); if (guard) return guard;
      const hadLock = Object.prototype.hasOwnProperty.call(target, 'adminLocked');
      const previousLock = target.adminLocked;
      const sessionSnapshot = locked ? captureMemberSessions(name) : null;
      target.adminLocked = locked;
      if (sessionSnapshot) revokeCapturedMemberSessions(sessionSnapshot);
      try {
        await saveAsync();
        return { sessionSnapshot };
      } catch (error) {
        if (hadLock) target.adminLocked = previousLock;
        else delete target.adminLocked;
        if (sessionSnapshot) restoreCapturedMemberSessions(sessionSnapshot);
        logger.error('Member account lock save failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'تغيّرت صلاحياتك قبل الحفظ' });
    if (result.missing) return res.status(404).json({ error: 'الحساب المسجل غير موجود' });
    if (result.higherRank || result.protected) return res.status(403).json({ error: 'لا يمكنك قفل حساب عضو رتبته أعلى منك أو حساب صاحب الموقع' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ حالة الحساب؛ لم يتم تنفيذ الإجراء' });
    if (locked) disconnectCapturedMemberSessions(result.sessionSnapshot, 'account-locked');
    io.emit('member-account-lock-changed', { name, locked });
    emitState();
    return res.json({ ok: true, name, locked, revokedSessions: result.sessionSnapshot?.ids.length || 0 });
  });

  app.patch('/api/admin/member-password/:name', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'member_password_reset')) return res.status(403).json({ error: 'ما عندك صلاحية تغيير كلمات مرور الأعضاء' });
    const name = accountKey(req.params.name);
    const target = getUser(name);
    if (!name || !target) return res.status(404).json({ error: 'الحساب المسجل غير موجود' });
    if (isOwnerName(name) || roleOf({ name, role: target.role }) === 'owner') {
      if (!isOwner(req.user)) notifyOwnerProtectedAttempt(req.user, 'تغيير كلمة مرور صاحب الموقع');
      return res.status(403).json({ error: 'كلمة مرور صاحب الموقع محمية' });
    }
    if (denyHigherRankTarget(req.user, name, res)) return;
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const passwordBytes = Buffer.byteLength(newPassword, 'utf8');
    if (passwordBytes < 8 || passwordBytes > 72) return res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون بين 8 و72 بايت' });

    let passwordHash;
    try { passwordHash = await bcrypt.hash(newPassword, 12); }
    catch (error) {
      logger.error('Member password hashing failed:', error.message);
      return res.status(500).json({ error: 'تعذر تجهيز كلمة المرور الجديدة' });
    }

    const result = await withChatPersistenceTransaction(async () => {
      if (!hasPermission(req.user, 'member_password_reset')) return { forbidden: true };
      const guard = mutationTargetGuard(req.user, name); if (guard) return guard;
      const previousHash = target.hash;
      const hadChangedAt = Object.prototype.hasOwnProperty.call(target, 'passwordChangedAt');
      const previousChangedAt = target.passwordChangedAt;
      const sessionSnapshot = captureMemberSessions(name);
      target.hash = passwordHash;
      target.passwordChangedAt = Math.max(Date.now(), Number(previousChangedAt || 0) + 1);
      revokeCapturedMemberSessions(sessionSnapshot);
      try {
        await saveAsync();
        return { sessionSnapshot };
      } catch (error) {
        target.hash = previousHash;
        if (hadChangedAt) target.passwordChangedAt = previousChangedAt;
        else delete target.passwordChangedAt;
        restoreCapturedMemberSessions(sessionSnapshot);
        logger.error('Member password reset save failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'تغيّرت صلاحياتك قبل الحفظ' });
    if (result.missing) return res.status(404).json({ error: 'الحساب المسجل غير موجود' });
    if (result.higherRank || result.protected) return res.status(403).json({ error: 'لا يمكنك تغيير كلمة مرور عضو رتبته أعلى منك أو حساب صاحب الموقع' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ كلمة المرور؛ لم يتم تغييرها' });
    disconnectCapturedMemberSessions(result.sessionSnapshot, 'password-reset');
    io.emit('member-password-reset', { name });
    emitState();
    return res.json({ ok: true, name, revokedSessions: result.sessionSnapshot.ids.length });
  });

  app.post('/api/admin/member-reconnect/:name', requireAdmin, async (req, res) => {
    if (!hasPermission(req.user, 'member_reconnect')) return res.status(403).json({ error: 'ما عندك صلاحية إعادة اتصال الأعضاء' });
    const name = accountKey(req.params.name);
    const target = getUser(name) || getGuest(name);
    if (!name || !target) return res.status(404).json({ error: 'العضو غير موجود' });
    if (isOwnerName(name) || roleOf({ name, role: target.role }) === 'owner') {
      if (!isOwner(req.user)) notifyOwnerProtectedAttempt(req.user, 'إعادة اتصال حساب صاحب الموقع');
      return res.status(403).json({ error: 'حساب صاحب الموقع محمي' });
    }
    if (denyHigherRankTarget(req.user, name, res)) return;
    const sockets = [...socketUsers.entries()]
      .filter(([, active]) => keyName(active?.name) === keyName(name))
      .map(([sid]) => socketBySession(sid))
      .filter(socket => socket?.connected);
    if (!sockets.length) return res.status(409).json({ error: 'العضو غير متصل حالياً؛ حدّث القائمة وجرب مرة ثانية' });
    for (const socket of sockets) socket.emit('admin-force-reconnect', { requestedAt: Date.now() });
    return res.json({ ok: true, name, requested: sockets.length });
  });

  app.post('/api/admin/reconnect-all', requireAdmin, (req, res) => {
    if (!isOwner(req.user)) return res.status(403).json({ error: 'هذا الإجراء متاح لصاحب الموقع فقط' });
    const sockets = [...io.sockets.sockets.values()].filter(socket => socket?.connected);
    if (!sockets.length) return res.status(409).json({ error: 'لا توجد اتصالات نشطة لإعادة وصلها' });
    const requestedAt = Date.now();
    for (const socket of sockets) socket.emit('admin-force-reconnect', { requestedAt, scope: 'all' });
    return res.json({ ok: true, requested: sockets.length, requestedAt });
  });

  function dbProfiles() {
    return dependencies.db.profiles;
  }
}

module.exports = { registerAdminMemberProfileRoutes };
