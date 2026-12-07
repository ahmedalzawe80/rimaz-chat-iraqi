'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { projectActiveRoomBans } = require('../lib/admin/room-ban-projection');

test('room-ban projection hides expired timed bans but retains active and legacy permanent bans', () => {
  const now = 10_000;
  const result = projectActiveRoomBans({
    public: [
      { name: 'Expired', until: now },
      { name: 'Active', until: now + 1 },
      'LegacyPermanent',
      { name: 'LegacyObjectPermanent' }
    ],
    private: [{ name: 'AlsoExpired', until: now - 1 }]
  }, now);

  assert.deepEqual(result, [
    { room: 'public', name: 'Active', until: now + 1 },
    { room: 'public', name: 'LegacyPermanent', until: null },
    { room: 'public', name: 'LegacyObjectPermanent', until: null }
  ]);
});

test('room-ban projection ignores malformed entries without mutating source state', () => {
  const source = { public: [null, {}, 7, { name: 'Expired', until: 1 }] };
  const before = structuredClone(source);
  assert.deepEqual(projectActiveRoomBans(source, 2), []);
  assert.deepEqual(source, before);
});
