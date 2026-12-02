'use strict';

function registerLoginRoutes(app, dependencies) {
  const {
    cleanName,
    globalBanResponse,
    requestClientIp,
    findUserKey,
    db,
    bcrypt,
    makeSession,
    sessionUser,
    recordLoginEvent,
    isOwner,
    hasPermission,
    loginAttemptLimiter
  } = dependencies;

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

  app.post('/api/login', loginAttemptGuard, async (req, res) => {
    const name = cleanName(req.body.name);
    const password = String(req.body.password || '');
    if (name && globalBanResponse(res, name, requestClientIp(req))) return;

    const memberKey = findUserKey(name);
    const user = memberKey ? db.users[memberKey] : null;
    if (!user || !(await bcrypt.compare(password, user.hash))) {
      loginAttemptLimiter.recordFailure(req.loginAttemptKey);
      return res.status(401).json({ error: 'الاسم أو الباسورد غير صحيح' });
    }

    const realName = memberKey || name;
    const sessionId = await makeSession(realName, 'member');
    loginAttemptLimiter.reset(req.loginAttemptKey);
    await recordLoginEvent(req, realName, 'member', 'normal');
    return res.json({ sid: sessionId, user: sessionUser(sessionId) });
  });

  app.post('/api/login-privileged', loginAttemptGuard, async (req, res) => {
    const name = cleanName(req.body.name);
    const password = String(req.body.password || '');
    const mode = String(req.body.mode || '');
    if (!['hidden', 'ghost'].includes(mode)) {
      return res.status(400).json({ error: 'نوع الدخول غير صحيح' });
    }
    if (name && globalBanResponse(res, name, requestClientIp(req))) return;

    const memberKey = findUserKey(name);
    const user = memberKey ? db.users[memberKey] : null;
    if (!user || !(await bcrypt.compare(password, user.hash))) {
      loginAttemptLimiter.recordFailure(req.loginAttemptKey);
      return res.status(401).json({ error: 'الاسم أو الباسورد غير صحيح' });
    }

    const realName = memberKey || name;
    const account = { ...user, name: realName };
    if (mode === 'ghost' && !isOwner(account) && !hasPermission(account, 'ghost_login')) {
      return res.status(403).json({ error: 'هذا الحساب لا يملك صلاحية دخول الشبح' });
    }
    if (mode === 'hidden' && !isOwner(account) && !hasPermission(account, 'hidden_login')) {
      return res.status(403).json({ error: 'هذا الحساب لا يملك صلاحية الدخول المخفي' });
    }

    const sessionId = await makeSession(realName, 'member', { hidden: true, ghost: mode === 'ghost' });
    loginAttemptLimiter.reset(req.loginAttemptKey);
    await recordLoginEvent(req, realName, 'member', mode);
    return res.json({ sid: sessionId, user: sessionUser(sessionId) });
  });
}

module.exports = { registerLoginRoutes };
