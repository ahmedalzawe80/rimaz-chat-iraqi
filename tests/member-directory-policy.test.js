'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveMemberDirectoryIp } = require('../lib/admin/member-directory-policy');

test('member_ip permission can reveal only the current live IP', () => {
  assert.equal(resolveMemberDirectoryIp({ canViewLiveIp: true, liveIp: '203.0.113.7', lastLoginIp: '203.0.113.0' }), '203.0.113.7');
});

test('audit details permission receives only the already anonymized last-login IP', () => {
  assert.equal(resolveMemberDirectoryIp({ canViewAuditIp: true, lastLoginIp: '203.0.113.0' }), '203.0.113.0');
});

test('no IP permission means no address is projected', () => {
  assert.equal(resolveMemberDirectoryIp({ liveIp: '203.0.113.7', lastLoginIp: '203.0.113.0' }), '');
});

test('owner and higher-rank targets remain protected even for IP-authorized staff', () => {
  assert.equal(resolveMemberDirectoryIp({ canViewLiveIp: true, canViewAuditIp: true, isOwner: true, liveIp: '203.0.113.7' }), '');
  assert.equal(resolveMemberDirectoryIp({ canViewLiveIp: true, higherRank: true, liveIp: '203.0.113.7' }), '');
});
