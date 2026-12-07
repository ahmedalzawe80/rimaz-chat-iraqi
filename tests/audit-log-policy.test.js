'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { projectAuditLogForViewer, projectAuditLogsForViewer } = require('../lib/admin/audit-log-policy');

const sample = {
  id: 'log-1', at: 123, actor: 'moderator', method: 'DELETE', path: '/api/admin/member',
  status: 200, target: 'private-member', action: 'delete-account', details: 'sensitive target and action', secret: 'must never be projected'
};

test('audit viewers without audit_details_view receive metadata but no target/action details', () => {
  const result = projectAuditLogForViewer(sample, false);
  assert.deepEqual(result, {
    id: 'log-1', at: 123, actor: 'moderator', method: 'DELETE', path: '/api/admin/member',
    status: 200, eventLabel: 'delete-account', member: 'moderator', secondMember: '', room: '', ip: '', target: '', action: '', details: ''
  });
  assert.equal(Object.hasOwn(result, 'secret'), false);
});

test('audit_details_view exposes the approved detail fields without leaking arbitrary properties', () => {
  const result = projectAuditLogForViewer(sample, true);
  assert.equal(result.target, 'private-member');
  assert.equal(result.action, 'delete-account');
  assert.equal(result.details, 'sensitive target and action');
  assert.equal(result.member, 'moderator');
  assert.equal(result.secondMember, 'private-member');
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
