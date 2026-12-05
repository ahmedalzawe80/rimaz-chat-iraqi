'use strict';

const path = require('path');

const PRIVATE_MEDIA_FILENAME_PATTERN = /^[a-zA-Z0-9._-]{1,180}$/;
const PRIVATE_MEDIA_PREFIX = '/api/private/media/';

function registerPrivateMediaRoutes(app, dependencies = {}) {
  const {
    requireAuth,
    siteModuleEnabled,
    db,
    keyName,
    privateMediaDir,
    privateMediaTicketStore,
    fsImpl = require('fs'),
    now = Date.now
  } = dependencies;

  const requiredFunctions = { requireAuth, siteModuleEnabled, keyName, now };
  for (const [name, value] of Object.entries(requiredFunctions)) {
    if (typeof value !== 'function') {
      throw new TypeError(name + ' must be a function');
    }
  }
  if (!app || typeof app.post !== 'function' || typeof app.get !== 'function') {
    throw new TypeError('app.get and app.post are required');
  }
  if (!db || typeof db !== 'object') {
    throw new TypeError('db must be an object');
  }
  if (typeof privateMediaDir !== 'string' || !privateMediaDir.trim()) {
    throw new TypeError('privateMediaDir must be a non-empty path');
  }
  if (!privateMediaTicketStore ||
      typeof privateMediaTicketStore.issue !== 'function' ||
      typeof privateMediaTicketStore.get !== 'function' ||
      typeof privateMediaTicketStore.delete !== 'function') {
    throw new TypeError('privateMediaTicketStore must provide issue, get and delete');
  }
  if (!fsImpl || typeof fsImpl.existsSync !== 'function') {
    throw new TypeError('fsImpl.existsSync is required');
  }

  const mediaRoot = path.resolve(privateMediaDir);

  function isValidFilename(filename) {
    return PRIVATE_MEDIA_FILENAME_PATTERN.test(filename) &&
      path.basename(filename) === filename;
  }

  function resolveExistingMediaFile(filename) {
    if (!isValidFilename(filename)) return null;
    const file = path.resolve(mediaRoot, filename);
    if (!file.startsWith(mediaRoot + path.sep) || !fsImpl.existsSync(file)) {
      return null;
    }
    return file;
  }

  function messageBelongsToAccount(mediaUrl, account) {
    return (Array.isArray(db.privateMessages) ? db.privateMessages : []).some(message =>
      message?.media?.url === mediaUrl &&
      (keyName(message.from) === account || keyName(message.to) === account)
    );
  }

  function privateChatEnabled(res) {
    if (siteModuleEnabled('privateChat')) return true;
    res.status(403).json({ error: 'المحادثات الخاصة متوقفة من إدارة الموقع' });
    return false;
  }

  app.post('/api/private/media-ticket', requireAuth, (req, res) => {
    if (!privateChatEnabled(res)) return;

    const mediaUrl = String(req.body?.url || '');
    if (!mediaUrl.startsWith(PRIVATE_MEDIA_PREFIX)) {
      return res.status(400).json({ error: 'رابط الوسائط غير صالح' });
    }

    const filename = mediaUrl.slice(PRIVATE_MEDIA_PREFIX.length);
    if (!isValidFilename(filename)) {
      return res.status(404).json({ error: 'الوسائط غير موجودة' });
    }

    const account = keyName(req.user.name);
    if (!messageBelongsToAccount(mediaUrl, account)) {
      return res.status(404).json({ error: 'الوسائط غير موجودة أو لا تملك صلاحية عرضها' });
    }

    if (!resolveExistingMediaFile(filename)) {
      return res.status(404).json({ error: 'الوسائط غير موجودة' });
    }

    const issued = privateMediaTicketStore.issue(filename, account, now());
    if (issued.error === 'account-limit') {
      return res.status(429).json({ error: 'وصلت إلى الحد المؤقت لروابط تشغيل الوسائط؛ أغلق فيديو قديماً أو انتظر انتهاء صلاحيته' });
    }
    if (issued.error === 'global-limit') {
      return res.status(503).json({ error: 'خدمة تشغيل الوسائط مشغولة حالياً؛ حاول بعد قليل' });
    }

    res.set('Cache-Control', 'no-store');
    return res.json({
      url: '/api/private/media-stream/' + encodeURIComponent(filename) + '?ticket=' + issued.token
    });
  });

  app.get('/api/private/media-stream/:filename', (req, res) => {
    if (!privateChatEnabled(res)) return;

    const filename = String(req.params.filename || '');
    const token = String(req.query.ticket || '');
    const ticket = privateMediaTicketStore.get(token);
    if (!ticket || ticket.expiresAt <= now() || ticket.filename !== filename) {
      if (ticket) privateMediaTicketStore.delete(token);
      return res.status(401).json({ error: 'انتهت صلاحية رابط تشغيل الفيديو' });
    }

    if (!isValidFilename(filename)) {
      return res.status(404).json({ error: 'الوسائط غير موجودة' });
    }

    const mediaUrl = PRIVATE_MEDIA_PREFIX + filename;
    if (!messageBelongsToAccount(mediaUrl, ticket.account)) {
      return res.status(404).json({ error: 'الوسائط غير موجودة أو لا تملك صلاحية عرضها' });
    }

    const file = resolveExistingMediaFile(filename);
    if (!file) return res.status(404).json({ error: 'الوسائط غير موجودة' });

    res.set({
      'Cache-Control': 'private, no-store',
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff'
    });
    return res.sendFile(file, {
      headers: {
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    }, error => {
      if (error && !res.headersSent) {
        res.status(error.statusCode || 404).json({ error: 'تعذر فتح الوسائط' });
      }
    });
  });

  app.get('/api/private/media/:filename', requireAuth, (req, res) => {
    if (!privateChatEnabled(res)) return;

    const filename = String(req.params.filename || '');
    if (!isValidFilename(filename)) {
      return res.status(404).json({ error: 'الوسائط غير موجودة' });
    }

    const mediaUrl = PRIVATE_MEDIA_PREFIX + filename;
    const account = keyName(req.user.name);
    if (!messageBelongsToAccount(mediaUrl, account)) {
      return res.status(404).json({ error: 'الوسائط غير موجودة أو لا تملك صلاحية عرضها' });
    }

    const file = resolveExistingMediaFile(filename);
    if (!file) return res.status(404).json({ error: 'الوسائط غير موجودة' });

    res.set('Cache-Control', 'private, no-store');
    return res.sendFile(file, {
      headers: {
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    }, error => {
      if (error && !res.headersSent) {
        res.status(error.statusCode || 404).json({ error: 'تعذر فتح الوسائط' });
      }
    });
  });

  return { mediaRoot };
}

module.exports = {
  registerPrivateMediaRoutes,
  PRIVATE_MEDIA_FILENAME_PATTERN,
  PRIVATE_MEDIA_PREFIX
};
