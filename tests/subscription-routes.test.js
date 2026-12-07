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

test('subscription read projects decoration, latest duration and remaining days for the reference table', async () => {
  const now = Date.now();
  const h = setup({
    db: {
      profiles: { Alice: { customDecorationName: 'ذهبية' } },
      subscriptions: [{
        id: 'sub-1', name: 'Alice', planName: 'VIP', status: 'active',
        startsAt: now - 20 * 86400000, expiresAt: now + 10 * 86400000,
        history: [{ at: now - 20 * 86400000, action: 'grant-or-renew', days: 30 }]
      }]
    }
  });
  const result = await h.call('GET', '/api/admin/subscriptions', {
    user: { name: 'admin', permissions: ['subscriptions_manage'] }
  });
  const item = result.body.subscriptions[0];
  assert.equal(item.decoration, 'ذهبية');
  assert.equal(item.durationDays, 30);
  assert.ok(item.remainingDays >= 9 && item.remainingDays <= 10);
  assert.equal(item.statusLabel, 'فعال');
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
  const failed = await call('POST', '/api/admin/subscriptions/plans', { user, body: { name: 'Monthly', days: 30 } });
  assert.equal(failed.statusCode, 500);
  assert.equal(db.subscriptionPlans, originalPlans);
  assert.equal(db.adminAuditLogs, originalAudit);
});

test('assignment renews the existing account record and applies the plan VIP entitlement', async () => {
  const now = Date.now();
  const existing = { id: 'sub-1', name: 'Alice', status: 'active', expiresAt: now + 86400000, history: [] };
  const { call, db } = setup({
    db: {
      subscriptions: [existing],
      subscriptionPlans: [{ id: 'monthly', name: 'شهري', days: 30, enabled: true, grantsVip: true }]
    }
  });
  const res = await call('POST', '/api/admin/subscriptions/assign', {
    user: { name: 'admin', permissions: ['subscriptions_manage'] },
    body: { name: 'Alice', planId: 'monthly' }
  });
  assert.equal(res.statusCode, 200);
  assert.equal(db.subscriptions.length, 1);
  assert.equal(res.body.subscription.id, 'sub-1');
  assert.equal(res.body.subscription.expiresAt > now + 30 * 86400000, true);
  assert.equal(db.profiles.Alice.vipSubscriptionId, 'sub-1');
});

test('assignment rejects invalid explicit durations without changing subscriptions or VIP state', async () => {
  const { call, db } = setup({
    db: { subscriptionPlans: [{ id: 'monthly', name: 'شهري', days: 30, enabled: true, grantsVip: true }] }
  });
  const user = { name: 'admin', permissions: ['subscriptions_manage'] };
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
        { id: 'sub-a', name: 'Alice', status: 'active', expiresAt: now + 100000, grantsVip: true, planName: 'A', history: [] },
        { id: 'sub-b', name: 'Alice', status: 'active', expiresAt: now + 200000, grantsVip: true, planName: 'B', history: [] }
      ],
      profiles: { Alice: { vipSubscriptionId: 'sub-b', vipUntil: now + 200000, vipGrantedAt: now, vipGrantedBy: 'admin' } }
    }
  });
  const user = { name: 'admin', permissions: ['subscriptions_manage'] };
  const ambiguous = await call('POST', '/api/admin/subscriptions/cancel', { user, body: { name: 'Alice' } });
  assert.equal(ambiguous.statusCode, 409);
  const cancelled = await call('POST', '/api/admin/subscriptions/cancel', { user, body: { name: 'Alice', subscriptionId: 'sub-b' } });
  assert.equal(cancelled.statusCode, 200);
  assert.equal(db.subscriptions[0].status, 'active');
  assert.equal(db.subscriptions[1].status, 'cancelled');
  assert.equal(db.profiles.Alice.vipSubscriptionId, undefined);
  assert.equal(db.subscriptions[1].history[0].action, 'cancel');
});
