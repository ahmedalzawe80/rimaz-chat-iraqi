'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createBuiltInBotCommandHandler } = require('../lib/chat/bot-commands');

function fixture({ games = true, stats = true, adminCommands = true, allowed = true, random = () => 0 } = {}) {
  const messages = [], events = [], errors = [];
  const socket = { emit: (event, payload) => errors.push({ event, payload }) };
  const handler = createBuiltInBotCommandHandler({
    getSettings: () => ({ games: { enabled: games }, stats: { enabled: stats }, adminCommands: { enabled: adminCommands } }),
    emitRoomBotMessage: async (room, text) => messages.push({ room, text }),
    emitRoomEvent: (room, event, payload) => events.push({ room, event, payload }),
    canNotice: () => allowed,
    displayName: name => `@${name}`,
    userLikes: () => 25,
    rankDefinition: rank => rank === 'gold' ? { name: 'ذهبي' } : null,
    profile: () => ({ rank: 'gold' }),
    level: likes => Math.floor(likes / 10),
    getOnlineUsers: () => [{ name: 'A' }, { name: 'B' }],
    getDatabaseStats: () => ({ registered: 12, guests: 3 }),
    getRoomName: room => room === 'public' ? 'العامة' : '',
    random
  });
  return { handler, socket, messages, events, errors };
}

test('ordinary text and unknown commands are not consumed by the bot', async () => {
  const state = fixture();
  assert.equal(await state.handler(state.socket, { name: 'Ali' }, 'public', 'مرحبا'), false);
  assert.equal(await state.handler(state.socket, { name: 'Ali' }, 'public', '/unknown'), false);
  assert.equal(state.messages.length, 0);
});

test('help lists only enabled command groups and respects announcement permission', async () => {
  const state = fixture({ games: true, stats: false, adminCommands: true, allowed: false });
  assert.equal(await state.handler(state.socket, { name: 'Ali' }, 'public', '/help'), true);
  assert.match(state.messages[0].text, /نرد/);
  assert.doesNotMatch(state.messages[0].text, /احصائياتي|تنبيه/);
  const empty = fixture({ games: false, stats: false, adminCommands: false });
  await empty.handler(empty.socket, { name: 'Ali' }, 'public', '/مساعدة');
  assert.match(empty.messages[0].text, /لا توجد بوتات/);
});

test('game commands use bounded deterministic results and Arabic aliases', async () => {
  const state = fixture({ random: () => 0.999 });
  await state.handler(state.socket, { name: 'Ali' }, 'public', '/dice');
  await state.handler(state.socket, { name: 'Ali' }, 'public', '!عملة');
  await state.handler(state.socket, { name: 'Ali' }, 'public', '/random');
  assert.match(state.messages[0].text, /6$/);
  assert.match(state.messages[1].text, /كتابة/);
  assert.match(state.messages[2].text, /100$/);
});

test('account, online and chat statistics commands use injected read models', async () => {
  const state = fixture();
  await state.handler(state.socket, { name: 'Ali' }, 'public', '/me');
  await state.handler(state.socket, { name: 'Ali' }, 'public', '/online');
  await state.handler(state.socket, { name: 'Ali' }, 'public', '/stats');
  assert.match(state.messages[0].text, /الرتبة: ذهبي/);
  assert.match(state.messages[0].text, /المستوى: 2/);
  assert.match(state.messages[0].text, /الغرفة: العامة/);
  assert.match(state.messages[1].text, /2/);
  assert.match(state.messages[2].text, /12 عضو مسجل، 3 زائر/);
});

test('admin announcement validates permission and text before broadcasting', async () => {
  const denied = fixture({ allowed: false });
  assert.equal(await denied.handler(denied.socket, { name: 'Ali' }, 'public', '/announce hello'), true);
  assert.deepEqual(denied.errors[0], { event: 'error-msg', payload: { error: 'هذا الأمر يحتاج صلاحية إرسال التنبيهات الإدارية' } });
  assert.equal(denied.events.length, 0);

  const missing = fixture();
  let callbackError;
  await missing.handler(missing.socket, { name: 'Ali' }, 'public', '/تنبيه', (message, status) => { callbackError = { message, status }; });
  assert.deepEqual(callbackError, { message: 'اكتب نص التنبيه بعد الأمر /تنبيه', status: 400 });
  assert.equal(missing.events.length, 0);

  const accepted = fixture();
  await accepted.handler(accepted.socket, { name: 'Ali' }, 'public', '/announce ' + 'x'.repeat(600));
  assert.equal(accepted.events[0].payload.text.length, 500);
  assert.equal(accepted.events[0].payload.from, 'Ali');
  assert.match(accepted.messages[0].text, /تم إرسال التنبيه/);
});

test('command parsing handles empty prefixed input and constructor validates dependencies', async () => {
  const state = fixture();
  assert.equal(await state.handler(state.socket, { name: 'Ali' }, 'public', '/'), false);
  assert.equal(state.messages.length, 0);
  assert.throws(() => createBuiltInBotCommandHandler(), /getSettings/);
});
