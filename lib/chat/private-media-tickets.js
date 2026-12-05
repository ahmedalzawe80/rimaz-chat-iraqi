'use strict';

const DEFAULT_TTL_MS = 15 * 60 * 1000;

function createPrivateMediaTicketStore({
  randomBytes,
  now = Date.now,
  tickets = new Map(),
  maxTickets = 4096,
  maxPerAccount = 32,
  ttlMs = DEFAULT_TTL_MS
} = {}) {
  if (typeof randomBytes !== 'function') {
    throw new TypeError('randomBytes must be a function');
  }
  if (typeof now !== 'function') {
    throw new TypeError('now must be a function');
  }
  if (!(tickets instanceof Map)) {
    throw new TypeError('tickets must be a Map');
  }

  for (const [name, value] of Object.entries({ maxTickets, maxPerAccount, ttlMs })) {
    if (!Number.isInteger(value) || value < 1) {
      throw new RangeError(name + ' must be a positive integer');
    }
  }

  function prune(at = now()) {
    let removed = 0;
    for (const [token, ticket] of tickets) {
      if (!ticket || !Number.isFinite(ticket.expiresAt) || ticket.expiresAt <= at) {
        tickets.delete(token);
        removed++;
      }
    }
    return removed;
  }

  function issue(filename, account, at = now()) {
    let accountTicketCount = 0;

    for (const [token, ticket] of tickets) {
      if (!ticket || ticket.expiresAt <= at) {
        tickets.delete(token);
        continue;
      }

      if (ticket.account === account) {
        accountTicketCount++;
        if (ticket.filename === filename) {
          ticket.expiresAt = at + ttlMs;
          return { token, ticket, reused: true };
        }
      }
    }

    if (accountTicketCount >= maxPerAccount) return { error: 'account-limit' };
    if (tickets.size >= maxTickets) return { error: 'global-limit' };

    const token = Buffer.from(randomBytes(32)).toString('hex');
    if (!/^[a-f0-9]{64}$/.test(token)) {
      throw new Error('randomBytes must return 32 bytes');
    }

    const ticket = {
      filename,
      account,
      expiresAt: at + ttlMs
    };
    tickets.set(token, ticket);
    return { token, ticket, reused: false };
  }

  return {
    issue,
    prune,
    get: token => tickets.get(token),
    delete: token => tickets.delete(token),
    clear: () => tickets.clear(),
    tickets
  };
}

module.exports = {
  createPrivateMediaTicketStore,
  DEFAULT_TTL_MS
};
