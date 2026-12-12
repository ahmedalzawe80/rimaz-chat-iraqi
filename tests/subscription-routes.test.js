'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerSubscriptionRoutes } = require('../lib/admin/subscription-routes');

function setup(overrides = {}) {
  const routes = new Map(), audit = [];
  const db = {
    users: { Alice: { name: 'Alice' } },
    profiles: {},
    subscriptionPlans: [],
    subscriptions: [],
    rankDefinitions: [
      { id: 'super-red', name: 'السوبر الأحمر', level: 400, permissions: ['panel_access'] },
      { id: 'super-white', name: 'السوبر الأبيض', level: 500, permissions: ['panel_access', 'users_view'] }
    ],
    adminAuditLogs: [],
    ...overrides.db
  };
  const app = {
    get(path, ...handlers) { routes.set(`GET ${path}`, handlers); },
    post(path, ...handlers) { routes.set(`POST ${path}`, handlers); },
    delete(path, ...handlers) { routes.set(`DELETE ${path}`, handlers); }
  };
  const deps = {
    requireAdmin: (_req, _res, next) => next(),
    requireAuth: (_req, _res, next) => next(),
    isOwner: user => user?.role === 'owner',
    hasPermission: (user, permission) => user?.permissions?.includes(permission),
    db,
    keyName: value => String(value || '').trim().toLowerCase(),
    cleanName: value => String(value || '').trim(),
    getUser: name => db.users[name] || null,
    isOwnerName: name => String(name).toLowerCase() === 'owner',
    profile(name) { return db.profiles[name] ||= {}; },
    rankDefinition(id) { return db.rankDefinitions.find(rank => rank.id === id) || null; },
    allPermissionKeys: ['panel_access', 'users_view'],
    higherRankTargetError: () => false,
    io: { emit() {} },
    emitMemberNotification() {},
    displayName: name => name,
    roleOf: () => 'member',
    isMemberNotificationsEnabled: () => true,
    withChatPersistenceTransaction: work => work(),
    crypto: { randomUUID: () => 'generated-subscription', randomBytes: () => Buffer.from('123456') },
    saveAsync: async () => true,
    subscriptionAudit(actor, action, target, details) {
      db.adminAuditLogs = [{ actor: actor.name, action, target, details }, ...(db.adminAuditLogs || [])].slice(0, 500);
      audit.push(action);
    },
    logger: { error() {} },
    ...overrides.deps
  };
  registerSubscriptionRoutes(app, deps);
  const response = () => ({
    statusCode: 200, headers: {}, body: undefined,
    status(code) { this.statusCode = code; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    json(value) { this.body = value; return this; }
  });
  async function call(method, path, req = {}) {
    const handlers = routes.get(`${method} ${path}`);
    assert.ok(handlers, `Missing route ${method} ${path}`);
    const res = response();
    await handlers[handlers.length - 1]({ body: {}, params: {}, query: {}, ...req }, res);
    return res;
  }
  return { routes, db, deps, audit, call };
}


test('custom rank definitions are available for subscription plans and assignments', async () => {
  const { call, db } = setup({
    db: {
      rankDefinitions: [
        { id: 'super-red', name: 'السوبر الأحمر', level: 400, permissions: ['panel_access'] },
        { id: 'custom-chatmaster', name: 'chatmaster', level: 9999, permissions: ['panel_access', 'users_view'] }
      ]
    }
  });
  const user = { name: 'admin', permissions: ['subscriptions_manage', 'panel_access', 'users_view'] };
  const created = await call('POST', '/api/admin/subscriptions/plans', {
    user, body: { name: 'خطة chatmaster', rankId: 'custom-chatmaster', days: 30 }
  });
  assert.equal(created.statusCode, 200);
  assert.equal(created.body.plan.rankId, 'custom-chatmaster');
  const assigned = await call('POST', '/api/admin/subscriptions/assign', {
    user, body: { name: 'Alice', planId: created.body.plan.id }
  });
  assert.equal(assigned.statusCode, 200);
  assert.equal(db.profiles.Alice.rank, 'custom-chatmaster');
  assert.equal(assigned.body.subscription.rankId, 'custom-chatmaster');
});

test('registers all existing subscription administration endpoints unchanged', () => {
  const { routes } = setup();
  assert.deepEqual([...routes.keys()], [
    'GET /api/admin/subscriptions',
    'POST /api/admin/subscriptions/plans',
    'DELETE /api/admin/subscriptions/plans/:id',
    'POST /api/admin/subscriptions/assign',
    'POST /api/admin/subscriptions/cancel'
  ]);
});

test('subscription list is permission-gated, uncached, sorted, and reports duplicate active accounts', async () => {
  const { call } = setup({
    db: { subscriptions: [
      { id: 'a1', name: 'Alice', status: 'active', expiresAt: Date.now() + 100000, updatedAt: 1 },
      { id: 'a2', name: ' alice ', status: 'active', expiresAt: Date.now() + 100000, updatedAt: 2 }
    ] }
  });
  const denied = await call('GET', '/api/admin/subscriptions', { user: { name: 'staff' } });
  assert.equal(denied.statusCode, 403);
  const allowed = await call('GET', '/api/admin/subscriptions', { user: { name: 'staff', permissions: ['subscriptions_manage'] } });
  assert.equal(allowed.statusCode, 200);
  assert.equal(allowed.headers['Cache-Control'], 'no-store');
  assert.equal(allowed.body.subscriptions[0].id, 'a2');
  assert.equal(allowed.body.subscriptionDiagnostics.duplicateActiveAccounts[0].count, 2);
});

test('plan validation and failed durable saves preserve the original plan and audit collections', async () => {
  const originalPlans = [{ id: 'legacy', name: 'Legacy', days: 7 }];
  const originalAudit = [{ id: 'existing' }];
  const { call, db } = setup({
    db: { subscriptionPlans: originalPlans, adminAuditLogs: originalAudit },
    deps: { saveAsync: async () => { throw new Error('disk unavailable'); } }
  });
  const user = { name: 'admin', permissions: ['subscriptions_manage'] };
  for (const days of [0, -1, 1.5, 3651, 'not-a-number']) {
    const invalid = await call('POST', '/api/admin/subscriptions/plans', { user, body: { name: 'Valid plan', days } });
    assert.equal(invalid.statusCode, 400, `invalid plan duration should be rejected: ${days}`);
  }
  assert.equal(db.subscriptionPlans, originalPlans);
  assert.equal(db.adminAuditLogs, originalAudit);
  const failed = await call('POST', '/api/admin/subscriptions/plans', { user, body: { name: 'Monthly', rankId: 'super-red', days: 30 } });
  assert.equal(failed.statusCode, 500);
  assert.equal(db.subscriptionPlans, originalPlans);
  assert.equal(db.adminAuditLogs, originalAudit);
});

test('assignment renews the existing account record and grants the selected super rank without granting VIP', async () => {
  const now = Date.now();
  const existing = { id: 'sub-1', name: 'Alice', status: 'active', expiresAt: now + 86400000, history: [] };
  const { call, db } = setup({
    db: {
      subscriptions: [existing],
      subscriptionPlans: [{ id: 'monthly', name: 'شهري', rankId: 'super-red', days: 30, enabled: true }]
    }
  });
  const res = await call('POST', '/api/admin/subscriptions/assign', {
    user: { name: 'admin', permissions: ['subscriptions_manage', 'panel_access'] },
    body: { name: 'Alice', planId: 'monthly' }
  });
  assert.equal(res.statusCode, 200);
  assert.equal(db.subscriptions.length, 1);
  assert.equal(res.body.subscription.id, 'sub-1');
  assert.equal(res.body.subscription.expiresAt > now + 30 * 86400000, true);
  assert.equal(db.profiles.Alice.rank, 'super-red');
  assert.equal(db.profiles.Alice.rankSubscriptionId, 'sub-1');
  assert.equal(db.profiles.Alice.rankUntil, res.body.subscription.expiresAt);
  assert.equal(db.profiles.Alice.vipSubscriptionId, undefined);
  assert.equal(db.profiles.Alice.vipManualUntil, undefined);
  assert.equal(res.body.subscription.rankId, 'super-red');
  assert.equal(res.body.subscription.grantsVip, undefined);
  assert.equal(res.body.subscription.durationDays, 30);
});

test('assignment rejects invalid explicit durations without changing subscriptions or VIP state', async () => {
  const { call, db } = setup({
    db: { subscriptionPlans: [{ id: 'monthly', name: 'شهري', rankId: 'super-red', days: 30, enabled: true }] }
  });
  const user = { name: 'admin', permissions: ['subscriptions_manage', 'panel_access'] };
  for (const days of [0, -1, 1.5, 3651, 'not-a-number']) {
    const result = await call('POST', '/api/admin/subscriptions/assign', {
      user, body: { name: 'Alice', planId: 'monthly', days }
    });
    assert.equal(result.statusCode, 400, `invalid assignment duration should be rejected: ${days}`);
  }
  assert.deepEqual(db.subscriptions, []);
  assert.deepEqual(db.profiles, {});
});

test('cancellation requires an exact ID for duplicate active terms and clears only its linked VIP grant', async () => {
  const now = Date.now();
  const { call, db } = setup({
    db: {
      subscriptions: [
        { id: 'sub-a', name: 'Alice', status: 'active', expiresAt: now + 100000, rankId: 'super-red', planName: 'A', history: [] },
        { id: 'sub-b', name: 'Alice', status: 'active', expiresAt: now + 200000, rankId: 'super-white', planName: 'B', history: [] }
      ],
      profiles: { Alice: { rank: 'super-white', rankSubscriptionId: 'sub-b', rankUntil: now + 200000, vipManualUntil: now + 300000, vipGrantedAt: now, vipGrantedBy: 'admin' } }
    }
  });
  const user = { name: 'admin', permissions: ['subscriptions_manage'] };
  const ambiguous = await call('POST', '/api/admin/subscriptions/cancel', { user, body: { name: 'Alice' } });
  assert.equal(ambiguous.statusCode, 409);
  const cancelled = await call('POST', '/api/admin/subscriptions/cancel', { user, body: { name: 'Alice', subscriptionId: 'sub-b' } });
  assert.equal(cancelled.statusCode, 200);
  assert.equal(db.subscriptions[0].status, 'active');
  assert.equal(db.subscriptions[1].status, 'cancelled');
  assert.equal(db.profiles.Alice.rank, 'none');
  assert.equal(db.profiles.Alice.rankSubscriptionId, undefined);
  assert.equal(db.profiles.Alice.vipManualUntil, now + 300000, 'cancelling a rank subscription must not revoke an independent VIP gift');
  assert.equal(db.subscriptions[1].history[0].action, 'cancel');
});


test('rank assignment rechecks that the recipient still exists and is not the owner inside the persistence transaction', async () => {
  const ownerTransition = setup({
    db: {
      subscriptionPlans: [{ id: 'plan-1', name: 'Monthly', rankId: 'super-red', days: 30, enabled: true }]
    },
    deps: {
      withChatPersistenceTransaction: async work => {
        db.users.Alice.role = 'owner';
        return work();
      }
    }
  });
  const denied = await ownerTransition.call('POST', '/api/admin/subscriptions/assign', {
    user: { name: 'admin', permissions: ['subscriptions_manage', 'panel_access'] },
    body: { name: 'Alice', planId: 'plan-1' }
  });
  assert.equal(denied.statusCode, 403);
  assert.deepEqual(ownerTransition.db.profiles, {});
  assert.deepEqual(ownerTransition.db.subscriptions, []);

  const removed = setup({
    db: {
      subscriptionPlans: [{ id: 'plan-1', name: 'Monthly', rankId: 'super-red', days: 30, enabled: true }]
    },
    deps: {
      withChatPersistenceTransaction: async work => {
        delete db.users.Alice;
        return work();
      }
    }
  });
  const missing = await removed.call('POST', '/api/admin/subscriptions/assign', {
    user: { name: 'admin', permissions: ['subscriptions_manage', 'panel_access'] },
    body: { name: 'Alice', planId: 'plan-1' }
  });
  assert.equal(missing.statusCode, 404);
  assert.deepEqual(removed.db.profiles, {});
  assert.deepEqual(removed.db.subscriptions, []);
});

test('all subscription mutations reject permission revoked while waiting for persistence', async () => {
  const cases = [
    {
      method: 'POST', path: '/api/admin/subscriptions/plans',
      body: { name: 'Monthly', rankId: 'super-red', days: 30 }
    },
    {
      method: 'DELETE', path: '/api/admin/subscriptions/plans/:id',
      params: { id: 'plan-1' },
      db: { subscriptionPlans: [{ id: 'plan-1', name: 'Monthly', days: 30 }] }
    },
    {
      method: 'POST', path: '/api/admin/subscriptions/assign',
      body: { name: 'Alice', planId: 'plan-1' },
      db: { subscriptionPlans: [{ id: 'plan-1', name: 'Monthly', rankId: 'super-red', days: 30, enabled: true }] }
    },
    {
      method: 'POST', path: '/api/admin/subscriptions/cancel',
      body: { name: 'Alice' },
      db: { subscriptions: [{ id: 'sub-1', name: 'Alice', status: 'active', expiresAt: Date.now() + 60000 }] }
    }
  ];

  for (const scenario of cases) {
    let checks = 0, saves = 0;
    const h = setup({
      db: scenario.db,
      deps: {
        hasPermission: (_user, permission) => permission === 'subscriptions_manage' && ++checks === 1,
        async saveAsync() { saves++; return true; }
      }
    });
    const previousPlans = h.db.subscriptionPlans;
    const previousSubscriptions = h.db.subscriptions;
    const previousAudit = h.db.adminAuditLogs;
    const result = await h.call(scenario.method, scenario.path, {
      user: { name: 'staff' },
      body: scenario.body || {},
      params: scenario.params || {}
    });
    assert.equal(result.statusCode, 403, scenario.path);
    assert.equal(checks, 2, scenario.path);
    assert.equal(saves, 0, scenario.path);
    assert.equal(h.db.subscriptionPlans, previousPlans, scenario.path);
    assert.equal(h.db.subscriptions, previousSubscriptions, scenario.path);
    assert.equal(h.db.adminAuditLogs, previousAudit, scenario.path);
    assert.deepEqual(h.audit, [], scenario.path);
  }
});


test('subscription list projects reference duration, remaining days and member decoration columns', async () => {
  const now = Date.now();
  const h = setup({
    db: {
      subscriptionPlans: [{ id: 'monthly', name: 'شهري', days: 30 }],
      subscriptions: [{
        id: 'sub-1', name: 'Alice', planId: 'monthly', planName: 'شهري',
        status: 'active', startsAt: now - 2 * 86400000, expiresAt: now + 28 * 86400000
      }],
      profiles: { Alice: { displayName: 'زخرفة أليس' } }
    }
  });
  const result = await h.call('GET', '/api/admin/subscriptions', {
    user: { name: 'admin', permissions: ['subscriptions_manage'] }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.subscriptions[0].decoration, 'زخرفة أليس');
  assert.equal(result.body.subscriptions[0].durationDays, 30);
  assert.ok(result.body.subscriptions[0].remainingDays >= 27);
  assert.ok(result.body.subscriptions[0].remainingDays <= 28);
});

test('plan creation requires a valid super-rank and never stores a VIP grant switch', async () => {
  const { call, db } = setup();
  const user = { name: 'admin', permissions: ['subscriptions_manage'] };
  const missing = await call('POST', '/api/admin/subscriptions/plans', { user, body: { name: 'VIP month', days: 30 } });
  assert.equal(missing.statusCode, 400);
  const invalid = await call('POST', '/api/admin/subscriptions/plans', { user, body: { name: 'Bad rank', rankId: 'vip', days: 30 } });
  assert.equal(invalid.statusCode, 400);
  const adminRole = await call('POST', '/api/admin/subscriptions/plans', { user, body: { name: 'Admin role', rankId: 'admin-full', days: 30 } });
  assert.equal(adminRole.statusCode, 400, 'administrative roles are never subscription products');
  const valid = await call('POST', '/api/admin/subscriptions/plans', { user, body: { name: 'Super month', rankId: 'super-red', days: 30, grantsVip: true } });
  assert.equal(valid.statusCode, 200);
  assert.equal(valid.body.plan.rankId, 'super-red');
  assert.equal(valid.body.plan.grantsVip, undefined);
});

test('subscription assignment cannot grant rank permissions the administrator does not hold', async () => {
  const { call, db } = setup({
    db: { subscriptionPlans: [{ id: 'white', name: 'White', rankId: 'super-white', days: 30, enabled: true }] }
  });
  const result = await call('POST', '/api/admin/subscriptions/assign', {
    user: { name: 'staff', permissions: ['subscriptions_manage', 'panel_access'] },
    body: { name: 'Alice', planId: 'white' }
  });
  assert.equal(result.statusCode, 403);
  assert.deepEqual(db.subscriptions, []);
  assert.deepEqual(db.profiles, {});
});
