'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createChatMessagePolicy,
  normalizeChatFilterText
} = require('../lib/chat/message-policy');

test('Arabic chat filtering normalizes diacritics, alef variants, yaa and whitespace', () => {
  assert.equal(normalizeChatFilterText('  إِسْلام   ى '), 'اسلام ي');

  let filter = { enabled: true, words: ['كَلِمَة', 'محظور'] };
  const policy = createChatMessagePolicy({
    getChatFilter: () => filter,
    getAntiSpamConfig: () => ({ enabled: false })
  });

  assert.equal(policy.blockedChatTerm('هذه كلمة غير مسموحة'), 'كَلِمَة');
  assert.equal(policy.blockedChatTerm('نص محظور'), 'محظور');

  filter = { enabled: false, words: ['محظور'] };
  assert.equal(policy.blockedChatTerm('محظور'), '');

  filter = { enabled: true, words: [] };
  assert.equal(policy.blockedChatTerm('أي نص'), '');
});

test('allowed phrases exempt their covered blocked term and monitored terms are reported without blocking', () => {
  const filter = {
    enabled: true,
    words: ['كلمة'],
    allowedWords: ['كلمة طيبة'],
    monitoredWords: ['راقب', 'عبارة متابعة']
  };
  const policy = createChatMessagePolicy({
    getChatFilter: () => filter,
    getAntiSpamConfig: () => ({ enabled: false })
  });
  assert.equal(policy.blockedChatTerm('هذه كلمة طيبة'), '');
  assert.equal(policy.blockedChatTerm('هذه كلمة سيئة'), 'كلمة');
  assert.deepEqual(policy.monitoredChatTerms('هذه عبارة متابعة هنا'), ['عبارة متابعة']);
  assert.deepEqual(policy.monitoredChatTerms('نص عادي'), []);
});

test('public anti-spam preserves seven-message and three-repeat limits', () => {
  let enabled = true;
  let now = 1000;
  const policy = createChatMessagePolicy({
    getChatFilter: () => ({}),
    getAntiSpamConfig: () => ({ enabled }),
    now: () => now
  });

  for (let index = 0; index < 7; index++) {
    assert.equal(policy.roomMessageRateLimitError('sid-a', 'message-' + index), '');
  }
  assert.match(policy.roomMessageRateLimitError('sid-a', 'message-8'), /بوت الحماية/);

  for (let index = 0; index < 3; index++) {
    assert.equal(policy.roomMessageRateLimitError('sid-b', 'same text'), '');
  }
  assert.match(policy.roomMessageRateLimitError('sid-b', 'same text'), /بوت الحماية/);
  assert.equal(policy.roomMessageRateLimitError('', 'message'), 'تعذر التحقق من جلسة الدردشة');

  now = 6001;
  assert.equal(policy.roomMessageRateLimitError('sid-a', 'after-window'), '');
  enabled = false;
  assert.equal(policy.roomMessageRateLimitError('sid-c', 'message'), '');
});

test('private anti-spam keeps independent windows and rejects empty content', () => {
  let now = 1000;
  const policy = createChatMessagePolicy({
    getChatFilter: () => ({}),
    getAntiSpamConfig: () => ({ enabled: false }),
    now: () => now
  });

  assert.deepEqual(
    [
      policy.allowPrivateMessage('sid-a', 'same'),
      policy.allowPrivateMessage('sid-a', 'same'),
      policy.allowPrivateMessage('sid-a', 'same'),
      policy.allowPrivateMessage('sid-a', 'same')
    ],
    [true, true, true, false]
  );

  assert.deepEqual(
    Array.from({ length: 8 }, (_, index) => policy.allowPrivateMessage('sid-b', 'message-' + index)),
    [true, true, true, true, true, true, true, false]
  );
  assert.equal(policy.allowPrivateMessage('sid-c', 'allowed'), true);
  assert.equal(policy.allowPrivateMessage('sid-a', '   '), false);
  assert.equal(policy.allowPrivateMessage('', 'message'), false);

  now = 6001;
  assert.equal(policy.allowPrivateMessage('sid-a', 'after-window'), true);
});

test('session cleanup preserves live and reconnect-grace sessions', () => {
  const policy = createChatMessagePolicy({
    getChatFilter: () => ({}),
    getAntiSpamConfig: () => ({ enabled: true })
  });

  for (const sessionId of ['gone', 'grace', 'live']) {
    policy.roomMessageRateLimitError(sessionId, 'x', 1000);
    policy.allowPrivateMessage(sessionId, 'x', 1000);
  }

  policy.pruneOrphanedSessions(
    new Map([['gone', {}], ['grace', {}], ['live', {}]]),
    new Map([['live', {}]]),
    new Map([['grace', {}]])
  );

  assert.equal(policy.windows.bot.has('gone'), false);
  assert.equal(policy.windows.private.has('gone'), false);
  assert.equal(policy.windows.bot.has('grace'), true);
  assert.equal(policy.windows.private.has('grace'), true);
  assert.equal(policy.windows.bot.has('live'), true);

  policy.clearSession('grace');
  assert.equal(policy.windows.bot.has('grace'), false);
  assert.equal(policy.windows.private.has('grace'), false);
});

test('message policy rejects invalid dependency contracts', () => {
  assert.throws(() => createChatMessagePolicy(), /getChatFilter/);
  assert.throws(
    () => createChatMessagePolicy({ getChatFilter() {}, getAntiSpamConfig: () => ({}), now: 1 }),
    /now/
  );
  assert.throws(
    () => createChatMessagePolicy({ getChatFilter() {}, getAntiSpamConfig() {}, botMessageWindows: {} }),
    /Maps/
  );
});


test('message policy exposes immutable runtime counts and owns window cleanup', () => {
  const policy = createChatMessagePolicy({
    getChatFilter: () => ({}),
    getAntiSpamConfig: () => ({ enabled: true })
  });
  policy.roomMessageRateLimitError('room-session', 'hello');
  policy.allowPrivateMessage('private-session', 'hello');
  assert.deepEqual(policy.getWindowCounts(), { bot: 1, private: 1 });
  assert.equal(Object.isFrozen(policy.getWindowCounts()), true);
  policy.clearWindows();
  assert.deepEqual(policy.getWindowCounts(), { bot: 0, private: 0 });
});


test('repeat limit is configurable for public and private messages while preserving the default', () => {
  let repeatLimit = 2;
  const policy = createChatMessagePolicy({
    getChatFilter: () => ({}),
    getAntiSpamConfig: () => ({ enabled: true, repeatLimit })
  });
  assert.equal(policy.roomMessageRateLimitError('public-two', 'same'), '');
  assert.equal(policy.roomMessageRateLimitError('public-two', 'same'), '');
  assert.match(policy.roomMessageRateLimitError('public-two', 'same'), /بوت الحماية/);
  assert.equal(policy.allowPrivateMessage('private-two', 'same'), true);
  assert.equal(policy.allowPrivateMessage('private-two', 'same'), true);
  assert.equal(policy.allowPrivateMessage('private-two', 'same'), false);

  repeatLimit = 4;
  assert.equal(policy.roomMessageRateLimitError('public-four', 'same'), '');
  assert.equal(policy.roomMessageRateLimitError('public-four', 'same'), '');
  assert.equal(policy.roomMessageRateLimitError('public-four', 'same'), '');
  assert.equal(policy.roomMessageRateLimitError('public-four', 'same'), '');
  assert.match(policy.roomMessageRateLimitError('public-four', 'same'), /بوت الحماية/);
  assert.equal(policy.allowPrivateMessage('private-four', 'same'), true);
  assert.equal(policy.allowPrivateMessage('private-four', 'same'), true);
  assert.equal(policy.allowPrivateMessage('private-four', 'same'), true);
  assert.equal(policy.allowPrivateMessage('private-four', 'same'), true);
  assert.equal(policy.allowPrivateMessage('private-four', 'same'), false);
});
