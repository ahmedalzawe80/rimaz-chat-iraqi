'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { cloneDatabaseSnapshot } = require('../lib/persistence/database-snapshot');

test('clones nested objects and arrays without sharing mutable references', () => {
  const source = { account: { name: 'Member' }, items: [{ value: 1 }] };
  const copy = cloneDatabaseSnapshot(source);
  assert.equal(copy.account.name, source.account.name);
  assert.equal(copy.items[0].value, source.items[0].value);
  assert.equal(Object.getPrototypeOf(copy), null);
  assert.equal(Object.getPrototypeOf(copy.account), null);
  assert.equal(Object.getPrototypeOf(copy.items[0]), null);
  assert.notEqual(copy, source);
  assert.notEqual(copy.account, source.account);
  assert.notEqual(copy.items, source.items);
  assert.notEqual(copy.items[0], source.items[0]);
  copy.account.name = 'Changed';
  copy.items[0].value = 2;
  assert.equal(source.account.name, 'Member');
  assert.equal(source.items[0].value, 1);
});

test('preserves circular and shared references within the cloned graph', () => {
  const shared = { value: 7 };
  const source = { first: shared, second: shared };
  source.self = source;
  const copy = cloneDatabaseSnapshot(source);
  assert.equal(copy.self, copy);
  assert.equal(copy.first, copy.second);
  assert.notEqual(copy.first, shared);
});

test('copies buffers and dates into independent values', () => {
  const buffer = Buffer.from('snapshot');
  const date = new Date('2026-12-03T00:00:00.000Z');
  const copy = cloneDatabaseSnapshot({ buffer, date });
  assert.notEqual(copy.buffer, buffer);
  assert.deepEqual(copy.buffer, buffer);
  assert.notEqual(copy.date, date);
  assert.equal(copy.date.getTime(), date.getTime());
});

test('uses plain null-prototype records and keeps enumerable own keys', () => {
  const source = Object.assign(Object.create({ inherited: true }), { own: 1 });
  const copy = cloneDatabaseSnapshot(source);
  assert.equal(Object.getPrototypeOf(copy), null);
  assert.deepEqual(Object.keys(copy), ['own']);
  assert.equal(copy.inherited, undefined);
});

test('returns primitives and null unchanged', () => {
  assert.equal(cloneDatabaseSnapshot(null), null);
  assert.equal(cloneDatabaseSnapshot(0), 0);
  assert.equal(cloneDatabaseSnapshot('value'), 'value');
});
