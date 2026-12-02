'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createTransactionQueue } = require('../lib/persistence/transaction-queue');

test('transactions execute once at a time in submission order', async () => {
  const queue = createTransactionQueue();
  const events = [];
  let releaseFirst;

  const first = queue.run(async () => {
    events.push('first-start');
    await new Promise(resolve => { releaseFirst = resolve; });
    events.push('first-end');
  });
  const second = queue.run(async () => {
    events.push('second-start');
    events.push('second-end');
  });

  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(events, ['first-start']);
  releaseFirst();
  await Promise.all([first, second]);

  assert.deepEqual(events, ['first-start', 'first-end', 'second-start', 'second-end']);
});

test('a rejected transaction does not poison later work or queue draining', async () => {
  const queue = createTransactionQueue();
  const failure = queue.run(async () => { throw new Error('write failed'); });
  const later = queue.run(async () => 'committed');

  await assert.rejects(failure, /write failed/);
  assert.equal(await later, 'committed');
  await queue.drain();
});

test('the queue rejects non-function work without changing its state', async () => {
  const queue = createTransactionQueue();
  assert.throws(() => queue.run(null), /transaction work must be a function/);
  assert.equal(await queue.run(() => 42), 42);
  await queue.drain();
});
