'use strict';

const { getDb, json } = require('./index');

/**
 * All SQL lives here. Functions take an optional `q` (a transaction handle);
 * without it they use the shared connection. Rows are mapped to the camelCase
 * objects the services and engine work with.
 */

const use = (q) => q || getDb();
const one = (res) => res.rows[0] || null;

/* --------------------------------- users --------------------------------- */

function mapUser(r) {
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    passwordHash: r.password_hash,
    gym: { xp: r.xp, streak: r.streak, bestStreak: r.best_streak, lastPlayedDay: r.last_played_day, weekKey: r.week_key, weeklyXp: r.weekly_xp, games: r.games || {} },
  };
}

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, gym: { xp: u.gym.xp, streak: u.gym.streak, bestStreak: u.gym.bestStreak, weeklyXp: u.gym.weeklyXp } });

const users = {
  async create({ name, email, passwordHash }, q) {
    return mapUser(one(await use(q).query('INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING *', [name, email, passwordHash])));
  },
  async byEmail(email, q) {
    return mapUser(one(await use(q).query('SELECT * FROM users WHERE email = $1', [email])));
  },
  async byId(id, q) {
    return mapUser(one(await use(q).query('SELECT * FROM users WHERE id = $1', [id])));
  },
  /** Row-locked read, for read-modify-write of gym progress inside a transaction. */
  async lock(id, q) {
    return mapUser(one(await q.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [id])));
  },
  async saveGym(id, gym, q) {
    await use(q).query(
      'UPDATE users SET xp = $2, streak = $3, best_streak = $4, last_played_day = $5, week_key = $6, weekly_xp = $7, games = $8::jsonb WHERE id = $1',
      [id, gym.xp, gym.streak, gym.bestStreak, gym.lastPlayedDay, gym.weekKey, gym.weeklyXp, json(gym.games)]
    );
  },
  async weeklyTop(weekKey, limit, q) {
    const res = await use(q).query('SELECT id, name, weekly_xp, streak FROM users WHERE week_key = $1 AND weekly_xp > 0 ORDER BY weekly_xp DESC, id LIMIT $2', [weekKey, limit]);
    return res.rows.map((r) => ({ id: r.id, name: r.name, weeklyXp: r.weekly_xp, streak: r.streak }));
  },
};

/* -------------------------------- startups -------------------------------- */

const mapPersona = (r) => ({ id: r.id, name: r.name, age: r.age, occupation: r.occupation, income: r.income, painPoints: r.pain_points, willingnessToPay: r.willingness_to_pay, personality: r.personality, objections: r.objections });

const mapInvestor = (r) => ({
  id: r.id,
  name: r.name,
  firm: r.firm,
  type: r.type,
  personality: r.personality,
  thesis: r.thesis,
  redFlags: r.red_flags,
  checkMin: Number(r.check_min),
  checkMax: Number(r.check_max),
  criteria: r.criteria,
  status: r.status,
  pitchCount: r.pitch_count,
  lastPitchMonth: r.last_pitch_month,
  lastResponse: r.last_response,
  lastFeedback: r.last_feedback,
  offer: r.offer,
  invested: r.invested,
});

const mapStartup = (r) => ({
  id: r.id,
  ownerId: r.owner_id,
  name: r.name,
  description: r.description,
  industry: r.industry,
  targetAudience: r.target_audience,
  market: r.market,
  fundingPreset: r.funding_preset,
  marketAnalysis: r.market_analysis,
  economics: r.economics,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const INVESTOR_COLUMNS = { status: 'status', pitchCount: 'pitch_count', lastPitchMonth: 'last_pitch_month', lastResponse: 'last_response', lastFeedback: 'last_feedback', offer: 'offer', invested: 'invested' };
const INVESTOR_JSON = new Set(['lastFeedback', 'offer', 'invested']);

const startups = {
  async count(ownerId, q) {
    return one(await use(q).query('SELECT count(*)::int AS n FROM startups WHERE owner_id = $1', [ownerId])).n;
  },

  /** Inserts the startup with its personas and investors. Call inside a transaction. */
  async create(s, q) {
    const row = one(
      await q.query(
        `INSERT INTO startups (owner_id, name, description, industry, target_audience, market, funding_preset, market_analysis, economics)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb) RETURNING *`,
        [s.ownerId, s.name, s.description, s.industry, s.targetAudience, s.market, s.fundingPreset, json(s.marketAnalysis), json(s.economics)]
      )
    );
    const startup = mapStartup(row);
    startup.personas = [];
    startup.investors = [];
    for (const [i, p] of s.personas.entries()) {
      const r = await q.query(
        `INSERT INTO personas (startup_id, position, name, age, occupation, income, pain_points, willingness_to_pay, personality, objections)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10::jsonb) RETURNING *`,
        [startup.id, i, p.name, Number.isFinite(p.age) ? Math.round(p.age) : null, p.occupation, p.income, json(p.painPoints), p.willingnessToPay, p.personality, json(p.objections || [])]
      );
      startup.personas.push(mapPersona(one(r)));
    }
    for (const [i, inv] of s.investors.entries()) {
      const r = await q.query(
        `INSERT INTO investors (startup_id, position, name, firm, type, personality, thesis, red_flags, check_min, check_max, criteria)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11::jsonb) RETURNING *`,
        [startup.id, i, inv.name, inv.firm, inv.type, inv.personality, inv.thesis, json(inv.redFlags), inv.checkMin, inv.checkMax, json(inv.criteria)]
      );
      startup.investors.push(mapInvestor(one(r)));
    }
    return startup;
  },

  /** The startup with its people, only if it belongs to ownerId. */
  async owned(ownerId, startupId, q) {
    const db = use(q);
    const row = one(await db.query('SELECT * FROM startups WHERE id = $1 AND owner_id = $2', [startupId, ownerId]));
    if (!row) return null;
    const startup = mapStartup(row);
    // Sequential on purpose: `q` may be a single transaction connection.
    const personas = await db.query('SELECT * FROM personas WHERE startup_id = $1 ORDER BY position', [startupId]);
    const investors = await db.query('SELECT * FROM investors WHERE startup_id = $1 ORDER BY position', [startupId]);
    startup.personas = personas.rows.map(mapPersona);
    startup.investors = investors.rows.map(mapInvestor);
    return startup;
  },

  async list(ownerId, q) {
    const res = await use(q).query(
      `SELECT s.id, s.name, s.description, s.industry, s.market, s.created_at,
              sim.status, sim.horizon, sim.score, sim.metrics, (sim.state->>'month')::int AS month
         FROM startups s LEFT JOIN simulations sim ON sim.startup_id = s.id
        WHERE s.owner_id = $1 ORDER BY s.updated_at DESC`,
      [ownerId]
    );
    return res.rows;
  },

  /** Deletes the startup and, through cascades, everything attached to it. */
  async remove(ownerId, startupId, q) {
    return (await use(q).query('DELETE FROM startups WHERE id = $1 AND owner_id = $2 RETURNING id', [startupId, ownerId])).rows.length > 0;
  },

  async touch(startupId, q) {
    await use(q).query('UPDATE startups SET updated_at = now() WHERE id = $1', [startupId]);
  },

  async latestContext(ownerId, q) {
    return one(await use(q).query('SELECT industry, market FROM startups WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 1', [ownerId]));
  },

  async updateInvestor(investorId, fields, q) {
    const sets = [];
    const params = [investorId];
    for (const [key, value] of Object.entries(fields)) {
      const column = INVESTOR_COLUMNS[key];
      if (!column) throw new Error(`unknown investor field: ${key}`);
      params.push(INVESTOR_JSON.has(key) ? json(value) : value);
      sets.push(`${column} = $${params.length}${INVESTOR_JSON.has(key) ? '::jsonb' : ''}`);
    }
    return mapInvestor(one(await use(q).query(`UPDATE investors SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, params)));
  },

  /** Offers lapse a month after they were made. Returns how many lapsed. */
  async lapseOffers(startupId, currentMonth, q) {
    const res = await use(q).query(
      `UPDATE investors SET offer = NULL, status = 'soft_pass',
              last_response = trim(coalesce(last_response, '') || E'\\n\\n(The offer lapsed without a reply.)')
        WHERE startup_id = $1 AND offer IS NOT NULL AND (offer->>'month')::int < $2 - 1 RETURNING id`,
      [startupId, currentMonth]
    );
    return res.rows.length;
  },
};

/* ------------------------------ simulations ------------------------------- */

const mapSim = (r) => ({
  id: r.id,
  startupId: r.startup_id,
  ownerId: r.owner_id,
  seed: r.seed,
  horizon: r.horizon,
  status: r.status,
  state: r.state,
  metrics: r.metrics,
  pendingPlan: r.pending_plan,
  events: r.events,
  postMortem: r.post_mortem,
  score: r.score,
  turn: r.turn,
});

const simulations = {
  async create(s, q) {
    const row = one(
      await use(q).query('INSERT INTO simulations (startup_id, owner_id, seed, horizon, state, metrics) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb) RETURNING *', [s.startupId, s.ownerId, s.seed, s.horizon, json(s.state), json(s.metrics)])
    );
    return { ...mapSim(row), history: [], pitches: [] };
  },

  /** The simulation with its month-by-month history and pitch log. */
  async byStartup(startupId, q) {
    const db = use(q);
    const row = one(await db.query('SELECT * FROM simulations WHERE startup_id = $1', [startupId]));
    if (!row) return null;
    const sim = mapSim(row);
    const months = await db.query('SELECT entry FROM simulation_months WHERE simulation_id = $1 ORDER BY month', [sim.id]);
    const pitches = await db.query('SELECT investor_id, month, score, decision FROM pitches WHERE simulation_id = $1 ORDER BY id', [sim.id]);
    sim.history = months.rows.map((m) => m.entry);
    sim.pitches = pitches.rows.map((p) => ({ investorId: p.investor_id, month: p.month, score: p.score, decision: p.decision }));
    return sim;
  },

  /** Stores this month's plan unless one is already there (or the turn moved on). */
  async storePlan(simId, turn, plan, q) {
    const row = one(
      await use(q).query(
        `UPDATE simulations SET pending_plan = $3::jsonb, updated_at = now()
          WHERE id = $1 AND turn = $2 AND (pending_plan IS NULL OR (pending_plan->>'month')::int <> $4) RETURNING pending_plan`,
        [simId, turn, json(plan), plan.month]
      )
    );
    return row ? row.pending_plan : null;
  },

  /**
   * Applies a played month: only succeeds if nobody else advanced this
   * simulation first (turn check). Call inside a transaction.
   */
  async applyMonth(simId, turn, update, entry, q) {
    const row = one(
      await q.query(
        `UPDATE simulations
            SET state = $3::jsonb, metrics = $4::jsonb, pending_plan = NULL, status = $5, events = $6::jsonb,
                score = COALESCE($7, score), post_mortem = COALESCE($8::jsonb, post_mortem), turn = turn + 1, updated_at = now()
          WHERE id = $1 AND turn = $2 RETURNING *`,
        [simId, turn, json(update.state), json(update.metrics), update.status, json(update.events), update.score ?? null, json(update.postMortem)]
      )
    );
    if (!row) return null;
    await q.query('INSERT INTO simulation_months (simulation_id, month, entry) VALUES ($1, $2, $3::jsonb)', [simId, entry.month, json(entry)]);
    return mapSim(row);
  },

  /** Replace the engine state outside a monthly turn (e.g. investment received). Turn-checked. */
  async setState(simId, turn, state, metrics, q) {
    return mapSim(one(await use(q).query('UPDATE simulations SET state = $3::jsonb, metrics = $4::jsonb, turn = turn + 1, updated_at = now() WHERE id = $1 AND turn = $2 RETURNING *', [simId, turn, json(state), json(metrics)])));
  },

  async setPostMortem(simId, postMortem, q) {
    await use(q).query('UPDATE simulations SET post_mortem = $2::jsonb WHERE id = $1', [simId, json(postMortem)]);
  },

  async addPitch(simId, p, q) {
    await use(q).query('INSERT INTO pitches (simulation_id, investor_id, month, score, decision) VALUES ($1, $2, $3, $4, $5)', [simId, p.investorId, p.month, p.score, p.decision]);
  },

  async leaderboard(limit, q) {
    const res = await use(q).query(
      `SELECT u.name AS founder, s.name AS startup, s.industry, sim.score, sim.status, (sim.metrics->>'MRR')::float AS mrr,
              (SELECT count(*)::int FROM simulation_months m WHERE m.simulation_id = sim.id) AS months
         FROM simulations sim JOIN startups s ON s.id = sim.startup_id JOIN users u ON u.id = sim.owner_id
        WHERE sim.status <> 'active' AND sim.score IS NOT NULL
        ORDER BY sim.score DESC, sim.updated_at LIMIT $1`,
      [limit]
    );
    return res.rows;
  },
};

/* ---------------------------------- chat ---------------------------------- */

const chats = {
  /** The most recent messages of a thread, oldest first. */
  async messages(startupId, kind, targetId, limit = 200, q) {
    const res = await use(q).query(
      'SELECT role, content, created_at FROM (SELECT * FROM chat_messages WHERE startup_id = $1 AND kind = $2 AND target_id = $3 ORDER BY id DESC LIMIT $4) t ORDER BY id',
      [startupId, kind, targetId, limit]
    );
    return res.rows.map((r) => ({ role: r.role, content: r.content, at: r.created_at }));
  },
  async add(startupId, kind, targetId, messages, q) {
    for (const m of messages) {
      await use(q).query('INSERT INTO chat_messages (startup_id, kind, target_id, role, content) VALUES ($1, $2, $3, $4, $5)', [startupId, kind, targetId, m.role, m.content]);
    }
  },
};

/* ----------------------------------- gym ---------------------------------- */

const mapChallenge = (r) => (r ? { id: r.id, ownerId: r.owner_id, game: r.game, level: r.level, title: r.title, public: r.public, key: r.key, result: r.result, answeredAt: r.answered_at } : null);

const gym = {
  async countLastDay(ownerId, q) {
    return one(await use(q).query("SELECT count(*)::int AS n FROM gym_challenges WHERE owner_id = $1 AND created_at >= now() - interval '1 day'", [ownerId])).n;
  },
  async recentTitles(ownerId, game, q) {
    return (await use(q).query('SELECT title FROM gym_challenges WHERE owner_id = $1 AND game = $2 AND title IS NOT NULL ORDER BY created_at DESC LIMIT 8', [ownerId, game])).rows.map((r) => r.title);
  },
  /** Unanswered challenges are disposable after a day; answered ones are history. */
  async purgeStale(ownerId, q) {
    await use(q).query("DELETE FROM gym_challenges WHERE owner_id = $1 AND answered_at IS NULL AND created_at < now() - interval '1 day'", [ownerId]);
  },
  async create(c, q) {
    return mapChallenge(one(await use(q).query('INSERT INTO gym_challenges (owner_id, game, level, title, public, key) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb) RETURNING *', [c.ownerId, c.game, c.level, c.title, json(c.public), json(c.key)])));
  },
  async owned(ownerId, id, q) {
    return mapChallenge(one(await use(q).query('SELECT * FROM gym_challenges WHERE id = $1 AND owner_id = $2', [id, ownerId])));
  },
  /** Marks the challenge answered exactly once; false if it already was. */
  async claim(id, result, q) {
    return (await use(q).query('UPDATE gym_challenges SET answered_at = now(), result = $2::jsonb WHERE id = $1 AND answered_at IS NULL RETURNING id', [id, json(result)])).rows.length > 0;
  },
};

/* ------------------------------- AI usage -------------------------------- */

const usage = {
  /**
   * Atomically charge `units` to the user's day. Returns the new total, or null
   * if that would exceed `limit` (nothing is charged in that case).
   */
  async spend(userId, day, units, limit, q) {
    if (units > limit) return null;
    const res = await use(q).query(
      `INSERT INTO ai_usage (user_id, day, units) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, day) DO UPDATE SET units = ai_usage.units + EXCLUDED.units
       WHERE ai_usage.units + EXCLUDED.units <= $4
       RETURNING units`,
      [userId, day, units, limit]
    );
    return res.rows[0] ? res.rows[0].units : null;
  },
  async refund(userId, day, units, q) {
    await use(q).query('UPDATE ai_usage SET units = GREATEST(0, units - $3) WHERE user_id = $1 AND day = $2', [userId, day, units]);
  },
  async today(userId, day, q) {
    const res = await use(q).query('SELECT units FROM ai_usage WHERE user_id = $1 AND day = $2', [userId, day]);
    return res.rows[0] ? res.rows[0].units : 0;
  },
};

module.exports = { users, startups, simulations, chats, gym, usage, publicUser };
