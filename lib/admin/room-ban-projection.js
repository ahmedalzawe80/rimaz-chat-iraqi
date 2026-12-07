'use strict';

function projectActiveRoomBans(roomBans, now = Date.now()) {
  return Object.entries(roomBans && typeof roomBans === 'object' ? roomBans : {})
    .flatMap(([room, items]) => (Array.isArray(items) ? items : [])
      .filter(item => {
        if (typeof item === 'string') return !!item;
        if (!item || typeof item !== 'object' || !item.name) return false;
        return !(item.until && Number(item.until) <= now);
      })
      .map(item => ({
        room,
        name: typeof item === 'string' ? item : item.name,
        until: typeof item === 'string' ? null : (item.until || null)
      })));
}

module.exports = { projectActiveRoomBans };
