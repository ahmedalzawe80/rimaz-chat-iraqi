'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getAdminAuditActionLabel } = require('../lib/admin/audit-action-label');

test('room actions use the human-readable status labels shown in the reference cases table', () => {
  assert.equal(getAdminAuditActionLabel({ method: 'POST', path: '/api/admin/room', body: { name: 'غرفة تجريبية' } }), 'إنشاء غرفة');
  assert.equal(getAdminAuditActionLabel({ method: 'PATCH', path: '/api/admin/room/room-1', body: { name: 'غرفة معدلة' } }), 'تعديل غرفة');
  assert.equal(getAdminAuditActionLabel({ method: 'DELETE', path: '/api/admin/room/room-1' }), 'حذف غرفة');
});

test('member, message, wall, likes and permission operations use readable status labels', () => {
  assert.equal(getAdminAuditActionLabel({ method: 'POST', path: '/api/admin/member-action', body: { action: 'grant-vip' } }), 'توثيق عضوية');
  assert.equal(getAdminAuditActionLabel({ method: 'POST', path: '/api/admin/member-action', body: { action: 'grant-like' } }), 'تعديل إعجابات');
  assert.equal(getAdminAuditActionLabel({ method: 'POST', path: '/api/admin/member-action', body: { action: 'reset-likes' } }), 'تعديل إعجابات');
  assert.equal(getAdminAuditActionLabel({ method: 'DELETE', path: '/api/admin/message/message-1' }), 'مسح رسالة عامة');
  assert.equal(getAdminAuditActionLabel({ method: 'DELETE', path: '/api/admin/wall/post-1' }), 'حذف منشور');
  assert.equal(getAdminAuditActionLabel({ method: 'PUT', path: '/api/admin/rank-permissions', body: {} }), 'تعديل صلاحية');
  assert.equal(getAdminAuditActionLabel({ method: 'PUT', path: '/api/admin/permissions', body: { rank: 'member' } }), 'تعديل صلاحية');
  assert.equal(getAdminAuditActionLabel({ method: 'PUT', path: '/api/admin/ranks/rank-1', body: {} }), 'تعديل صلاحية');
});

test('unmapped operations retain a bounded explicit action before falling back to method and path', () => {
  assert.equal(getAdminAuditActionLabel({ method: 'POST', path: '/api/admin/custom', body: { action: 'custom operation' } }), 'custom operation');
  assert.equal(getAdminAuditActionLabel({ method: 'POST', path: '/api/admin/custom' }), 'POST /api/admin/custom');
});
