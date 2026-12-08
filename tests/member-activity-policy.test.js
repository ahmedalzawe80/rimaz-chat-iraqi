'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { projectLatestMemberActivity } = require('../lib/admin/member-activity-policy');
const { normalizeIp } = require('../lib/client-ip');
const { anonymizeIpAddress } = require('../lib/auth/login-audit-recorder');

const keyName = value => String(value || '').trim().toLowerCase();

test('member activity returns only the latest successful registered-member login with a masked IP', () => {
  const rows = projectLatestMemberActivity([
    { name: 'Alice', type: 'member', status: 'success', at: 100, ip: '203.0.113.47', agent: 'old browser' },
    { name: 'alice', type: 'member', status: 'failed', at: 300, ip: '203.0.113.49', agent: 'failed attempt' },
    { name: 'Bob', type: 'guest', status: 'success', at: 250, ip: '198.51.100.9', agent: 'guest browser' },
    { name: 'Alice', type: 'member', status: 'success', at: 200, ip: '203.0.113.48', agent: 'new browser' },
    { name: 'Unknown', type: 'member', status: 'success', at: 150, ip: 'not-an-ip', agent: 'x'.repeat(220), password: 'never expose' }
  ], { keyName, normalizeIp, anonymizeIpAddress });
  assert.deepEqual(rows, [
    { name: 'Alice', at: 200, ip: '203.0.113.0', agent: 'new browser' },
    { name: 'Unknown', at: 150, ip: '', agent: 'x'.repeat(180) }
  ]);
  assert.equal(Object.hasOwn(rows[0], 'password'), false);
});

test('member activity hides hidden and ghost login records from delegated admins', () => {
  const history = [
    { name: 'hidden-member', type: 'member', mode: 'hidden', status: 'success', at: 300, ip: '203.0.113.4' },
    { name: 'ghost-member', type: 'member', mode: 'ghost', status: 'success', at: 200, ip: '203.0.113.5' },
    { name: 'normal-member', type: 'member', mode: 'normal', status: 'success', at: 100, ip: '203.0.113.6' }
  ];
  const delegated = projectLatestMemberActivity(history, { keyName, normalizeIp, anonymizeIpAddress });
  assert.deepEqual(delegated.map(row => row.name), ['normal-member']);
  const owner = projectLatestMemberActivity(history, { keyName, normalizeIp, anonymizeIpAddress, includeHidden: true });
  assert.deepEqual(owner.map(row => row.name), ['hidden-member', 'ghost-member', 'normal-member']);
});

test('member activity handles empty data, malformed rows and bounded output', () => {
  const rows = projectLatestMemberActivity([
    null, 'invalid', { name: 'a', type: 'member', at: 1, ip: '192.0.2.9' },
    { name: 'b', type: 'member', at: 2, ip: '192.0.2.10' }
  ], { keyName, normalizeIp, anonymizeIpAddress, limit: 1 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'b');
  assert.deepEqual(projectLatestMemberActivity(null, { keyName, normalizeIp, anonymizeIpAddress }), []);
  assert.throws(() => projectLatestMemberActivity([], {}), /member activity projection/);
});
