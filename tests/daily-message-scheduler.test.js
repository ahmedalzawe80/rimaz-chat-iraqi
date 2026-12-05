'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDailyMessageScheduler } = require('../lib/chat/daily-message-scheduler');

function fixture(overrides = {}) {
  let time = 1000;
  const sent = [], logs = [];
  const state = {
    messages: [
      { id: 'a', text: 'الرسالة الأولى', enabled: true },
      { id: 'b', text: 'رسالة متوقفة', enabled: false },
      { id: 'c', text: 'الرسالة الثانية', enabled: true }
    ],
    interval: 1
  };
  const scheduler = createDailyMessageScheduler({
    getMessages: () => state.messages,
    getIntervalMinutes: () => state.interval,
    publish: async message => { if (state.fail) throw new Error('offline'); sent.push(message); },
    createId: () => 'id-' + sent.length,
    now: () => time,
    logger: { error: (...args) => logs.push(args) },
    ...overrides
  });
  return { scheduler, state, sent, logs, setTime: value => { time = value; } };
}

test('daily messages wait for the configured interval and publish only to public chat', async () => {
  const h = fixture();
  assert.equal(await h.scheduler.tick(), false);
  h.setTime(61000);
  assert.equal(await h.scheduler.tick(), true);
  assert.equal(h.sent[0].room, 'public');
  assert.equal(h.sent[0].text, 'الرسالة الأولى');
  assert.equal(h.sent[0].type, 'welcome');
});

test('daily messages rotate through enabled entries and skip disabled messages', async () => {
  const h = fixture();
  h.setTime(61000);
  assert.equal(await h.scheduler.tick(), true);
  h.setTime(121000);
  assert.equal(await h.scheduler.tick(), true);
  assert.deepEqual(h.sent.map(item => item.text), ['الرسالة الأولى', 'الرسالة الثانية']);
});

test('empty or disabled daily-message lists do not publish', async () => {
  const h = fixture();
  h.state.messages = [{ text: 'متوقفة', enabled: false }];
  h.setTime(61000);
  assert.equal(await h.scheduler.tick(), false);
  assert.equal(h.sent.length, 0);
});

test('failed publication does not advance the schedule and can retry', async () => {
  const h = fixture();
  h.state.fail = true;
  h.setTime(61000);
  assert.equal(await h.scheduler.tick(), false);
  assert.equal(h.sent.length, 0);
  assert.equal(h.logs.length, 1);
  h.state.fail = false;
  assert.equal(await h.scheduler.tick(), true);
  assert.equal(h.sent.length, 1);
});

test('scheduler timer start and stop are idempotent', () => {
  let started = 0, cleared = 0;
  const h = fixture({
    setIntervalFn: () => { started++; return { unref() {} }; },
    clearIntervalFn: () => { cleared++; }
  });
  assert.equal(h.scheduler.start(), true);
  assert.equal(h.scheduler.start(), false);
  assert.equal(started, 1);
  assert.equal(h.scheduler.stop(), true);
  assert.equal(h.scheduler.stop(), false);
  assert.equal(cleared, 1);
});
