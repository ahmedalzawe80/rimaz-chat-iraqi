'use strict';

// Personal banners remain separate from rank artwork and member decorations.
function registerPersonalBannerRoutes(app, dependencies) {
  const {
    requireAuth,
    hasPermission,
    uploadImage,
    validateUploadedContent,
    db,
    profile,
    withChatPersistenceTransaction,
    saveAsync,
    removeUploadedFile,
    removePublicUploadIfUnreferenced,
    io,
    emitState,
    cleanName,
    logger = console
  } = dependencies;

  app.post('/api/profile/banner', requireAuth, (req, res, next) => {
    if (!hasPermission(req.user, 'personal_banner')) {
      return res.status(403).json({ error: 'ما عندك صلاحية رفع البنر' });
    }
    return next();
  }, uploadImage.single('file'), validateUploadedContent('image'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'اختر صورة للبنر' });
    if (!hasPermission(req.user, 'personal_banner')) {
      removeUploadedFile(req.file);
      return res.status(403).json({ error: 'ما عندك صلاحية رفع البنر' });
    }

    const result = await withChatPersistenceTransaction(async () => {
      const hadProfile = Object.prototype.hasOwnProperty.call(db.profiles, req.user.name);
      const current = profile(req.user.name);
      const previous = current.banner;
      current.banner = '/uploads/' + req.file.filename;
      try {
        await saveAsync();
        return { previous, profile: current };
      } catch (error) {
        current.banner = previous;
        if (!hadProfile) delete db.profiles[req.user.name];
        logger.error('Profile banner save failed:', error.message);
        return { error };
      }
    });

    if (result.error) {
      removeUploadedFile(req.file);
      return res.status(500).json({ error: 'تعذر حفظ البنر' });
    }
    if (result.previous?.startsWith('/uploads/')) removePublicUploadIfUnreferenced(result.previous);
    io.emit('profile-changed', {
      name: req.user.name,
      profile: result.profile,
      displayName: result.profile.displayName || cleanName(req.user.name)
    });
    emitState();
    return res.json({ ok: true, banner: result.profile.banner });
  });

  app.delete('/api/profile/banner', requireAuth, async (req, res) => {
    if (!hasPermission(req.user, 'personal_banner')) {
      return res.status(403).json({ error: 'ما عندك صلاحية حذف البنر' });
    }

    const result = await withChatPersistenceTransaction(async () => {
      const hadProfile = Object.prototype.hasOwnProperty.call(db.profiles, req.user.name);
      const current = profile(req.user.name);
      const previous = current.banner;
      current.banner = '';
      try {
        await saveAsync();
        return { previous, profile: current };
      } catch (error) {
        current.banner = previous;
        if (!hadProfile) delete db.profiles[req.user.name];
        logger.error('Profile banner deletion failed:', error.message);
        return { error };
      }
    });

    if (result.error) return res.status(500).json({ error: 'تعذر حذف البنر' });
    if (result.previous?.startsWith('/uploads/')) removePublicUploadIfUnreferenced(result.previous);
    io.emit('profile-changed', {
      name: req.user.name,
      profile: result.profile,
      displayName: result.profile.displayName || cleanName(req.user.name)
    });
    emitState();
    return res.json({ ok: true, banner: '' });
  });
}

module.exports = { registerPersonalBannerRoutes };
