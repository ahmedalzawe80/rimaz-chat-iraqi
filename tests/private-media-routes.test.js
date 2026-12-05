'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { registerPrivateMediaRoutes } = require('../lib/chat/private-media-routes');

function makeHarness(overrides = {}) {
  const routes = new Map();
  const state = {
    privateEnabled: true,
    tickets: new Map(),
    issued: [],
    sentFiles: [],
    exists: true,
    now: 1000,
    sendFileError: null,
    headersSent: false
  };
  const db = {
    privateMessages: [
      { from: 'alice', to: 'bob', media: { url: '/api/private/media/clip.mp4' } },
      { from: 'carol', to: 'dave', media: { url: '/api/private/media/other.mp4' } }
    ]
  };
  const app = {
    get(route, ...handlers) { routes.set('GET ' + route, handlers); },
    post(route, ...handlers) { routes.set('POST ' + route, handlers); }
  };
  const privateMediaTicketStore = {
    issue(filename, account, at) {
      state.issued.push({ filename, account, at });
      const token = 'a'.repeat(64);
      const ticket = { filename, account, expiresAt: at + 900000 };
      state.tickets.set(token, ticket);
      return { token, ticket, reused: false };
    },
    get(token) { return state.tickets.get(token); },
    delete(token) { return state.tickets.delete(token); }
  };
  const dependencies = {
    requireAuth(req, res, next) {
      req.user = req.testUser || { name: 'alice' };
      next();
    },
    siteModuleEnabled: name => name === 'privateChat' && state.privateEnabled,
    db,
    keyName: value => String(value || '').trim().toLowerCase(),
    privateMediaDir: '/private-media',
    privateMediaTicketStore,
    fsImpl: { existsSync: file => state.exists && file === path.join('/private-media', 'clip.mp4') },
    now: () => state.now,
    ...overrides
  };
  registerPrivateMediaRoutes(app, dependencies);

  async function invoke(method, route, { user, params = {}, query = {}, body = {} } = {}) {
    const handlers = routes.get(method + ' ' + route);
    assert.ok(handlers, 'route should be registered: ' + method + ' ' + route);
    const req = { params, query, body, testUser: user };
    const result = { statusCode: 200, headers: {}, body: null, file: null };
    const res = {
      headersSent: state.headersSent,
      set(name, value) {
        if (typeof name === 'object') Object.assign(result.headers, name);
        else result.headers[name] = value;
        return this;
      },
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = value; return this; },
      sendFile(file, options, callback) {
        result.file = file;
        result.sendFileOptions = options;
        state.sentFiles.push(file);
        if (callback) callback(state.sendFileError);
        return this;
      }
    };

    let index = 0;
    const next = async () => {
      const handler = handlers[index++];
      if (handler) return handler(req, res, next);
    };
    await next();
    return result;
  }

  return { invoke, state, db };
}

const TICKET_ROUTE = '/api/private/media-ticket';
const STREAM_ROUTE = '/api/private/media-stream/:filename';
const MEDIA_ROUTE = '/api/private/media/:filename';

test('ticket route issues an account-bound ticket only for an existing shared private file', async () => {
  const h = makeHarness();
  const result = await h.invoke('POST', TICKET_ROUTE, {
    body: { url: '/api/private/media/clip.mp4' }
  });

  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.match(result.body.url, /^\/api\/private\/media-stream\/clip\.mp4\?ticket=/);
  assert.deepEqual(h.state.issued, [{ filename: 'clip.mp4', account: 'alice', at: 1000 }]);
});

test('ticket route rejects malformed URLs, traversal, non-shared files and missing files', async () => {
  const h = makeHarness();

  assert.equal((await h.invoke('POST', TICKET_ROUTE, { body: { url: 'https://example.test/clip.mp4' } })).statusCode, 400);
  assert.equal((await h.invoke('POST', TICKET_ROUTE, { body: { url: '/api/private/media/../secret' } })).statusCode, 404);
  assert.equal((await h.invoke('POST', TICKET_ROUTE, { body: { url: '/api/private/media/other.mp4' } })).statusCode, 404);
  h.state.exists = false;
  assert.equal((await h.invoke('POST', TICKET_ROUTE, { body: { url: '/api/private/media/clip.mp4' } })).statusCode, 404);
  assert.equal(h.state.issued.length, 0);
});

test('ticket route maps per-account and global capacity errors to their established statuses', async () => {
  // Each isolated harness injects a deterministic capacity result.
  const perAccount = makeHarness({
    privateMediaTicketStore: {
      issue: () => ({ error: 'account-limit' }),
      get: () => undefined,
      delete: () => false
    }
  });
  assert.equal((await perAccount.invoke('POST', TICKET_ROUTE, { body: { url: '/api/private/media/clip.mp4' } })).statusCode, 429);

  const global = makeHarness({
    privateMediaTicketStore: {
      issue: () => ({ error: 'global-limit' }),
      get: () => undefined,
      delete: () => false
    }
  });
  assert.equal((await global.invoke('POST', TICKET_ROUTE, { body: { url: '/api/private/media/clip.mp4' } })).statusCode, 503);
});

test('stream route requires a live matching ticket and removes expired tickets', async () => {
  const h = makeHarness();
  const expired = 'b'.repeat(64);
  h.state.tickets.set(expired, { filename: 'clip.mp4', account: 'alice', expiresAt: 999 });

  const missing = await h.invoke('GET', STREAM_ROUTE, {
    params: { filename: 'clip.mp4' }, query: { ticket: 'missing' }
  });
  assert.equal(missing.statusCode, 401);

  const expiredResult = await h.invoke('GET', STREAM_ROUTE, {
    params: { filename: 'clip.mp4' }, query: { ticket: expired }
  });
  assert.equal(expiredResult.statusCode, 401);
  assert.equal(h.state.tickets.has(expired), false);

  const wrongFileToken = 'c'.repeat(64);
  h.state.tickets.set(wrongFileToken, { filename: 'different.mp4', account: 'alice', expiresAt: 5000 });
  assert.equal((await h.invoke('GET', STREAM_ROUTE, {
    params: { filename: 'clip.mp4' }, query: { ticket: wrongFileToken }
  })).statusCode, 401);
});

test('stream route rechecks conversation ownership and sends private no-store headers', async () => {
  const h = makeHarness();
  const token = 'd'.repeat(64);
  h.state.tickets.set(token, { filename: 'clip.mp4', account: 'alice', expiresAt: 5000 });

  const result = await h.invoke('GET', STREAM_ROUTE, {
    params: { filename: 'clip.mp4' }, query: { ticket: token }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.file, '/private-media/clip.mp4');
  assert.equal(result.headers['Cache-Control'], 'private, no-store');
  assert.equal(result.headers['Accept-Ranges'], 'bytes');
  assert.equal(result.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(result.sendFileOptions.headers['Cache-Control'], 'private, no-store');

  h.db.privateMessages = [];
  const revoked = await h.invoke('GET', STREAM_ROUTE, {
    params: { filename: 'clip.mp4' }, query: { ticket: token }
  });
  assert.equal(revoked.statusCode, 404);
});

test('authenticated media route enforces membership, safe filename and private cache policy', async () => {
  const h = makeHarness();
  const result = await h.invoke('GET', MEDIA_ROUTE, {
    params: { filename: 'clip.mp4' }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['Cache-Control'], 'private, no-store');
  assert.equal(result.file, '/private-media/clip.mp4');

  assert.equal((await h.invoke('GET', MEDIA_ROUTE, {
    user: { name: 'mallory' }, params: { filename: 'clip.mp4' }
  })).statusCode, 404);
  assert.equal((await h.invoke('GET', MEDIA_ROUTE, {
    params: { filename: '../clip.mp4' }
  })).statusCode, 404);
});

test('all three routes remain disabled when private chat is disabled', async () => {
  const h = makeHarness();
  h.state.privateEnabled = false;

  assert.equal((await h.invoke('POST', TICKET_ROUTE, {
    body: { url: '/api/private/media/clip.mp4' }
  })).statusCode, 403);
  assert.equal((await h.invoke('GET', STREAM_ROUTE, {
    params: { filename: 'clip.mp4' }, query: { ticket: 'missing' }
  })).statusCode, 403);
  assert.equal((await h.invoke('GET', MEDIA_ROUTE, {
    params: { filename: 'clip.mp4' }
  })).statusCode, 403);
});

test('sendFile errors return a safe response only before headers are sent', async () => {
  const h = makeHarness();
  const token = 'e'.repeat(64);
  h.state.tickets.set(token, { filename: 'clip.mp4', account: 'alice', expiresAt: 5000 });

  h.state.sendFileError = { statusCode: 410 };
  const result = await h.invoke('GET', STREAM_ROUTE, {
    params: { filename: 'clip.mp4' }, query: { ticket: token }
  });
  assert.equal(result.statusCode, 410);
  assert.deepEqual(result.body, { error: 'تعذر فتح الوسائط' });

  h.state.headersSent = true;
  const alreadySent = await h.invoke('GET', STREAM_ROUTE, {
    params: { filename: 'clip.mp4' }, query: { ticket: token }
  });
  assert.equal(alreadySent.statusCode, 200);
  assert.equal(alreadySent.body, null);
});
