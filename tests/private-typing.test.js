'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerPrivateTyping } = require('../lib/chat/private-typing');

function fixture({ canUsePrivateChat = () => true } = {}) {
  let enabled = true, current = true, banned = false, connected = true, canClosed = false;
  const handlers = new Map(), events = [], timers = [], cleared = [];
  const socket = {
    data: { sid: 'sender-session', user: { name: 'Sender' } },
    on: (event, handler) => handlers.set(event, handler)
  };
  const users = new Map([
    ['recipient', { name: 'Recipient' }],
    ['sender', { name: 'Sender' }],
    ['closed', { name: 'Closed' }]
  ]);
  const ignored = new Map();
  const schedule = (fn, delay) => {
    const timer = { fn, delay, unref() {} };
    timers.push(timer);
    return timer;
  };
  registerPrivateTyping(socket, {
    isCurrentSessionSocket: () => current,
    siteModuleEnabled: name => name === 'privateChat' && enabled,
    canUsePrivateChat,
    accountKey: name => String(name || '').trim().toLowerCase(),
    keyName: name => String(name || '').trim().toLowerCase(),
    globalBanned: () => banned,
    socketClientIp: () => '192.0.2.1',
    getUser: name => users.get(String(name).toLowerCase()),
    getGuest: () => null,
    hasConnectedSessionForUser: () => connected,
    profile: name => ({ privateOpen: name !== 'closed' }),
    canMessageClosedPrivate: () => canClosed,
    getIgnoredUsers: name => ignored.get(String(name).toLowerCase()) || [],
    emitToUser: (name, event, payload) => events.push({ name, event, payload }),
    scheduleTimeout: schedule,
    cancelTimeout: timer => cleared.push(timer)
  });
  return {
    socket, handlers, events, timers, cleared, ignored,
    setEnabled: value => { enabled = value; },
    setCurrent: value => { current = value; },
    setBanned: value => { banned = value; },
    setConnected: value => { connected = value; },
    setCanClosed: value => { canClosed = value; },
    setUser: (sid, name) => { socket.data.sid = sid; socket.data.user = { name }; }
  };
}

test('typing start emits only to a valid connected recipient and expires after three seconds', () => {
  const state = fixture();
  state.handlers.get('private-typing')({ to: 'Recipient', typing: true });
  assert.equal(state.socket.data.privateTypingTo, 'recipient');
  assert.equal(state.timers[0].delay, 3000);
  assert.deepEqual(state.events, [{
    name: 'recipient', event: 'private-typing', payload: { from: 'Sender', typing: true }
  }]);
  state.timers[0].fn();
  assert.equal(state.socket.data.privateTypingTo, '');
  assert.equal(state.socket.data.privateTypingTimer, null);
  assert.equal(state.events.at(-1).payload.typing, false);
});

test('switching recipients clears the previous timer and stops the previous indicator', () => {
  const state = fixture();
  state.handlers.get('private-typing')({ to: 'Recipient', typing: true });
  const firstTimer = state.timers[0];
  state.setCanClosed(true);
  state.handlers.get('private-typing')({ to: 'Closed', typing: true });
  assert.deepEqual(state.cleared, [firstTimer]);
  assert.deepEqual(state.events.map(event => [event.name, event.payload.typing]), [
    ['recipient', true], ['recipient', false], ['closed', true]
  ]);
  assert.equal(state.socket.data.privateTypingTo, 'closed');
  firstTimer.fn();
  assert.equal(state.events.length, 3);
});

test('stop uses the active recipient, cancels its timer, and clears socket state', () => {
  const state = fixture();
  state.handlers.get('private-typing')({ to: 'Recipient', typing: true });
  const timer = state.socket.data.privateTypingTimer;
  state.handlers.get('private-typing')({ typing: false });
  assert.deepEqual(state.cleared, [timer]);
  assert.equal(state.socket.data.privateTypingTimer, null);
  assert.equal(state.socket.data.privateTypingTo, '');
  assert.equal(state.events.at(-1).payload.typing, false);
});

test('authorization, privacy, ignore, ban, online, and module checks reject typing starts', () => {
  const state = fixture();
  state.setCurrent(false);
  state.handlers.get('private-typing')({ to: 'Recipient', typing: true });
  state.setCurrent(true); state.setEnabled(false);
  state.handlers.get('private-typing')({ to: 'Recipient', typing: true });
  state.setEnabled(true); state.setBanned(true);
  state.handlers.get('private-typing')({ to: 'Recipient', typing: true });
  state.setBanned(false); state.setConnected(false);
  state.handlers.get('private-typing')({ to: 'Recipient', typing: true });
  state.setConnected(true);
  state.handlers.get('private-typing')({ to: 'Closed', typing: true });
  state.setCanClosed(true);
  state.ignored.set('closed', ['sender']);
  state.handlers.get('private-typing')({ to: 'Closed', typing: true });
  assert.equal(state.events.length, 0);
  state.ignored.delete('closed');
  state.handlers.get('private-typing')({ to: 'Closed', typing: true });
  assert.equal(state.events.at(-1).name, 'closed');
});

test('self-chat typing remains valid and stop can address a requested recipient without prior start', () => {
  const state = fixture();
  state.handlers.get('private-typing')({ to: 'Sender', typing: true });
  assert.equal(state.events[0].name, 'sender');
  state.handlers.get('private-typing')({ to: 'Recipient', typing: false });
  assert.equal(state.events.at(-1).name, 'sender');
  assert.equal(state.events.at(-1).payload.typing, false);
});

test('constructor rejects missing dependencies', () => {
  assert.throws(() => registerPrivateTyping(), /socket.on/);
  assert.throws(() => registerPrivateTyping({ on() {} }), /isCurrentSessionSocket/);
});

test('typing indicators are suppressed below the configured private-chat likes threshold', () => {
  const state = fixture({ canUsePrivateChat: () => false });
  state.handlers.get('private-typing')({ to: 'Recipient', typing: true });
  assert.equal(state.events.length, 0);
  assert.equal(state.socket.data.privateTypingTo, undefined);
});
