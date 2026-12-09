'use strict';

const { recordNicknameChange } = require('./nickname-history');

function registerSelfProfileRoutes(app, dependencies) {
  const {
    requireAuth,
    cleanName,
    keyName,
    db,
    withChatPersistenceTransaction,
    saveAsync,
    profile,
    defaultStatus,
    isOwner,
    getUser,
    getGuest,
    getAvatarLikesRequired = () => 10,
    canChangeAvatar = user => isOwner(user) || Number(getUser(user.name)?.likes ?? getGuest(user.name)?.likes ?? 0) >= getAvatarLikesRequired(),
    canEditProfile = () => true,
    uploadImage,
    validateUploadedContent,
    removeUploadedFile,
    removePublicUploadIfUnreferenced,
    io,
    emitState,
    logger = console
  } = dependencies;

  app.post('/api/ignore', requireAuth, async (req, res) => {
    const name = cleanName(req.body.name);
    if (!name || keyName(name) === keyName(req.user.name)) {
      return res.status(400).json({ error: 'اسم غير صحيح' });
    }

    const me = keyName(req.user.name);
    const other = keyName(name);
    const result = await withChatPersistenceTransaction(async () => {
      const previous = db.ignored;
      const next = { ...(db.ignored || {}) };
      const list = Array.isArray(next[me]) ? next[me].slice() : [];
      const index = list.findIndex(item => keyName(item) === other);
      if (index >= 0) list.splice(index, 1);
      else list.push(other);
      next[me] = list;
      db.ignored = next;

      try {
        await saveAsync();
        return { ignored: index < 0 };
      } catch (error) {
        if (previous === undefined) delete db.ignored;
        else db.ignored = previous;
        logger.error('Ignore-list save failed:', error.message);
        return { error };
      }
    });

    if (result.error) return res.status(500).json({ error: 'تعذر حفظ قائمة التجاهل' });
    return res.json({ ok: true, ignored: result.ignored });
  });

  app.post('/api/profile', requireAuth, async (req, res) => {
    const user = req.user;
    const current = profile(user.name);
    const updates = {};
    if ((req.body.displayName !== undefined || req.body.status !== undefined) && !canEditProfile(user)) {
      return res.status(403).json({ error: 'تغيير الاسم والحالة يتطلب عدد اللايكات المحدد من إدارة الموقع' });
    }

    if (req.body.displayName !== undefined) {
      const displayName = cleanName(req.body.displayName);
      if (!displayName) return res.status(400).json({ error: 'الاسم المزخرف لا يمكن أن يكون فارغاً' });
      updates.displayName = displayName;
    }
    if (req.body.status !== undefined) updates.status = String(req.body.status).slice(0, 100) || defaultStatus(user.name);
    if (req.body.bio !== undefined) updates.bio = String(req.body.bio).slice(0, 300);
    for (const field of ['nameColor', 'fontColor', 'bgColor']) {
      if (req.body[field] !== undefined) updates[field] = String(req.body[field]).slice(0, 20);
    }
    if (req.body.privateOpen !== undefined) updates.privateOpen = !!req.body.privateOpen;
    if (req.body.notificationsOpen !== undefined) updates.notificationsOpen = !!req.body.notificationsOpen;

    const committed = await withChatPersistenceTransaction(async () => {
      const previous = { ...current };
      if (updates.displayName !== undefined) recordNicknameChange(current, current.displayName || cleanName(user.name), updates.displayName);
      Object.assign(current, updates);
      try {
        await saveAsync();
        return true;
      } catch (error) {
        for (const key of Object.keys(current)) delete current[key];
        Object.assign(current, previous);
        logger.error('Profile update save failed:', error.message);
        return false;
      }
    });

    if (!committed) return res.status(500).json({ error: 'تعذر حفظ الملف الشخصي' });
    io.emit('profile-changed', {
      name: user.name,
      profile: current,
      displayName: current.displayName || cleanName(user.name)
    });
    emitState();
    return res.json({ ok: true, profile: current, displayName: current.displayName || cleanName(user.name) });
  });

  app.post('/api/profile/avatar', requireAuth, (req, res, next) => {
    if (!canChangeAvatar(req.user)) {
      return res.status(403).json({ error: `تغيير الصورة تفتح عند ${getAvatarLikesRequired()} إعجاب` });
    }
    return next();
  }, uploadImage.single('file'), validateUploadedContent('image'), async (req, res) => {
    if (!canChangeAvatar(req.user)) {
      removeUploadedFile(req.file);
      return res.status(403).json({ error: 'تغيير الصورة يفتح عند ${getAvatarLikesRequired()} إعجاب' });
    }
    if (!req.file || !req.file.mimetype.startsWith('image/')) {
      removeUploadedFile(req.file);
      return res.status(400).json({ error: 'اختر صورة' });
    }

    const result = await withChatPersistenceTransaction(async () => {
      const hadProfile = Object.prototype.hasOwnProperty.call(db.profiles, req.user.name);
      const current = profile(req.user.name);
      const previous = current.avatar;
      current.avatar = '/uploads/' + req.file.filename;
      try {
        await saveAsync();
        return { previous, avatar: current.avatar };
      } catch (error) {
        current.avatar = previous;
        if (!hadProfile) delete db.profiles[req.user.name];
        logger.error('Avatar save failed:', error.message);
        return { error };
      }
    });

    if (result.error) {
      removeUploadedFile(req.file);
      return res.status(500).json({ error: 'تعذر حفظ الصورة' });
    }
    if (result.previous?.startsWith('/uploads/')) removePublicUploadIfUnreferenced(result.previous);
    return res.json({ ok: true, avatar: result.avatar });
  });

  app.delete('/api/profile/avatar', requireAuth, async (req, res) => {
    if (isOwner(req.user)) return res.status(403).json({ error: 'حذف صورة صاحب الموقع محمي' });

    const result = await withChatPersistenceTransaction(async () => {
      const hadProfile = Object.prototype.hasOwnProperty.call(db.profiles, req.user.name);
      const current = profile(req.user.name);
      const previous = current.avatar;
      current.avatar = '';
      try {
        await saveAsync();
        return { previous };
      } catch (error) {
        current.avatar = previous;
        if (!hadProfile) delete db.profiles[req.user.name];
        logger.error('Avatar deletion save failed:', error.message);
        return { error };
      }
    });

    if (result.error) return res.status(500).json({ error: 'تعذر حفظ حذف الصورة' });
    if (result.previous?.startsWith('/uploads/')) removePublicUploadIfUnreferenced(result.previous);
    return res.json({ ok: true, avatar: '' });
  });
}

module.exports = { registerSelfProfileRoutes };
