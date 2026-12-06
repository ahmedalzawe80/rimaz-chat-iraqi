'use strict';

function registerMediaUploadRoute(app, dependencies = {}) {
  const {
    requireAuth,
    upload,
    validateUploadedContent,
    cleanName,
    siteModuleEnabled,
    globalBanned,
    requestClientIp,
    canMedia,
    canUsePrivateChat = () => true,
    privateMediaLikesRequired,
    canUploadWallMedia = () => true,
    wallMediaLikesRequired = 0,
    db,
    getUser,
    getGuest,
    profile,
    canMessageClosedPrivate,
    displayName,
    keyName,
    hasConnectedSessionForUser,
    fs,
    path,
    privateMediaDirectory,
    uploadDirectory,
    syncFileAndDirectory,
    syncDirectory,
    removeUploadedFile,
    removePrivateMediaIfUnreferenced,
    crypto,
    roleOf,
    vipActive,
    userLikes,
    withChatPersistenceTransaction,
    saveAsync,
    emitToUser,
    appendWallPost,
    io,
    logger = console,
    now = Date.now
  } = dependencies;

  const functions = {
    requireAuth, cleanName, siteModuleEnabled, globalBanned, requestClientIp,
    canMedia, canUsePrivateChat, canUploadWallMedia, getUser, getGuest, profile, canMessageClosedPrivate, displayName,
    keyName, hasConnectedSessionForUser, syncFileAndDirectory, syncDirectory,
    removeUploadedFile, removePrivateMediaIfUnreferenced, roleOf, vipActive,
    userLikes, withChatPersistenceTransaction, saveAsync, emitToUser,
    appendWallPost, now
  };
  for (const [name, value] of Object.entries(functions)) {
    if (typeof value !== 'function') throw new TypeError(name + ' must be a function');
  }
  if (!app || typeof app.post !== 'function') throw new TypeError('app.post is required');
  if (!upload || typeof upload.single !== 'function') throw new TypeError('upload.single is required');
  if (typeof validateUploadedContent !== 'function') throw new TypeError('validateUploadedContent must be a function');
  if (!db || typeof db !== 'object') throw new TypeError('db must be an object');
  if (!fs || typeof fs.renameSync !== 'function' || !path || typeof path.join !== 'function') {
    throw new TypeError('filesystem and path adapters are required');
  }
  if (typeof crypto?.randomUUID !== 'function') throw new TypeError('crypto.randomUUID is required');
  if (typeof uploadDirectory !== 'string' || !uploadDirectory) throw new TypeError('uploadDirectory is required');
  const getRequiredLikes = () => Number(typeof privateMediaLikesRequired === 'function' ? privateMediaLikesRequired() : privateMediaLikesRequired);
  if (!Number.isFinite(getRequiredLikes()) || getRequiredLikes() < 0) {
    throw new TypeError('privateMediaLikesRequired must be a non-negative number');
  }
  if (!io || typeof io.emit !== 'function') throw new TypeError('io.emit is required');

  app.post('/api/media', requireAuth, upload.single('file'), validateUploadedContent('media'), async (req, res) => {
    const user = req.user;
    const to = cleanName(req.body.to || '');
    const scope = String(req.body.scope || 'private');
    if (!req.file) return res.status(400).json({ error: 'لم يتم اختيار ملف' });
    if (scope === 'private' && !siteModuleEnabled('privateChat')) {
      removeUploadedFile(req.file);
      return res.status(403).json({ error: 'المحادثات الخاصة متوقفة من إدارة الموقع' });
    }
    if (scope === 'wall' && !siteModuleEnabled('wall')) {
      removeUploadedFile(req.file);
      return res.status(403).json({ error: 'ميزة الحائط متوقفة من إدارة الموقع' });
    }
    if (globalBanned(user.name, requestClientIp(req))) {
      removeUploadedFile(req.file);
      return res.status(403).json({ error: 'لا يمكنك إرسال الوسائط أثناء الحظر العام' });
    }
    if (scope === 'private' && !canUsePrivateChat(user)) {
      removeUploadedFile(req.file);
      return res.status(403).json({ error: 'المحادثات الخاصة تتطلب عدد اللايكات المحدد من إدارة الموقع' });
    }
    if (scope === 'private' && !canMedia(user)) {
      removeUploadedFile(req.file);
      return res.status(403).json({ error: `الصور والفيديو والصوت والاتصال تفتح عند ${getRequiredLikes()} إعجاب من المرسل` });
    }
    if (scope === 'wall' && !canUploadWallMedia(user)) {
      removeUploadedFile(req.file);
      const required = Number(typeof wallMediaLikesRequired === 'function' ? wallMediaLikesRequired() : wallMediaLikesRequired);
      return res.status(403).json({ error: `رفع وسائط الحائط يتطلب ${required} إعجاب من المرسل` });
    }
    if (scope === 'wall' && db.wallEnabled === false) {
      removeUploadedFile(req.file);
      return res.status(403).json({ error: 'الجدار متوقف مؤقتاً من الإدارة' });
    }
    if (scope === 'wall' && !/^image\//.test(req.file.mimetype) && !/^video\//.test(req.file.mimetype)) {
      removeUploadedFile(req.file);
      return res.status(400).json({ error: 'الحائط يسمح بصورة أو فيديو فقط' });
    }

    const media = { url: '/uploads/' + req.file.filename, mime: req.file.mimetype, name: req.file.originalname };
    if (scope === 'private') {
      const target = getUser(to) || getGuest(to) || null;
      if (!target) {
        removeUploadedFile(req.file);
        return res.status(404).json({ error: 'العضو غير موجود' });
      }
      const targetProfile = profile(to);
      if (targetProfile.privateOpen === false && !canMessageClosedPrivate(user)) {
        removeUploadedFile(req.file);
        return res.status(403).json({ error: `لقد أغلق ${displayName(to)} المحادثة الخاصة` });
      }
      const ignored = (db.ignored?.[keyName(to)] || []).some(value => keyName(value) === keyName(user.name));
      if (ignored) {
        removeUploadedFile(req.file);
        return res.status(403).json({ error: `لقد قام ${displayName(to)} بتجاهلك` });
      }
      if (!hasConnectedSessionForUser(to)) {
        removeUploadedFile(req.file);
        return res.status(403).json({ error: 'هذا المستخدم غير متصل' });
      }

      const privateFilename = path.basename(req.file.filename);
      const privatePath = path.join(privateMediaDirectory, privateFilename);
      try {
        fs.renameSync(req.file.path, privatePath);
        req.file.path = privatePath;
        syncFileAndDirectory(privatePath, privateMediaDirectory);
        syncDirectory(uploadDirectory);
        media.url = '/api/private/media/' + privateFilename;
      } catch (error) {
        removeUploadedFile(req.file);
        removePrivateMediaIfUnreferenced('/api/private/media/' + privateFilename);
        logger.error('Private media durable move failed:', error.message);
        return res.status(500).json({ error: 'تعذر تأمين تخزين الوسائط الخاصة' });
      }

      const message = {
        id: crypto.randomUUID(),
        room: '__private__',
        from: user.name,
        fromDisplayName: displayName(user.name),
        to,
        type: 'media',
        media,
        at: now(),
        profile: profile(user.name),
        role: roleOf(user),
        vip: vipActive(user.name),
        likes: userLikes(user)
      };

      let committed;
      try {
        committed = await withChatPersistenceTransaction(async () => {
          const previousHidden = db.privateHidden;
          const previousMessagesRoot = db.privateMessages;
          const nextHidden = { ...(db.privateHidden || {}) };
          const pairs = [[keyName(to), keyName(user.name)], [keyName(user.name), keyName(to)]];
          let hiddenChanged = false;
          for (const [owner, other] of pairs) {
            if (!Array.isArray(nextHidden[owner])) continue;
            const filtered = nextHidden[owner].filter(value => keyName(value) !== other);
            if (filtered.length !== nextHidden[owner].length) {
              nextHidden[owner] = filtered;
              hiddenChanged = true;
            }
          }

          const previousMessages = Array.isArray(db.privateMessages) ? db.privateMessages : [];
          const overflow = Math.max(0, previousMessages.length + 1 - 5000);
          const evictedMessages = overflow ? previousMessages.slice(0, overflow) : [];
          if (hiddenChanged) db.privateHidden = nextHidden;
          db.privateMessages = [...previousMessages, message].slice(-5000);
          try {
            if (hiddenChanged) await saveAsync();
            return { ok: true, evictedMessages };
          } catch (error) {
            if (previousHidden === undefined) delete db.privateHidden;
            else db.privateHidden = previousHidden;
            if (previousMessagesRoot === undefined) delete db.privateMessages;
            else db.privateMessages = previousMessagesRoot;
            logger.error('Private media conversation unhide save failed:', error.message);
            return { ok: false, error };
          }
        });
      } catch (error) {
        logger.error('Private media message transaction failed:', error.message);
        committed = { ok: false, error };
      }

      if (!committed?.ok) {
        removePrivateMediaIfUnreferenced(media.url);
        return res.status(500).json({ error: 'تعذر حفظ الوسائط في المحادثة الخاصة؛ أعد المحاولة' });
      }

      for (const oldMessage of committed.evictedMessages) {
        if (oldMessage?.media?.url) removePrivateMediaIfUnreferenced(oldMessage.media.url);
      }
      emitToUser(to, 'private-media', message);
      return res.json(message);
    }

    if (scope !== 'wall') {
      removeUploadedFile(req.file);
      return res.status(400).json({ error: 'نوع إرسال الوسائط غير صحيح' });
    }

    const post = { id: crypto.randomUUID(), from: user.name, text: '', media, at: now(), likes: 0 };
    let removed;
    try {
      removed = await appendWallPost(post);
    } catch (error) {
      removeUploadedFile(req.file);
      logger.error('Wall media save failed:', error.message);
      return res.status(500).json({ error: 'تعذر حفظ الوسائط على الحائط' });
    }
    if (removed.length) io.emit('wall-retention-cleaned', { ids: removed.map(item => String(item.id)) });
    io.emit('wall-new', post);
    return res.json(post);
  });

  return { routes: 1 };
}

module.exports = { registerMediaUploadRoute };
