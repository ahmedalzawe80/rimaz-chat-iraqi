'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { prependAdminAuditLog } = require('../lib/admin/audit-log-store');

test('concurrent audit writers prepend to the latest committed list instead of dropping later events', () => {
  const first = { id: 'first', action: 'تعديل إعدادات الموقع' };
  const second = { id: 'second', action: 'إنشاء غرفة' };
  const third = { id: 'third', action: 'طرد عضو' };
  const afterFirst = prependAdminAuditLog([], first);
  const afterSecond = prependAdminAuditLog(afterFirst, second);
  const afterThird = prependAdminAuditLog(afterSecond, third);
  assert.deepEqual(afterThird.map(item => item.id), ['third', 'second', 'first']);
});

test('audit log prepend preserves newest-first order and caps retained history', () => {
  const previous = Array.from({ length: 500 }, (_, index) => ({ id: String(index) }));
  const next = prependAdminAuditLog(previous, { id: 'newest' });
  assert.equal(next.length, 500);
  assert.equal(next[0].id, 'newest');
  assert.equal(next.at(-1).id, '498');
  assert.equal(previous[0].id, '0', 'the source collection is not mutated');
});

test('invalid prior audit data is recovered as a one-entry list', () => {
  const entry = { id: 'recovered' };
  assert.deepEqual(prependAdminAuditLog(null, entry), [entry]);
});
