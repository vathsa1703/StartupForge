'use strict';

const repo = require('../db/repo');
const { HttpError, wrap } = require('./errors');

/**
 * Daily AI allowance per user.
 *
 * Every AI call costs real money, so each account gets a fixed number of
 * "units" per UTC day (AI_DAILY_LIMIT). A route declares what it costs:
 * creating a startup is several model calls, a chat message is one. The charge
 * is a single atomic SQL statement, so two parallel requests can never push a
 * user past the limit, and it works across any number of server instances.
 *
 * Failed requests (5xx, e.g. the model was down) are refunded.
 */

const today = () => new Date().toISOString().slice(0, 10);

function nextResetISO() {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
}

function createQuota(env) {
  const limit = env.AI_DAILY_LIMIT;

  /**
   * @param {number} weight units this route costs
   * @param {(req) => boolean} [isFree] return true when the request will not call the AI (e.g. a saved plan)
   */
  function quota(weight, isFree) {
    return wrap(async (req, res, next) => {
      if (isFree && isFree(req)) return next();
      const day = today();
      const used = await repo.usage.spend(req.user.id, day, weight, limit);
      if (used === null) {
        throw new HttpError(429, `You have used today's AI allowance (${limit} units). It resets at midnight UTC.`, [{ field: 'quota', message: `Resets at ${nextResetISO()}` }]);
      }
      res.on('finish', () => {
        if (res.statusCode >= 500) repo.usage.refund(req.user.id, day, weight).catch((err) => console.error('[quota] refund failed:', err.message));
      });
      next();
    });
  }

  async function status(user) {
    const used = await repo.usage.today(user.id, today());
    return { used, limit, remaining: Math.max(0, limit - used), resetsAt: nextResetISO() };
  }

  return { quota, status };
}

module.exports = { createQuota };
