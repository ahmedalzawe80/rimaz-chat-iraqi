'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAdminActivityFields, resolveAdminActivityLabel } = require('../lib/admin/activity-log-policy');

test('labels reference room lifecycle and message events', () => {
  assert.equal(resolveAdminActivityLabel('POST', '/api/admin/room', { name: 'تجريبي' }), 'إنشاء غرفة');
  assert.equal(resolveAdminActivityLabel('PATCH', '/api/admin/room/r1'), 'تعديل غرفة');
  assert.equal(resolveAdminActivityLabel('DELETE', '/api/admin/room/r1'), 'حذف غرفة');
  assert.equal(resolveAdminActivityLabel('DELETE', '/api/admin/message/m1'), 'مسح رسالة عامة');
});

test('labels member actions without persisting client-supplied free-form action text', () => {
  assert.equal(resolveAdminActivityLabel('POST', '/api/admin/member-action', { action: 'grant-like' }), 'تعديل إعجابات العضو');
  assert.equal(resolveAdminActivityLabel('POST', '/api/admin/member-action', { action: 'mute' }), 'إسكات العضو');
});

test('projects the acting member, affected member, room and already anonymized IP into explicit fields', () => {
  const fields = buildAdminActivityFields({
    method: 'POST',
    path: '/api/admin/member-action',
    body: { action: 'mute', name: 'target', room: 'r1' },
    actor: 'moderator',
    rooms: [{ id: 'r1', name: 'غرفة الأصدقاء' }],
    ip: '203.0.113.0'
  });
  assert.deepEqual(fields, {
    eventLabel: 'إسكات العضو',
    member: 'moderator',
    secondMember: 'target',
    room: 'غرفة الأصدقاء',
    ip: '203.0.113.0'
  });
});

test('room administration records room owner and name without misclassifying room name as a member', () => {
  const fields = buildAdminActivityFields({
    method: 'PATCH',
    path: '/api/admin/room/r1',
    body: {},
    actor: 'admin',
    roomRecord: { id: 'r1', name: 'تجريبي', owner: 'room-owner' },
    ip: '198.51.100.0'
  });
  assert.equal(fields.eventLabel, 'تعديل غرفة');
  assert.equal(fields.member, 'admin');
  assert.equal(fields.secondMember, 'room-owner');
  assert.equal(fields.room, 'تجريبي');
});

test('moderation and message deletion resolve the affected member from trusted server records', () => {
  const moderation = buildAdminActivityFields({
    method: 'POST', path: '/api/admin/kick', body: { name: 'target' }, actor: 'moderator', ip: '203.0.113.0'
  });
  assert.equal(moderation.secondMember, 'target');
  const message = buildAdminActivityFields({
    method: 'DELETE', path: '/api/admin/message/m1', body: {}, actor: 'moderator',
    targetRecord: { from: 'message-author', room: 'r1' }, rooms: [{ id: 'r1', name: 'غرفة عامة' }]
  });
  assert.equal(message.eventLabel, 'مسح رسالة عامة');
  assert.equal(message.secondMember, 'message-author');
  assert.equal(message.room, 'غرفة عامة');
});

test('new room creation records its name as the room and the actor as the room owner', () => {
  const fields = buildAdminActivityFields({
    method: 'POST',
    path: '/api/admin/room',
    body: { name: 'تجريبي' },
    actor: 'creator',
    ip: '203.0.113.0'
  });
  assert.equal(fields.room, 'تجريبي');
  assert.equal(fields.secondMember, 'creator');
});
