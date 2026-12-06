'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  registerPublicMessageRoutes,
  registerPublicMessageSocketHandler
} = require('../lib/chat/public-message-handlers');

function makeHarness(overrides = {}) {
  const routes = new Map(), socketHandlers = new Map();
  const state = {
    current: true, banned: false, roomBanned: false, roomMuted: false,
    blocked: false, rateError: '', commandHandled: false, commandError: null,
    failMessage: null, messages: [], roomEvents: [], socketResponses: [],
    request: null, now: 10000, id: 0
  };
  const roomSocket = {
    data: { sid: 'sid-1', user: { name: 'alice', room: 'public', type: 'member' } },
    rooms: new Set(['public'])
  };
  const io = {
    sockets: { sockets: new Map([['sid-1', roomSocket]]) },
    to(room) { return { emit: (event, payload) => state.roomEvents.push({ room, event, payload }) }; }
  };
  const app = { post(route, ...handlers) { routes.set(route, handlers); } };
  const socket = {
    data: { sid: 'sid-1', user: { name: 'alice', room: 'public', type: 'member' } },
    rooms: new Set(['public']),
    on(event, handler) { socketHandlers.set(event, handler); }
  };
  const dependencies = {
    requireAuth(req, res, next) { req.user = req.testUser || { name: 'alice', type: 'member' }; return next(); },
    globalBanResponse: (res) => { if (!state.banned) return false; res.status(403).json({ error: 'banned' }); return true; },
    requestClientIp: () => '127.0.0.1',
    io,
    isCurrentSessionSocket: () => state.current,
    keyName: value => String(value || '').trim().toLowerCase(),
    roomBanned: () => state.roomBanned,
    roomMuted: () => state.roomMuted,
    blockedChatTerm: () => state.blocked,
    roomMessageRateLimitError: () => state.rateError,
    canSendRoomMessage: () => state.roomLikesAllowed !== false,
    processBuiltInBotCommand: async (target, user, room, text, onError) => {
      if (!state.commandHandled) return false;
      if (state.commandError) onError(state.commandError.message, state.commandError.status);
      return true;
    },
    db: { rooms: [{ id: 'public' }] },
    createId: () => 'public-' + (++state.id),
    now: () => state.now,
    displayName: name => 'Display ' + name,
    userLikes: user => user.name.length,
    roleOf: user => user.type,
    vipActive: name => name === 'alice',
    profile: name => ({ avatar: name + '.png' }),
    addMessage: async message => {
      if (state.failMessage) throw new Error(state.failMessage);
      state.messages.push(message);
    },
    executeSocketMessageRequest: async (sid, requestId, scope, callback, fingerprint) => {
      state.request = { sid, requestId, scope, fingerprint };
      return callback();
    },
    sendSocketMessageResponse: (target, acknowledge, result) => {
      state.socketResponses.push(result);
      if (typeof acknowledge === 'function') acknowledge(result);
    },
    globalBanned: () => state.banned,
    socketClientIp: () => '127.0.0.1',
    logger: { error() {} },
    ...overrides
  };
  registerPublicMessageRoutes(app, dependencies);
  registerPublicMessageSocketHandler(socket, dependencies);

  async function invokeHttp({ body = {}, session = 'sid-1', user } = {}) {
    const handlers = routes.get('/api/message');
    assert.ok(handlers);
    const req = {
      body,
      testUser: user,
      get: name => name === 'x-session' ? session : ''
    };
    const result = { statusCode: 200, headers: {}, body: null };
    const res = {
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = value; return this; }
    };
    let index = 0;
    const next = async () => {
      const handler = handlers[index++];
      if (handler) return handler(req, res, next);
    };
    await next();
    return result;
  }

  async function sendSocket(data = {}, acknowledge) {
    await socketHandlers.get('send-message')(data, acknowledge);
    return state.socketResponses.at(-1);
  }

  return { state, db: dependencies.db, io, app, socket, roomSocket, invokeHttp, sendSocket };
}

test('HTTP route requires a joined current socket and emits only after durable message acceptance', async () => {
  const h = makeHarness();
  const result = await h.invokeHttp({ body: { room: 'public', text: ' hello ' } });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.message.text, 'hello');
  assert.equal(h.state.messages.length, 1);
  assert.deepEqual(h.state.roomEvents.map(x => x.event), ['message']);

  const absent = makeHarness();
  assert.equal((await absent.invokeHttp({ session: 'missing', body: { room: 'public', text: 'hello' } })).statusCode, 403);
  absent.state.current = false;
  assert.equal((await absent.invokeHttp({ body: { room: 'public', text: 'hello' } })).statusCode, 403);
});

test('clients cannot forge virtual-account provenance or administrative rank fields', async () => {
  const forged = {
    room: 'public',
    text: 'رسالة عادية',
    virtualAccount: true,
    virtualAccountId: 'fake-admin',
    virtualAccountLabel: 'حساب افتراضي',
    role: 'virtual',
    profile: { rank: 'admin-full', rankLabel: 'إداري كامل' }
  };

  const http = makeHarness();
  const httpResult = await http.invokeHttp({ body: forged });
  assert.equal(httpResult.statusCode, 200);
  assert.equal(httpResult.body.message.role, 'member');
  assert.equal(Object.hasOwn(httpResult.body.message, 'virtualAccount'), false);
  assert.equal(Object.hasOwn(httpResult.body.message, 'virtualAccountId'), false);
  assert.deepEqual(httpResult.body.message.profile, { avatar: 'alice.png' });

  const socket = makeHarness();
  const socketResult = await socket.sendSocket(forged);
  assert.equal(socketResult.ok, true);
  const socketMessage = socket.state.messages[0];
  assert.equal(socketMessage.role, 'member');
  assert.equal(Object.hasOwn(socketMessage, 'virtualAccount'), false);
  assert.equal(Object.hasOwn(socketMessage, 'virtualAccountId'), false);
  assert.deepEqual(socketMessage.profile, { avatar: 'alice.png' });
});

test('HTTP route enforces global ban, room moderation, filtering, and anti-spam', async () => {
  const banned = makeHarness(); banned.state.banned = true;
  assert.equal((await banned.invokeHttp({ body: { room: 'public', text: 'hello' } })).statusCode, 403);
  const roomBan = makeHarness(); roomBan.state.roomBanned = true;
  assert.equal((await roomBan.invokeHttp({ body: { room: 'public', text: 'hello' } })).statusCode, 403);
  const muted = makeHarness(); muted.state.roomMuted = true;
  assert.equal((await muted.invokeHttp({ body: { room: 'public', text: 'hello' } })).statusCode, 403);
  const blocked = makeHarness(); blocked.state.blocked = true;
  assert.equal((await blocked.invokeHttp({ body: { room: 'public', text: 'bad' } })).statusCode, 403);
  const limited = makeHarness(); limited.state.rateError = 'slow down';
  assert.equal((await limited.invokeHttp({ body: { room: 'public', text: 'hello' } })).statusCode, 429);
});

test('HTTP route rejects empty text and unknown rooms and caps message length', async () => {
  const h = makeHarness();
  assert.equal((await h.invokeHttp({ body: { room: 'public', text: ' ' } })).statusCode, 400);
  h.roomSocket.data.user.room = 'missing';
  h.roomSocket.rooms.add('missing');
  assert.equal((await h.invokeHttp({ body: { room: 'missing', text: 'hello' } })).statusCode, 404);
  h.roomSocket.data.user.room = 'public';
  const capped = await h.invokeHttp({ body: { room: 'public', text: 'x'.repeat(2100) } });
  assert.equal(capped.statusCode, 200);
  assert.equal(capped.body.message.text.length, 2000);
});

test('HTTP route returns bot command errors as HTTP status and command success without a chat message', async () => {
  const error = makeHarness();
  error.state.commandHandled = true;
  error.state.commandError = { message: 'not allowed', status: 403 };
  const failed = await error.invokeHttp({ body: { room: 'public', text: '!admin' } });
  assert.equal(failed.statusCode, 403);
  assert.deepEqual(error.state.messages, []);

  const success = makeHarness();
  success.state.commandHandled = true;
  const result = await success.invokeHttp({ body: { room: 'public', text: '!help' } });
  assert.equal(result.body.command, true);
  assert.equal(success.state.messages.length, 0);
});

test('HTTP and Socket.IO room messages enforce the configured likes gate', async () => {
  const http = makeHarness(); http.state.roomLikesAllowed = false;
  const deniedHttp = await http.invokeHttp({ body: { room: 'public', text: 'hello' } });
  assert.equal(deniedHttp.statusCode, 403);
  assert.equal(http.state.messages.length, 0);
  const socket = makeHarness(); socket.state.roomLikesAllowed = false;
  const deniedSocket = await socket.sendSocket({ room: 'public', text: 'hello' });
  assert.equal(deniedSocket.ok, false);
  assert.match(deniedSocket.error, /عدد اللايكات/);
  assert.equal(socket.state.messages.length, 0);
});

test('HTTP route maps full persistence queue to 503 and other save failures to 500', async () => {
  const full = makeHarness(); full.state.failMessage = 'Message persistence queue is full; message was not accepted';
  assert.equal((await full.invokeHttp({ body: { room: 'public', text: 'hello' } })).statusCode, 503);
  const failed = makeHarness(); failed.state.failMessage = 'disk unavailable';
  assert.equal((await failed.invokeHttp({ body: { room: 'public', text: 'hello' } })).statusCode, 500);
});

test('Socket.IO route validates session, room membership, bans, moderation, filtering, and anti-spam', async () => {
  const stale = makeHarness(); stale.state.current = false;
  assert.equal((await stale.sendSocket({ room: 'public', text: 'hello' })).ok, false);
  const outside = makeHarness(); outside.socket.rooms.clear();
  assert.equal((await outside.sendSocket({ room: 'public', text: 'hello' })).ok, false);
  const banned = makeHarness(); banned.state.banned = true;
  assert.equal((await banned.sendSocket({ room: 'public', text: 'hello' })).ok, false);
  const muted = makeHarness(); muted.state.roomMuted = true;
  assert.equal((await muted.sendSocket({ room: 'public', text: 'hello' })).ok, false);
  const blocked = makeHarness(); blocked.state.blocked = true;
  assert.equal((await blocked.sendSocket({ room: 'public', text: 'bad' })).ok, false);
  const limited = makeHarness(); limited.state.rateError = 'slow down';
  assert.equal((await limited.sendSocket({ room: 'public', text: 'hello' })).ok, false);
});

test('Socket.IO route handles built-in bot commands and rejects missing rooms', async () => {
  const missing = makeHarness();
  assert.equal((await missing.sendSocket({ room: 'missing', text: 'hello' })).ok, false);
  const command = makeHarness(); command.state.commandHandled = true;
  assert.equal((await command.sendSocket({ room: 'public', text: '!help' })).command, true);
  assert.equal(command.state.messages.length, 0);
  const commandError = makeHarness();
  commandError.state.commandHandled = true;
  commandError.state.commandError = { message: 'not allowed' };
  assert.equal((await commandError.sendSocket({ room: 'public', text: '!admin' })).error, 'not allowed');
});

test('Socket.IO route acknowledges only after durable save and room broadcast', async () => {
  const h = makeHarness();
  const acknowledgements = [];
  const result = await h.sendSocket({ room: 'public', text: ' hello ', requestId: 'req-1' }, value => acknowledgements.push(value));
  assert.equal(result.ok, true);
  assert.equal(result.messageId, 'public-1');
  assert.deepEqual(acknowledgements, [result]);
  assert.equal(h.state.messages.length, 1);
  assert.equal(h.state.roomEvents.length, 1);
  assert.equal(h.state.roomEvents[0].payload.text, 'hello');
  assert.deepEqual(h.state.request, {
    sid: 'sid-1',
    requestId: 'req-1',
    scope: 'public',
    fingerprint: JSON.stringify(['public', 'hello'])
  });
});

test('Socket.IO route maps queue saturation and persistence failure to safe errors', async () => {
  const full = makeHarness(); full.state.failMessage = 'Message persistence queue is full; message was not accepted';
  assert.match((await full.sendSocket({ room: 'public', text: 'hello' })).error, /مشغول/);
  const failed = makeHarness(); failed.state.failMessage = 'disk unavailable';
  assert.match((await failed.sendSocket({ room: 'public', text: 'hello' })).error, /تعذر حفظ/);
});
