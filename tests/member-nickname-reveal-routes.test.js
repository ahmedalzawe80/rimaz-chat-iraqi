'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMemberNicknameRevealRoutes } = require('../lib/admin/member-nickname-reveal-routes');

function fixture({ allowed = true, actor = { name: 'admin', role: 'admin' }, higher = [] } = {}) {
  const routes = new Map();
  const db = {
    users: { target: {}, linked: {}, separate: {}, ranked: {}, owner: {} },
    guests: { visitor: {} },
    profiles: { target: { displayName: 'Target Decor' }, linked: { displayName: 'Linked Decor' } },
    loginHistory: []
  };
  const app = { get(path, ...handlers) { routes.set(path, handlers); } };
  const denied = [];
  registerMemberNicknameRevealRoutes(app, {
    requireAdmin: (_req, _res, next) => next(),
    hasPermission: (_user, permission) => allowed && permission === 'member_nicknames_view',
    isOwner: user => user?.role === 'owner',
    isOwnerName: name => String(name || '').toLowerCase() === 'owner',
    denyHigherRankTarget: (_user, name, res) => {
      if (!higher.includes(String(name).toLowerCase())) return false;
      res.status(403).json({ error: 'higher rank' });
      denied.push(name);
      return true;
    },
    higherRankTargetError: (_user, name) => higher.includes(String(name).toLowerCase()),
    keyName: value => String(value || '').trim().toLowerCase(),
    db
  });
  async function invoke(name, user = actor) {
    const handlers = routes.get('/api/admin/member-nicknames/:name');
    const result = { statusCode: 200, headers: {}, body: null };
    const res = {
      status(code) { result.statusCode = code; return this; },
      set(name, value) { result.headers[name] = value; return this; },
      json(body) { result.body = body; return this; }
    };
    await handlers[1]({ params: { name }, user }, res);
    return result;
  }
  return { db, invoke, denied };
}

const hashA = 'a'.repeat(64);
const hashB = 'b'.repeat(64);

test('reveals only successful accounts that share the same browser identity', async () => {
  const h = fixture({ higher: ['ranked'] });
  h.db.loginHistory = [
    { name: 'target', type: 'member', status: 'success', mode: 'normal', at: 300, deviceKeyHash: hashA },
    { name: 'linked', type: 'member', status: 'success', mode: 'normal', at: 200, deviceKeyHash: hashA },
    { name: 'visitor', type: 'guest', status: 'success', mode: 'guest', at: 150, deviceKeyHash: hashA },
    { name: 'separate', type: 'member', status: 'success', mode: 'normal', at: 400, deviceKeyHash: hashB },
    { name: 'ranked', type: 'member', status: 'success', mode: 'normal', at: 500, deviceKeyHash: hashA },
    { name: 'hidden', type: 'member', status: 'success', mode: 'hidden', at: 600, deviceKeyHash: hashA },
    { name: 'failed', type: 'member', status: 'failed', mode: 'normal', at: 700, deviceKeyHash: hashA }
  ];
  const result = await h.invoke('target');
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.deviceCount, 1);
  assert.equal(result.body.accountCount, 3);
  assert.deepEqual(result.body.accounts.map(item => item.name), ['target', 'linked', 'visitor']);
  assert.equal(result.body.devices[0].accountCount, 3);
  assert.ok(result.body.accounts.every(item => item.deviceMatches === 1));
  assert.equal(JSON.stringify(result.body).includes(hashA), false);
  assert.equal(result.headers['Cache-Control'], 'no-store');
});

test('does not reveal hidden or ghost login identities to non-owners', async () => {
  const h = fixture();
  h.db.loginHistory = [
    { name: 'target', type: 'member', status: 'success', mode: 'normal', at: 300, deviceKeyHash: hashA },
    { name: 'linked', type: 'member', status: 'success', mode: 'ghost', at: 200, deviceKeyHash: hashA }
  ];
  const result = await h.invoke('target');
  assert.equal(result.body.accountCount, 1);
  assert.deepEqual(result.body.accounts.map(item => item.name), ['target']);
});

test('owner can inspect hidden sessions while higher-ranked linked accounts stay protected from staff', async () => {
  const h = fixture({ higher: ['ranked'] });
  h.db.loginHistory = [
    { name: 'target', type: 'member', status: 'success', mode: 'normal', at: 300, deviceKeyHash: hashA },
    { name: 'ranked', type: 'member', status: 'success', mode: 'normal', at: 250, deviceKeyHash: hashA },
    { name: 'hidden', type: 'member', status: 'success', mode: 'hidden', at: 200, deviceKeyHash: hashA }
  ];
  const staffResult = await h.invoke('target');
  assert.deepEqual(staffResult.body.accounts.map(item => item.name), ['target']);
  const ownerResult = await h.invoke('target', { name: 'owner', role: 'owner' });
  assert.deepEqual(ownerResult.body.accounts.map(item => item.name), ['target', 'ranked', 'hidden']);
});

test('rejects attempts to reveal a higher-ranked target or the site owner', async () => {
  const h = fixture({ higher: ['ranked'] });
  assert.equal((await h.invoke('ranked')).statusCode, 403);
  assert.equal((await h.invoke('owner')).statusCode, 403);
  assert.deepEqual(h.denied, ['ranked']);
});

test('requires the dedicated reveal permission and reports when no browser identity has been recorded', async () => {
  const denied = fixture({ allowed: false });
  assert.equal((await denied.invoke('target')).statusCode, 403);

  const empty = fixture();
  const result = await empty.invoke('target');
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.deviceCount, 0);
  assert.equal(result.body.accountCount, 0);
  assert.match(result.body.message, /لا توجد بيانات ارتباط/);
  assert.match(result.body.notice, /ليس بصمة مادية للجهاز/);
  assert.match(result.body.notice, /قد يستخدم أكثر من شخص المتصفح نفسه/);
});

test('validates the target name and requires an existing member or guest', async () => {
  const h = fixture();
  assert.equal((await h.invoke('')).statusCode, 400);
  assert.equal((await h.invoke('unknown')).statusCode, 404);
});
