'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { projectAuditLogForViewer, projectAuditLogsForViewer } = require('../lib/admin/audit-log-policy');

const sample = {
  id: 'log-1', at: 123, actor: 'moderator', method: 'DELETE', path: '/api/admin/member',
  status: 200, ip: '203.0.113.0', target: 'private-member', secondMember: 'second-member', room: 'room-7', action: 'delete-account', details: 'sensitive target and action', secret: 'must never be projected'
};

test('audit viewers without audit_details_view receive metadata but no target/action details', () => {
  const result = projectAuditLogForViewer(sample, false);
  assert.deepEqual(result, {
    id: 'log-1', at: 123, actor: 'moderator', method: 'DELETE', path: '/api/admin/member',
    status: 200, ip: '', target: '', secondMember: '', room: '', action: '', details: ''
  });
  assert.equal(Object.hasOwn(result, 'secret'), false);
});

test('audit_details_view exposes the approved detail fields without leaking arbitrary properties', () => {
  const result = projectAuditLogForViewer(sample, true);
  assert.equal(result.ip, '203.0.113.0');
  assert.equal(result.target, 'private-member');
  assert.equal(result.secondMember, 'second-member');
  assert.equal(result.room, 'room-7');
  assert.equal(result.action, 'delete-account');
  assert.equal(result.details, 'sensitive target and action');
  assert.equal(Object.hasOwn(result, 'secret'), false);
});

test('audit log projection handles invalid collections and entries without mutating source data', () => {
  const source = [sample, null, 'invalid'];
  const result = projectAuditLogsForViewer(source, false);
  assert.equal(result.length, 1);
  assert.equal(result[0].target, '');
  assert.equal(sample.target, 'private-member');
  assert.deepEqual(projectAuditLogsForViewer(null, true), []);
});
