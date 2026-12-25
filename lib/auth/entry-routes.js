'use strict';

const { evaluateClientAccess } = require('../client-access-policy');

function registerEntryRoutes(app, dependencies) {
  const {
    cleanName,
    keyName,
    globalBanResponse,
    requestClientIp,
    findUserKey,
    nameTaken,
    db,
    env = process.env,
    bcrypt,
    allocateMemberNumber,
    profile,
    makeSession,
    revokeSession,
    sessionUser,
    recordLoginEvent,
    recordLoginFailure,
    isOwner,
    hasPermission,
    loginAttemptLimiter,
    withChatPersistenceTransaction = work => work(),
    logger = console
  } = dependencies;
  const pendingRegistrations = new Set();

  function denyUnsupportedClient(req, res) {
    const result = evaluateClientAccess(db.siteSettings?.clientAccess, req.get?.('user-agent') || req.headers?.['user-agent']);
    if (result.allowed) return false;
    const detail = result.reason === 'browser'
      ? 'المتصفح المستخدم غير مسموح له بالدخول'
      : 'نظام التشغيل المستخدم غير مسموح له بالدخول';
    res.status(403).json({ error: detail + ' حسب إعدادات الحظر في لوحة الإدارة' });
    return true;
  }

  async function createTrackedSession(req, name, type, eventKind, visibility, expectedAccountHash) {
    return withChatPersistenceTransaction(async () => {
      const store = type === 'member' ? db.users : db.guests;
      const accountKey = type === 'member'
        ? findUserKey(name)
        : Object.keys(store || {}).find(key => keyName(key) === keyName(name));
      const account = accountKey ? store?.[accountKey] : null;
      if (!account || (type === 'member' && expectedAccountHash !== undefined && account.hash !== expectedAccountHash)) {
        throw new Error('Account changed or was deleted before session creation');
      }
      const sessionId = await makeSession(name, type, visibility);
      try {
        await recordLoginEvent(req, name, type, eventKind);
        return sessionId;
      } catch (error) {
        try { await revokeSession(sessionId, name); }
        catch (revokeError) { logger.error('Session revocation failed after login-event error:', revokeError.message); }
        throw error;
      }
    });
  }

  function loginAttemptGuard(req, res, next) {
    const key = requestClientIp(req);
    const remaining = loginAttemptLimiter.getRemainingMs(key);
    if (remaining > 0) {
      res.setHeader('Retry-After', String(Math.ceil(remaining / 1000)));
      return res.status(429).json({ error: 'محاولات تسجيل الدخول كثيرة. حاول مرة أخرى بعد انتهاء المهلة.' });
    }
    req.loginAttemptKey = key;
    next();
  }

  app.post('/api/register', async (req, res) => {
    if (db.siteSettings?.allowRegistration === false) {
      return res.status(403).json({ error: 'تسجيل العضويات متوقف مؤقتاً من إدارة الموقع' });
    }
    const name = cleanName(req.body.name);
    const password = String(req.body.password || '');
    if (name && globalBanResponse(res, name, requestClientIp(req))) return;
    if (!name || !password) return res.status(400).json({ error: 'الاسم وكلمة المرور مطلوبان' });

    const ownerRequested = keyName(name) === 'owner' || (!!env.OWNER_NAME && keyName(name) === keyName(env.OWNER_NAME));
    if (!ownerRequested && denyUnsupportedClient(req, res)) return;
    if (ownerRequested) {
      const ownerExists = !!findUserKey('owner') || (!!env.OWNER_NAME && !!findUserKey(env.OWNER_NAME));
      if (ownerExists || db.ownerSetupCompleted) return res.status(409).json({ error: 'حساب المالك موجود مسبقاً' });

      // Owner bootstrap is a public, one-time credential check. Give it its own
      // IP-scoped failure budget so it cannot be brute-forced through /api/register.
      const attemptKey = 'owner-bootstrap:' + String(requestClientIp(req) || 'unknown');
      const remaining = loginAttemptLimiter.getRemainingMs(attemptKey);
      if (remaining > 0) {
        res.setHeader('Retry-After', String(Math.ceil(remaining / 1000)));
        return res.status(429).json({ error: 'محاولات تهيئة المالك كثيرة. حاول مرة أخرى بعد انتهاء المهلة.' });
      }

      const token = String(req.body.bootstrapToken || '');
      if (!env.OWNER_BOOTSTRAP_PASSWORD || token.length < 24 || token !== env.OWNER_BOOTSTRAP_PASSWORD) {
        loginAttemptLimiter.recordFailure(attemptKey);
        return res.status(403).json({ error: 'رمز تهيئة المالك غير صحيح' });
      }
      loginAttemptLimiter.reset(attemptKey);
      if (password.length < 12) return res.status(400).json({ error: 'كلمة مرور المالك يجب أن تكون 12 حرفاً على الأقل' });
    } else if (password.length < 3) {
      return res.status(400).json({ error: 'كلمة المرور 3 أحرف على الأقل' });
    }
    if (nameTaken(name) && !ownerRequested) return res.status(409).json({ error: 'هذا الاسم موجود' });

    const reservationKey = ownerRequested ? 'owner-bootstrap' : 'account:' + keyName(name);
    if (pendingRegistrations.has(reservationKey)) {
      return res.status(409).json({ error: 'طلب إنشاء هذا الحساب قيد المعالجة' });
    }
    pendingRegistrations.add(reservationKey);

    try {
      const hadUser = Object.prototype.hasOwnProperty.call(db.users, name);
      const previousUser = db.users[name];
      const hadProfile = Object.prototype.hasOwnProperty.call(db.profiles || {}, name);
      const previousProfile = db.profiles?.[name];
      const previousMemberNumbers = db.memberNumbers ? { ...db.memberNumbers } : undefined;
      const previousNextMemberNumber = db.nextMemberNumber;
      const hadOwnerSetup = Object.prototype.hasOwnProperty.call(db, 'ownerSetupCompleted');
      const previousOwnerSetup = db.ownerSetupCompleted;

      db.users[name] = {
        hash: await bcrypt.hash(password, 12),
        likes: 0,
        created: Date.now()
      };
      allocateMemberNumber(name, 'member', db.users[name]);
      if (ownerRequested) db.ownerSetupCompleted = true;

      try {
        profile(name);
        const sessionId = await createTrackedSession(req, name, 'member', 'register');
        return res.json({ sid: sessionId, user: sessionUser(sessionId) });
      } catch (error) {
        if (hadUser) db.users[name] = previousUser;
        else delete db.users[name];
        if (hadProfile) db.profiles[name] = previousProfile;
        else if (db.profiles) delete db.profiles[name];
        if (previousMemberNumbers === undefined) delete db.memberNumbers;
        else db.memberNumbers = previousMemberNumbers;
        if (previousNextMemberNumber === undefined) delete db.nextMemberNumber;
        else db.nextMemberNumber = previousNextMemberNumber;
        if (hadOwnerSetup) db.ownerSetupCompleted = previousOwnerSetup;
        else delete db.ownerSetupCompleted;
        logger.error('Registration transaction failed:', error.message);
        return res.status(500).json({ error: 'تعذر إنشاء الحساب وحفظه' });
      }
    } finally {
      pendingRegistrations.delete(reservationKey);
    }
  });

  app.post('/api/login', loginAttemptGuard, async (req, res) => {
    const name = cleanName(req.body.name);
    const password = String(req.body.password || '');
    if (name && globalBanResponse(res, name, requestClientIp(req))) return;

    const memberKey = findUserKey(name);
    const user = memberKey ? db.users[memberKey] : null;
    const verifiedHash = user?.hash;
    const credentialVersion = Number(user?.passwordChangedAt || 0);
    if (!user || !(await bcrypt.compare(password, verifiedHash)) || user.hash !== verifiedHash || Number(user.passwordChangedAt || 0) !== credentialVersion) {
      loginAttemptLimiter.recordFailure(req.loginAttemptKey);
      try { await recordLoginFailure(req, name, 'member', 'normal'); }
      catch (error) { logger.error('Failed login audit persistence failed:', error.message); }
      return res.status(401).json({ error: 'الاسم أو الباسورد غير صحيح' });
    }
    if (user.adminLocked === true) return res.status(403).json({ error: 'هذا الحساب موقوف من الإدارة' });

    const realName = memberKey || name;
    if (!isOwner({ ...user, name: realName }) && denyUnsupportedClient(req, res)) return;
    loginAttemptLimiter.reset(req.loginAttemptKey);
    let sessionId;
    try { sessionId = await createTrackedSession(req, realName, 'member', 'normal', { credentialVersion }, verifiedHash); }
    catch (error) { logger.error('Login event persistence failed:', error.message); return res.status(500).json({ error: 'تعذر تسجيل الدخول حالياً' }); }
    return res.json({ sid: sessionId, user: sessionUser(sessionId) });
  });

  app.post('/api/login-privileged', loginAttemptGuard, async (req, res) => {
    const name = cleanName(req.body.name);
    const password = String(req.body.password || '');
    const mode = String(req.body.mode || '');
    if (!['hidden', 'ghost'].includes(mode)) return res.status(400).json({ error: 'نوع الدخول غير صحيح' });
    if (name && globalBanResponse(res, name, requestClientIp(req))) return;

    const memberKey = findUserKey(name);
    const user = memberKey ? db.users[memberKey] : null;
    const verifiedHash = user?.hash;
    const credentialVersion = Number(user?.passwordChangedAt || 0);
    if (!user || !(await bcrypt.compare(password, verifiedHash)) || user.hash !== verifiedHash || Number(user.passwordChangedAt || 0) !== credentialVersion) {
      loginAttemptLimiter.recordFailure(req.loginAttemptKey);
      try { await recordLoginFailure(req, name, 'member', mode); }
      catch (error) { logger.error('Failed privileged login audit persistence failed:', error.message); }
      return res.status(401).json({ error: 'الاسم أو الباسورد غير صحيح' });
    }
    if (user.adminLocked === true) return res.status(403).json({ error: 'هذا الحساب موقوف من الإدارة' });

    const realName = memberKey || name;
    const account = { ...user, name: realName };
    if (!isOwner(account) && denyUnsupportedClient(req, res)) return;
    if (mode === 'ghost' && !isOwner(account) && !hasPermission(account, 'ghost_login')) {
      return res.status(403).json({ error: 'هذا الحساب لا يملك صلاحية دخول الشبح' });
    }
    if (mode === 'hidden' && !isOwner(account) && !hasPermission(account, 'hidden_login')) {
      return res.status(403).json({ error: 'هذا الحساب لا يملك صلاحية الدخول المخفي' });
    }

    loginAttemptLimiter.reset(req.loginAttemptKey);
    let sessionId;
    try { sessionId = await createTrackedSession(req, realName, 'member', mode, { hidden: true, ghost: mode === 'ghost', credentialVersion }, verifiedHash); }
    catch (error) { logger.error('Privileged login event persistence failed:', error.message); return res.status(500).json({ error: 'تعذر تسجيل الدخول حالياً' }); }
    return res.json({ sid: sessionId, user: sessionUser(sessionId) });
  });

  app.post('/api/guest', async (req, res) => {
    if (db.siteSettings?.allowGuests === false) return res.status(403).json({ error: 'دخول الزوار متوقف مؤقتاً من إدارة الموقع' });
    const name = cleanName(req.body.name);
    if (!name) return res.status(400).json({ error: 'اكتب اسم الزائر' });
    if (globalBanResponse(res, name, requestClientIp(req))) return;
    if (denyUnsupportedClient(req, res)) return;
    if (nameTaken(name)) return res.status(409).json({ error: 'هذا الاسم موجود' });
    const hadGuest = Object.prototype.hasOwnProperty.call(db.guests, name);
    const previousGuest = db.guests[name];
    const hadProfile = Object.prototype.hasOwnProperty.call(db.profiles || {}, name);
    const previousProfile = db.profiles?.[name];
    const previousMemberNumbers = db.memberNumbers ? { ...db.memberNumbers } : undefined;
    const previousNextMemberNumber = db.nextMemberNumber;

    db.guests[name] = { likes: 0, created: Date.now() };
    allocateMemberNumber(name, 'guest', db.guests[name]);
    try {
      const guestProfile = profile(name);
      guestProfile.status = '(غير مسجل)';
      const sessionId = await createTrackedSession(req, name, 'guest', 'guest');
      return res.json({ sid: sessionId, user: sessionUser(sessionId) });
    } catch (error) {
      if (hadGuest) db.guests[name] = previousGuest;
      else delete db.guests[name];
      if (hadProfile) db.profiles[name] = previousProfile;
      else if (db.profiles) delete db.profiles[name];
      if (previousMemberNumbers === undefined) delete db.memberNumbers;
      else db.memberNumbers = previousMemberNumbers;
      if (previousNextMemberNumber === undefined) delete db.nextMemberNumber;
      else db.nextMemberNumber = previousNextMemberNumber;
      logger.error('Guest creation transaction failed:', error.message);
      return res.status(500).json({ error: 'تعذر إنشاء دخول الزائر وحفظه' });
    }
  });
}

module.exports = { registerEntryRoutes };
