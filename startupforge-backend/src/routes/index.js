'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { rateLimit } = require('express-rate-limit');
const repo = require('../db/repo');
const { wrap, HttpError } = require('../middleware/errors');
const { validateBody } = require('../middleware/validate');
const simService = require('../services/simulation.service');
const gymService = require('../services/gym.service');
const { createQuota } = require('../middleware/quota');

const text = (min, max) => z.string().trim().min(min, `At least ${min} characters`).max(max, `At most ${max} characters`);

const schemas = {
  signup: z.object({ name: text(2, 80), email: z.string().trim().toLowerCase().email('Enter a valid email'), password: z.string().min(8, 'At least 8 characters').max(128) }),
  login: z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email'), password: z.string().min(1, 'Enter your password').max(128) }),
  startup: z.object({
    name: text(2, 80),
    description: text(20, 1000),
    industry: text(2, 80),
    targetAudience: text(5, 300),
    market: text(2, 80).default('India'),
    fundingPreset: z.enum(Object.keys(simService.FUNDING_PRESETS)).default('friends_family'),
    horizon: z.coerce.number().int().refine((v) => [12, 18, 24].includes(v), 'Choose 12, 18 or 24 months').default(12),
  }),
  advance: z.object({ actionIds: z.array(z.string().max(60)).max(6).default([]), eventOptionId: z.string().max(10).nullish() }),
  pitch: z.object({ pitch: text(40, 3000) }),
  offer: z.object({ accept: z.boolean() }),
  message: z.object({ message: text(1, 2000) }),
  answer: z.object({ answer: z.union([z.number(), z.string().max(700), z.array(z.number()).max(8)]) }),
};

function createRouter({ env, auth }) {
  const router = express.Router();
  const isTest = env.NODE_ENV === 'test';
  const limiter = (windowMs, limit, message) =>
    rateLimit({ windowMs, limit, standardHeaders: true, legacyHeaders: false, skip: () => isTest, message: { success: false, message } });

  const authLimiter = limiter(15 * 60 * 1000, 30, 'Too many attempts. Try again in a few minutes.');
  // AI calls cost money: cap them per signed-in user.
  const aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => isTest,
    keyGenerator: (req) => `u:${req.user?.id}`,
    message: { success: false, message: 'Slow down a little. Try again in a minute.' },
  });

  const { quota, status: quotaStatus } = createQuota(env);

  const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

  /* ------------------------------- auth -------------------------------- */

  router.post('/auth/signup', authLimiter, validateBody(schemas.signup), wrap(async (req, res) => {
    const { name, email, password } = req.body;
    if (await repo.users.byEmail(email)) throw new HttpError(409, 'An account with this email already exists');
    // The unique index on email is the real guard; a race surfaces as a 409 from the error handler.
    const user = await repo.users.create({ name, email, passwordHash: await bcrypt.hash(password, 12) });
    auth.issue(res, user);
    ok(res, { user: repo.publicUser(user) }, 201);
  }));

  router.post('/auth/login', authLimiter, validateBody(schemas.login), wrap(async (req, res) => {
    const user = await repo.users.byEmail(req.body.email);
    // Same message either way so the form can't be used to discover accounts.
    if (!user || !(await bcrypt.compare(req.body.password, user.passwordHash))) throw new HttpError(401, 'Wrong email or password');
    auth.issue(res, user);
    ok(res, { user: repo.publicUser(user) });
  }));

  router.post('/auth/logout', (req, res) => {
    auth.clear(res);
    ok(res, {});
  });

  router.get('/auth/me', auth.requireAuth, (req, res) => ok(res, { user: repo.publicUser(req.user) }));

  /* ------------------------------ startups ------------------------------ */

  router.use('/startups', auth.requireAuth);
  router.use('/gym', auth.requireAuth);

  /** Loads the startup + simulation and guarantees they belong to the caller. */
  const owned = wrap(async (req, res, next) => {
    Object.assign(req, await simService.loadOwned(req.user.id, req.params.id));
    next();
  });

  router.get('/startups', wrap(async (req, res) => ok(res, await simService.listStartups(req.user))));

  router.post('/startups', aiLimiter, validateBody(schemas.startup), quota(5), wrap(async (req, res) => {
    const { startup, sim } = await simService.createStartup(req.user, req.body);
    ok(res, { startup: simService.publicStartup(startup), simulation: simService.publicSimulation(sim) }, 201);
  }));

  router.get('/startups/:id', owned, (req, res) => ok(res, { startup: simService.publicStartup(req.startup), simulation: simService.publicSimulation(req.sim) }));

  router.delete('/startups/:id', wrap(async (req, res) => {
    await simService.deleteStartup(req.user, req.params.id);
    ok(res, {});
  }));

  // A plan already generated for this month is served from the database, so it costs nothing.
  const planIsSaved = (req) => req.sim.pendingPlan && req.sim.pendingPlan.month === req.sim.state.month;
  router.get('/startups/:id/plan', aiLimiter, owned, quota(2, planIsSaved), wrap(async (req, res) => ok(res, await simService.getPlan(req.startup, req.sim))));

  router.post('/startups/:id/advance', aiLimiter, owned, validateBody(schemas.advance), quota(2), wrap(async (req, res) => {
    const { report, entry, sim } = await simService.advance(req.startup, req.sim, req.body);
    ok(res, { report, entry, simulation: simService.publicSimulation(sim) });
  }));

  router.get('/startups/:id/postmortem', aiLimiter, owned, quota(2, (req) => Boolean(req.sim.postMortem?.text)), wrap(async (req, res) => ok(res, await simService.postMortem(req.startup, req.sim))));

  /* ------------------------------ investors ----------------------------- */

  router.post('/startups/:id/investors/:investorId/pitch', aiLimiter, owned, validateBody(schemas.pitch), quota(2), wrap(async (req, res) =>
    ok(res, await simService.pitch(req.startup, req.sim, req.params.investorId, req.body.pitch))));

  router.post('/startups/:id/investors/:investorId/offer', owned, validateBody(schemas.offer), wrap(async (req, res) => {
    const { investor, sim } = await simService.respondToOffer(req.startup, req.sim, req.params.investorId, req.body.accept);
    ok(res, { investor, simulation: simService.publicSimulation(sim) });
  }));

  /* -------------------------------- chats ------------------------------- */

  for (const [segment, kind, param] of [['investors', 'investor', 'investorId'], ['personas', 'persona', 'personaId']]) {
    router.get(`/startups/:id/${segment}/:${param}/chat`, owned, wrap(async (req, res) => ok(res, await simService.chatHistory(req.startup, kind, req.params[param]))));
    router.post(`/startups/:id/${segment}/:${param}/chat`, aiLimiter, owned, validateBody(schemas.message), quota(1), wrap(async (req, res) =>
      ok(res, await simService.chat(req.startup, req.sim, kind, req.params[param], req.body.message))));
  }

  /* ----------------------------- leaderboard ---------------------------- */

  router.get('/leaderboard', auth.requireAuth, wrap(async (req, res) => ok(res, await simService.leaderboard())));

  /* --------------------------------- gym -------------------------------- */

  router.get('/usage', auth.requireAuth, wrap(async (req, res) => ok(res, await quotaStatus(req.user))));

  router.get('/gym', (req, res) => ok(res, gymService.overview(req.user)));
  router.get('/gym/leaderboard', wrap(async (req, res) => ok(res, await gymService.weeklyLeaderboard(req.user))));
  router.post('/gym/:game/start', aiLimiter, quota(1), wrap(async (req, res) => ok(res, await gymService.start(req.user, req.params.game), 201)));
  router.post('/gym/challenges/:challengeId/answer', aiLimiter, validateBody(schemas.answer), wrap(async (req, res) =>
    ok(res, await gymService.answer(req.user, req.params.challengeId, req.body.answer))));

  return router;
}

module.exports = { createRouter };
