'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPublicRetentionService } = require('../lib/chat/public-retention');

function fixture(overrides = {}) {
  const db = {
    messages: [
      { id: 'old-message', room: 'public', at: 1, type: 'text', media: { url: '/uploads/old.mp4' } },
      { id: 'old-announcement', room: 'public', at: 1, type: 'announcement' },
      { id: 'recent-message', room: 'public', at: 99_999_000, type: 'text' },
      { id: 'private-message', room: 'private', at: 1, type: 'text' }
    ],
    wall: [
      { id: 'old-post', at: 1, media: { url: '/uploads/old-wall.mp4' } },
      { id: 'recent-post', at: 99_999_000 }
    ],
    wallLikes: { 'old-post': ['member-a'], 'recent-post': ['member-b'] },
    wallComments: { 'old-post': ['old-comment'] }
  };
  const events = [];
  const service = createPublicRetentionService({
    db,
    retentionMs: 43_200_000,
    save: async () => events.push(['save', db.messages.map(item => item.id), db.wall.map(item => item.id)]),
    emit: (name, payload) => events.push(['emit', name, payload]),
    removeMedia: url => events.push(['unlink', url]),
    logger: { log: () => events.push(['log']), error: (...args) => events.push(['error', ...args]) },
    ...overrides
  });
  return { db, events, service };
}

test('public retention saves before emitting deletions and unlinking unique expired media', async () => {
  const state = fixture();
  await state.service.cleanup(100_000_000);
  assert.equal(state.events[0][0], 'save');
  assert.deepEqual(state.db.messages.map(item => item.id), ['old-announcement', 'recent-message', 'private-message']);
  assert.deepEqual(state.db.wall.map(item => item.id), ['recent-post']);
  assert.equal(Object.hasOwn(state.db.wallLikes, 'old-post'), false);
  assert.equal(Object.hasOwn(state.db.wallComments, 'old-post'), false);
  assert.deepEqual(state.events.filter(item => item[0] === 'unlink').map(item => item[1]).sort(), ['/uploads/old-wall.mp4', '/uploads/old.mp4']);
  assert.ok(state.events.filter(item => item[0] === 'emit').every(item => state.events.indexOf(item) > 0));
});

test('failed durable save restores prior roots and emits no deletion or media side effects', async () => {
  const state = fixture({ save: async () => { throw new Error('simulated disk failure'); } });
  const previousMessages = state.db.messages;
  const previousWall = state.db.wall;
  const previousLikes = structuredClone(state.db.wallLikes);
  const previousComments = structuredClone(state.db.wallComments);
  await state.service.cleanup(100_000_000);
  assert.equal(state.db.messages, previousMessages);
  assert.equal(state.db.wall, previousWall);
  assert.deepEqual(state.db.wallLikes, previousLikes);
  assert.deepEqual(state.db.wallComments, previousComments);
  assert.deepEqual(state.events.map(item => item[0]), ['error']);
});

test('no-op cleanup does not save, emit or remove media', async () => {
  const state = fixture();
  for (const message of state.db.messages) message.at = 100_000_000;
  for (const post of state.db.wall) post.at = 100_000_000;
  await state.service.cleanup(143_200_000);
  assert.deepEqual(state.events, []);
});

test('invalid retention dependencies and duration fail at construction', () => {
  assert.throws(() => createPublicRetentionService(), /db/);
  assert.throws(() => createPublicRetentionService({ db: {}, retentionMs: 0 }), /retentionMs/);
  assert.throws(() => createPublicRetentionService({
    db: {}, retentionMs: 100, save() {}, emit() {}, removeMedia() {}, logger: {}, now: 1
  }), /logger/);
});
