'use strict';

const { getLikeThresholds, DEFAULT_LIKE_THRESHOLDS } = require('../like-thresholds');

const normalizeSiteColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : fallback;

function normalizeRadioStationUrl(value, fallback = '') {
  const raw = String(value ?? fallback ?? '').trim();
  if (!raw) return '';
  if (raw.length > 2048) return null;
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function normalizeDisplayDomain(value, fallback = '') {
  const raw = String(value ?? fallback ?? '').trim();
  if (!raw) return '';
  if (raw.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(raw)) return null;
  return raw.toLowerCase();
}

function registerSiteSettingsRoutes(app, dependencies) {
  if (!app || typeof app.get !== 'function' || typeof app.put !== 'function' || typeof app.post !== 'function' || typeof app.delete !== 'function' ||
      !dependencies || typeof dependencies.requireAdmin !== 'function' ||
      typeof dependencies.isOwner !== 'function' || typeof dependencies.hasPermission !== 'function' ||
      !dependencies.db || typeof dependencies.withChatPersistenceTransaction !== 'function' ||
      !dependencies.crypto || typeof dependencies.crypto.randomUUID !== 'function' ||
      typeof dependencies.saveAsync !== 'function' || !dependencies.io || typeof dependencies.io.emit !== 'function' ||
      typeof dependencies.uploadImage?.single !== 'function' || typeof dependencies.validateUploadedContent !== 'function' ||
      typeof dependencies.removeUploadedFile !== 'function' || typeof dependencies.removePublicUploadIfUnreferenced !== 'function') {
    throw new TypeError('registerSiteSettingsRoutes requires authorization, persistence, and event dependencies');
  }
  const {
    requireAdmin,
    isOwner,
    hasPermission,
    db,
    DEFAULT_SITE_MODULES,
    withChatPersistenceTransaction,
    crypto,
    saveAsync,
    io,
    uploadImage,
    validateUploadedContent,
    removeUploadedFile,
    removePublicUploadIfUnreferenced,
    logger = console
  } = dependencies;

  app.get('/api/public/settings', (req, res) => {
    const settings = db.siteSettings || {};
    res.set('Cache-Control', 'no-store');
    return res.json({
      siteName: settings.siteName || 'دردشة ريماز عراقية',
      tagline: settings.tagline || '',
      notice: settings.notice || '',
      metaTitle: String(settings.metaTitle || ''),
      metaDescription: String(settings.metaDescription || ''),
      metaKeywords: String(settings.metaKeywords || ''),
      customJavaScript: String(settings.customJavaScript || '').slice(0, 12000),
      themeColor: normalizeSiteColor(settings.themeColor, '#101010'),
      contentColor: normalizeSiteColor(settings.contentColor, '#faf8fa'),
      buttonColor: normalizeSiteColor(settings.buttonColor, '#58bf61'),
      allowRegistration: settings.allowRegistration !== false,
      allowGuests: settings.allowGuests !== false,
      modules: { ...(settings.modules || {}) },
      logoUrl: String(settings.logoUrl || ''),
      loginBannerUrl: String(settings.loginBannerUrl || ''),
      defaultAvatarUrl: String(settings.defaultAvatarUrl || ''),
      defaultRoomImageUrl: String(settings.defaultRoomImageUrl || ''),
      loginBannerEnabled: settings.loginBannerEnabled !== false,
      likeThresholds: getLikeThresholds(settings),
      radioStationUrl: normalizeRadioStationUrl(settings.radioStationUrl) || '',
      displayDomain: normalizeDisplayDomain(settings.displayDomain) || ''
    });
  });

  app.get('/api/admin/site-settings', requireAdmin, (req, res) => {
    if (!isOwner(req.user) && !hasPermission(req.user, 'site_admin')) {
      return res.status(403).json({ error: 'ما عندك صلاحية إدارة الموقع' });
    }
    res.set('Cache-Control', 'no-store');
    return res.json({ settings: db.siteSettings || {} });
  });

  app.put('/api/admin/site-settings/radio', requireAdmin, async (req, res) => {
    if (!isOwner(req.user) && !hasPermission(req.user, 'site_admin')) {
      return res.status(403).json({ error: 'ما عندك صلاحية إدارة الموقع' });
    }
    if (typeof req.body?.radioStationUrl !== 'string') {
      return res.status(400).json({ error: 'رابط الإذاعة مطلوب كنص' });
    }
    const radioStationUrl = normalizeRadioStationUrl(req.body.radioStationUrl);
    if (radioStationUrl === null) {
      return res.status(400).json({ error: 'رابط الإذاعة يجب أن يكون رابط HTTP أو HTTPS صحيحاً وبدون بيانات دخول' });
    }

    const result = await withChatPersistenceTransaction(async () => {
      if (!isOwner(req.user) && !hasPermission(req.user, 'site_admin')) return { forbidden: true };
      const previousSettings = db.siteSettings;
      const previousAudit = db.adminAuditLogs;
      const nextSettings = { ...(previousSettings || {}), radioStationUrl };
      db.siteSettings = nextSettings;
      db.adminAuditLogs = [{
        id: crypto.randomUUID(),
        at: Date.now(),
        actor: String(req.user.name || 'المالك').slice(0, 32),
        method: 'PUT',
        path: '/api/admin/site-settings/radio',
        status: 200
      }, ...(Array.isArray(previousAudit) ? previousAudit : [])].slice(0, 500);

      try {
        await saveAsync();
        return { ok: true };
      } catch (error) {
        if (previousSettings === undefined) delete db.siteSettings;
        else db.siteSettings = previousSettings;
        if (previousAudit === undefined) delete db.adminAuditLogs;
        else db.adminAuditLogs = previousAudit;
        logger.error('Radio station URL save failed:', error.message);
        return { error };
      }
    });

    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الموقع' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ رابط الإذاعة' });
    io.emit('site-settings-changed', { radioStationUrl });
    return res.json({ ok: true, radioStationUrl });
  });

  app.put('/api/admin/site-settings', requireAdmin, async (req, res) => {
    if (!isOwner(req.user) && !hasPermission(req.user, 'site_admin')) {
      return res.status(403).json({ error: 'ما عندك صلاحية إدارة الموقع' });
    }

    const body = req.body || {};
    if (Object.prototype.hasOwnProperty.call(body, 'customJavaScript')) {
      if (!isOwner(req.user)) return res.status(403).json({ error: 'تعديل JavaScript المخصص متاح لمالك الموقع فقط' });
      if (typeof body.customJavaScript !== 'string' || body.customJavaScript.length > 12000) {
        return res.status(400).json({ error: 'JavaScript المخصص يجب أن يكون نصاً لا يتجاوز 12000 حرف' });
      }
    }
    if (body.likeThresholds !== undefined && (!body.likeThresholds || typeof body.likeThresholds !== 'object' || Array.isArray(body.likeThresholds))) {
      return res.status(400).json({ error: 'إعدادات حدود اللايكات غير صالحة' });
    }
    const likeThresholds = getLikeThresholds(db.siteSettings);
    const displayDomain = normalizeDisplayDomain(body.displayDomain, db.siteSettings?.displayDomain);
    if (displayDomain === null) return res.status(400).json({ error: 'نطاق العرض يجب أن يكون اسم نطاق صحيحاً فقط، بدون https أو مسار أو منفذ' });
    const radioStationUrl = normalizeRadioStationUrl(body.radioStationUrl, db.siteSettings?.radioStationUrl);
    if (radioStationUrl === null) return res.status(400).json({ error: 'رابط الإذاعة يجب أن يكون رابط HTTP أو HTTPS صحيحاً وبدون بيانات دخول' });
    for (const key of Object.keys(DEFAULT_LIKE_THRESHOLDS)) {
      if (!Object.prototype.hasOwnProperty.call(body.likeThresholds || {}, key)) continue;
      const raw = body.likeThresholds[key];
      const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
      if (!Number.isSafeInteger(value) || value < 0 || value > 1000000) {
        return res.status(400).json({ error: 'كل حد للايكات يجب أن يكون رقماً صحيحاً بين 0 و1000000' });
      }
      likeThresholds[key] = value;
    }
    const modules = { ...(db.siteSettings?.modules || DEFAULT_SITE_MODULES) };
    for (const key of Object.keys(DEFAULT_SITE_MODULES)) {
      if (Object.prototype.hasOwnProperty.call(body.modules || {}, key)) {
        modules[key] = body.modules[key] === true;
      }
    }

    const dailyMessageIntervalMinutes = body.dailyMessageIntervalMinutes === undefined
      ? (Math.max(1, Math.min(1440, Number(db.siteSettings?.dailyMessageIntervalMinutes) || 5)))
      : Number(body.dailyMessageIntervalMinutes);
    if (!Number.isInteger(dailyMessageIntervalMinutes) || dailyMessageIntervalMinutes < 1 || dailyMessageIntervalMinutes > 1440) {
      return res.status(400).json({ error: 'فاصل الرسائل اليومية يجب أن يكون بين دقيقة و1440 دقيقة' });
    }

    const wallPostIntervalMinutes = body.wallPostIntervalMinutes === undefined
      ? Math.max(0, Math.min(1440, Number(db.siteSettings?.wallPostIntervalMinutes) || 0))
      : Number(body.wallPostIntervalMinutes);
    if (!Number.isInteger(wallPostIntervalMinutes) || wallPostIntervalMinutes < 0 || wallPostIntervalMinutes > 1440) {
      return res.status(400).json({ error: 'المدة بين منشورات الحائط يجب أن تكون بين صفر و1440 دقيقة' });
    }

    const next = {
      siteName: String(body.siteName || '').trim().slice(0, 60),
      tagline: String(body.tagline || '').trim().slice(0, 300),
      notice: String(body.notice || '').trim().slice(0, 300),
      metaTitle: String(body.metaTitle ?? db.siteSettings?.metaTitle ?? '').trim().slice(0, 100),
      metaDescription: String(body.metaDescription ?? db.siteSettings?.metaDescription ?? '').trim().slice(0, 300),
      metaKeywords: String(body.metaKeywords ?? db.siteSettings?.metaKeywords ?? '').trim().slice(0, 300),
      customJavaScript: isOwner(req.user) && Object.prototype.hasOwnProperty.call(body, 'customJavaScript')
        ? body.customJavaScript
        : String(db.siteSettings?.customJavaScript || '').slice(0, 12000),
      dailyMessageIntervalMinutes,
      wallPostIntervalMinutes,
      likeThresholds,
      radioStationUrl,
      displayDomain,
      themeColor: normalizeSiteColor(body.themeColor ?? db.siteSettings?.themeColor, '#101010'),
      contentColor: normalizeSiteColor(body.contentColor ?? db.siteSettings?.contentColor, '#faf8fa'),
      buttonColor: normalizeSiteColor(body.buttonColor ?? db.siteSettings?.buttonColor, '#58bf61'),
      allowRegistration: body.allowRegistration !== false,
      allowGuests: body.allowGuests !== false,
      modules,
      logoUrl: String(db.siteSettings?.logoUrl || ''),
      loginBannerUrl: String(db.siteSettings?.loginBannerUrl || ''),
      defaultAvatarUrl: String(db.siteSettings?.defaultAvatarUrl || ''),
      defaultRoomImageUrl: String(db.siteSettings?.defaultRoomImageUrl || ''),
      loginBannerEnabled: db.siteSettings?.loginBannerEnabled !== false
    };
    if (!next.siteName) return res.status(400).json({ error: 'اسم الموقع مطلوب' });

    const result = await withChatPersistenceTransaction(async () => {
      if (!isOwner(req.user) && !hasPermission(req.user, 'site_admin')) return { forbidden: true };
      const previousSettings = db.siteSettings;
      const previousAudit = db.adminAuditLogs;
      db.siteSettings = next;
      db.adminAuditLogs = [{
        id: crypto.randomUUID(),
        at: Date.now(),
        actor: String(req.user.name || 'المالك').slice(0, 32),
        method: 'PUT',
        path: '/api/admin/site-settings',
        status: 200
      }, ...(Array.isArray(previousAudit) ? previousAudit : [])].slice(0, 500);

      try {
        await saveAsync();
        return { ok: true };
      } catch (error) {
        if (previousSettings === undefined) delete db.siteSettings;
        else db.siteSettings = previousSettings;
        if (previousAudit === undefined) delete db.adminAuditLogs;
        else db.adminAuditLogs = previousAudit;
        logger.error('Site settings save failed:', error.message);
        return { error };
      }
    });

    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة الموقع' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ إعدادات الموقع' });
    io.emit('site-settings-changed', {
      siteName: next.siteName,
      tagline: next.tagline,
      notice: next.notice,
      metaTitle: next.metaTitle,
      metaDescription: next.metaDescription,
      metaKeywords: next.metaKeywords,
      customJavaScript: next.customJavaScript,
      themeColor: next.themeColor,
      contentColor: next.contentColor,
      buttonColor: next.buttonColor,
      modules: next.modules,
      logoUrl: next.logoUrl,
      loginBannerUrl: next.loginBannerUrl,
      defaultAvatarUrl: next.defaultAvatarUrl,
      defaultRoomImageUrl: next.defaultRoomImageUrl,
      loginBannerEnabled: next.loginBannerEnabled,
      likeThresholds: next.likeThresholds,
      radioStationUrl: next.radioStationUrl,
      displayDomain: next.displayDomain
    });
    return res.json({ ok: true, settings: next });
  });

  const siteAssetFields = Object.freeze({
    logo: 'logoUrl',
    loginBanner: 'loginBannerUrl',
    defaultAvatar: 'defaultAvatarUrl',
    defaultRoomImage: 'defaultRoomImageUrl'
  });
  app.post('/api/admin/site-assets/:asset', requireAdmin, (req, res, next) => {
    if (!isOwner(req.user) && !hasPermission(req.user, 'site_identity_manage')) {
      return res.status(403).json({ error: 'ما عندك صلاحية إدارة هوية الموقع' });
    }
    if (!Object.hasOwn(siteAssetFields, req.params.asset)) {
      return res.status(404).json({ error: 'نوع ملف الموقع غير معروف' });
    }
    return next();
  }, uploadImage.single('file'), validateUploadedContent('image'), async (req, res) => {
    if (!isOwner(req.user) && !hasPermission(req.user, 'site_identity_manage')) {
      removeUploadedFile(req.file);
      return res.status(403).json({ error: 'ما عندك صلاحية إدارة هوية الموقع' });
    }
    if (!Object.hasOwn(siteAssetFields, req.params.asset)) {
      removeUploadedFile(req.file);
      return res.status(404).json({ error: 'نوع ملف الموقع غير معروف' });
    }
    if (!req.file || !/^image\/(?:png|jpeg|webp|gif)$/i.test(req.file.mimetype || '')) {
      removeUploadedFile(req.file);
      return res.status(400).json({ error: 'ارفع صورة PNG أو JPG أو WEBP أو GIF' });
    }
    const field = siteAssetFields[req.params.asset];
    const nextUrl = '/uploads/' + req.file.filename;
    const result = await withChatPersistenceTransaction(async () => {
      if (!isOwner(req.user) && !hasPermission(req.user, 'site_identity_manage')) return { forbidden: true };
      const previousSettings = db.siteSettings;
      const nextSettings = { ...(previousSettings || {}), [field]: nextUrl };
      db.siteSettings = nextSettings;
      try {
        await saveAsync();
        return { previousUrl: previousSettings?.[field] || '', settings: nextSettings };
      } catch (error) {
        if (previousSettings === undefined) delete db.siteSettings;
        else db.siteSettings = previousSettings;
        logger.error('Site asset save failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden || result.error) {
      removeUploadedFile(req.file);
      if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة هوية الموقع' });
      return res.status(500).json({ error: 'تعذر حفظ صورة الموقع' });
    }
    if (result.previousUrl.startsWith('/uploads/')) removePublicUploadIfUnreferenced(result.previousUrl);
    io.emit('site-settings-changed', {
      logoUrl: result.settings.logoUrl || '',
      loginBannerUrl: result.settings.loginBannerUrl || '',
      defaultAvatarUrl: result.settings.defaultAvatarUrl || '',
      defaultRoomImageUrl: result.settings.defaultRoomImageUrl || '',
      loginBannerEnabled: result.settings.loginBannerEnabled !== false
    });
    return res.json({ ok: true, asset: req.params.asset, url: nextUrl });
  });


  app.put('/api/admin/site-assets/banner-state', requireAdmin, async (req, res) => {
    if (!isOwner(req.user) && !hasPermission(req.user, 'site_identity_manage')) {
      return res.status(403).json({ error: 'ما عندك صلاحية إدارة هوية الموقع' });
    }
    if (typeof req.body?.enabled !== 'boolean') {
      return res.status(400).json({ error: 'حالة بنر الدخول غير صالحة' });
    }
    const result = await withChatPersistenceTransaction(async () => {
      if (!isOwner(req.user) && !hasPermission(req.user, 'site_identity_manage')) return { forbidden: true };
      const previousSettings = db.siteSettings;
      const nextSettings = { ...(previousSettings || {}), loginBannerEnabled: req.body.enabled };
      db.siteSettings = nextSettings;
      try {
        await saveAsync();
        return { settings: nextSettings };
      } catch (error) {
        if (previousSettings === undefined) delete db.siteSettings;
        else db.siteSettings = previousSettings;
        logger.error('Site banner state save failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة هوية الموقع' });
    if (result.error) return res.status(500).json({ error: 'تعذر حفظ حالة بنر الدخول' });
    io.emit('site-settings-changed', {
      logoUrl: result.settings.logoUrl || '',
      loginBannerUrl: result.settings.loginBannerUrl || '',
      defaultAvatarUrl: result.settings.defaultAvatarUrl || '',
      defaultRoomImageUrl: result.settings.defaultRoomImageUrl || '',
      loginBannerEnabled: result.settings.loginBannerEnabled !== false
    });
    return res.json({ ok: true, enabled: result.settings.loginBannerEnabled !== false });
  });

  app.delete('/api/admin/site-assets/:asset', requireAdmin, async (req, res) => {
    if (!isOwner(req.user) && !hasPermission(req.user, 'site_identity_manage')) {
      return res.status(403).json({ error: 'ما عندك صلاحية إدارة هوية الموقع' });
    }
    const field = siteAssetFields[req.params.asset];
    if (!field) return res.status(404).json({ error: 'نوع ملف الموقع غير معروف' });
    const result = await withChatPersistenceTransaction(async () => {
      if (!isOwner(req.user) && !hasPermission(req.user, 'site_identity_manage')) return { forbidden: true };
      const previousSettings = db.siteSettings;
      const nextSettings = { ...(previousSettings || {}), [field]: '' };
      db.siteSettings = nextSettings;
      try {
        await saveAsync();
        return { previousUrl: previousSettings?.[field] || '', settings: nextSettings };
      } catch (error) {
        if (previousSettings === undefined) delete db.siteSettings;
        else db.siteSettings = previousSettings;
        logger.error('Site asset deletion failed:', error.message);
        return { error };
      }
    });
    if (result.forbidden) return res.status(403).json({ error: 'ما عندك صلاحية إدارة هوية الموقع' });
    if (result.error) return res.status(500).json({ error: 'تعذر حذف صورة الموقع' });
    if (result.previousUrl.startsWith('/uploads/')) removePublicUploadIfUnreferenced(result.previousUrl);
    io.emit('site-settings-changed', {
      logoUrl: result.settings.logoUrl || '',
      loginBannerUrl: result.settings.loginBannerUrl || '',
      defaultAvatarUrl: result.settings.defaultAvatarUrl || '',
      defaultRoomImageUrl: result.settings.defaultRoomImageUrl || '',
      loginBannerEnabled: result.settings.loginBannerEnabled !== false
    });
    return res.json({ ok: true, asset: req.params.asset, url: '' });
  });

}

module.exports = { registerSiteSettingsRoutes };
