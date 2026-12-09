'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoginAuditRecorder, hashDeviceIdentifier } = require('../lib/auth/login-audit-recorder');

function fixture({ history, failSave = false, ip = '203.0.113.47', agent = 'test-agent' } = {}) {
  const database = { users: { member: { created: 1000 } }, profiles: { member: { displayName: 'member-decoration' } } };
  if (history !== undefined) database.loginHistory = history;
  const calls = { saves: 0, errors: [] };
  const service = createLoginAuditRecorder({
    getDatabase: () => database,
    saveAsync: async () => {
      calls.saves++;
      if (failSave) throw new Error('disk unavailable');
    },
    resolveRequestIp: () => ip,
    randomUUID: () => 'event-id',
    now: () => 123456,
    logger: { error: (...args) => calls.errors.push(args) }
  });
  const req = { get: name => name === 'user-agent' ? agent : undefined };
  return { database, calls, service, req };
}

test('records a successful login with privacy-reduced IPv4 and bounded fields', async () => {
  const old = [{ id: 'older' }];
  const state = fixture({ history: old, agent: 'a'.repeat(220) });
  await state.service.recordLoginEvent(state.req, 'm'.repeat(40), 'member', 'normal');
  assert.equal(state.database.loginHistory.length, 2);
  assert.deepEqual(state.database.loginHistory[0], {
    id: 'event-id',
    at: 123456,
    name: 'm'.repeat(32),
    decoration: 'm'.repeat(32),
    type: 'member',
    mode: 'normal',
    status: 'success',
    ip: '203.0.113.0',
    clientIp: '203.0.113.47',
    agent: 'a'.repeat(180)
  });
  assert.equal(state.database.loginHistory[1], old[0]);
  assert.equal(state.calls.saves, 1);
});

test('records failed password attempts with privacy-reduced IP and no credential material', async () => {
  const state = fixture({ ip: '203.0.113.47', agent: 'mobile-browser' });
  await state.service.recordLoginFailure(state.req, 'unknown-member', 'member', 'normal');
  assert.deepEqual(state.database.loginHistory[0], {
    id: 'event-id',
    at: 123456,
    name: 'unknown-member',
    decoration: 'unknown-member',
    type: 'member',
    mode: 'normal',
    status: 'failed',
    ip: '203.0.113.0',
    clientIp: '203.0.113.47',
    agent: 'mobile-browser'
  });
  assert.equal(state.calls.saves, 1);
  assert.equal(Object.hasOwn(state.database.users.member, 'lastLoginAt'), false);
  assert.equal(JSON.stringify(state.database.loginHistory).includes('password'), false);
});

test('failed login audit persistence rolls back the previous history collection', async () => {
  const previous = [{ id: 'previous' }];
  const state = fixture({ history: previous, failSave: true });
  await assert.rejects(state.service.recordLoginFailure(state.req, 'member'), /disk unavailable/);
  assert.equal(state.database.loginHistory, previous);
  assert.equal(state.calls.errors.length, 1);
});

test('persists last-login time on registered account logins but not registration events', async () => {
  const state = fixture();
  await state.service.recordLoginEvent(state.req, 'member', 'member', 'normal');
  assert.equal(state.database.users.member.lastLoginAt, 123456);

  const registration = fixture();
  await registration.service.recordLoginEvent(registration.req, 'member', 'member', 'register');
  assert.equal(Object.hasOwn(registration.database.users.member, 'lastLoginAt'), false);
});

test('rolls back last-login time when login audit persistence fails', async () => {
  const state = fixture({ failSave: true });
  state.database.users.member.lastLoginAt = 9876;
  await assert.rejects(state.service.recordLoginEvent(state.req, 'member', 'member', 'normal'), /disk unavailable/);
  assert.equal(state.database.users.member.lastLoginAt, 9876);
});

test('reduces IPv6 addresses before persisting the audit event', async () => {
  const state = fixture({ ip: '2001:db8:abcd:1234:5678::1' });
  await state.service.recordLoginEvent(state.req, 'member', 'member');
  assert.equal(state.database.loginHistory[0].ip, '2001:db8:abcd:1234::');
});

test('handles compressed IPv6 addresses without retaining host bits', async () => {
  const compressed = fixture({ ip: '2001:db8::1' });
  await compressed.service.recordLoginEvent(compressed.req, 'member', 'member');
  assert.equal(compressed.database.loginHistory[0].ip, '2001:db8:0:0::');

  const embeddedIpv4 = fixture({ ip: '2001:db8::192.0.2.129' });
  await embeddedIpv4.service.recordLoginEvent(embeddedIpv4.req, 'member', 'member');
  assert.equal(embeddedIpv4.database.loginHistory[0].ip, '2001:db8:0:0::');
});

test('caps login history at one thousand entries', async () => {
  const state = fixture({ history: Array.from({ length: 1000 }, (_, id) => ({ id })) });
  await state.service.recordLoginEvent(state.req, 'member', 'member');
  assert.equal(state.database.loginHistory.length, 1000);
  assert.equal(state.database.loginHistory[0].id, 'event-id');
});

test('rolls back login history when durable persistence fails', async () => {
  const previous = [{ id: 'previous' }];
  const state = fixture({ history: previous, failSave: true });
  await assert.rejects(
    state.service.recordLoginEvent(state.req, 'member', 'member'),
    /disk unavailable/
  );
  assert.equal(state.database.loginHistory, previous);
  assert.equal(state.calls.errors.length, 1);
});

test('removes newly created history when persistence fails without prior history', async () => {
  const state = fixture({ failSave: true });
  await assert.rejects(state.service.recordLoginEvent(state.req, 'member', 'member'));
  assert.equal(Object.hasOwn(state.database, 'loginHistory'), false);
});

test('requires the collaborators needed for durable audit recording', () => {
  assert.throws(() => createLoginAuditRecorder(), /login audit dependencies/);
});

test('stores only a SHA-256 hash of a valid browser identity on successful login events', async () => {
  const deviceId = '123e4567-e89b-42d3-a456-426614174000';
  const state = fixture();
  state.req.body = { deviceId };
  await state.service.recordLoginEvent(state.req, 'member', 'member', 'normal');
  const stored = state.database.loginHistory[0].deviceKeyHash;
  assert.equal(stored, hashDeviceIdentifier(deviceId));
  assert.match(stored, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(state.database.loginHistory).includes(deviceId), false);
  assert.equal(hashDeviceIdentifier('not-a-device-id'), '');
});

test('does not add a browser identity hash when the client identifier is malformed or absent', async () => {
  const malformed = fixture();
  malformed.req.body = { deviceId: 'client-fingerprint-raw' };
  await malformed.service.recordLoginEvent(malformed.req, 'member', 'member', 'normal');
  assert.equal(Object.hasOwn(malformed.database.loginHistory[0], 'deviceKeyHash'), false);

  const absent = fixture();
  await absent.service.recordLoginEvent(absent.req, 'member', 'member', 'normal');
  assert.equal(Object.hasOwn(absent.database.loginHistory[0], 'deviceKeyHash'), false);
});
