'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createPgDb, createPgliteDb, setDb, migrate } = require('../src/db');
const { createApp } = require('../src/app');
const { loadEnv } = require('../src/config/env');
const { setProvider } = require('../src/ai/client');
const { createMockAI } = require('./helpers/mockAI');

let db;
const count = async (table) => (await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
let app;
let ai;
let alice; // supertest agents keep each user's cookie
let bob;
let startupId;

const STARTUP = { name: 'FitMind', description: 'AI fitness coach for college students who cannot afford a trainer.', industry: 'Health & Fitness', targetAudience: 'College students aged 18-25', market: 'India', fundingPreset: 'pre_seed', horizon: 12 };

test.before(async () => {
  if (process.env.TEST_DATABASE_URL) {
    // Run the same suite through the production `pg` driver against a real server:
    //   TEST_DATABASE_URL=postgresql://... npm test     (the database is wiped first)
    db = createPgDb({ connectionString: process.env.TEST_DATABASE_URL, ssl: process.env.TEST_DATABASE_SSL === 'true', transport: process.env.TEST_DATABASE_TRANSPORT || 'tcp', max: Number(process.env.TEST_DATABASE_POOL || 10) });
    await db.exec('DROP TABLE IF EXISTS ai_usage, gym_challenges, chat_messages, pitches, simulation_months, simulations, investors, personas, startups, users CASCADE');
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    db = createPgliteDb(new PGlite());
  }
  setDb(db);
  await migrate(db);
  await migrate(db); // schema must be safe to run on every boot
  const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: 'pglite://memory', JWT_SECRET: 'test-secret-that-is-long-enough-123456', AI_DAILY_LIMIT: '100000' });
  ai = createMockAI();
  setProvider(ai.complete);
  app = createApp(env);
  alice = request.agent(app);
  bob = request.agent(app);
});

test.after(async () => {
  await db.close();
});

test('auth: signup, me, duplicate, wrong password, protected routes', async () => {
  assert.equal((await request(app).get('/api/startups')).status, 401);

  const bad = await alice.post('/api/auth/signup').send({ name: 'A', email: 'nope', password: '123' });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.details.length >= 2);

  const res = await alice.post('/api/auth/signup').send({ name: 'Alice', email: 'Alice@Example.com', password: 'correct horse battery' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.user.email, 'alice@example.com');
  assert.equal(res.body.data.user.passwordHash, undefined);
  assert.match(res.headers['set-cookie'][0], /HttpOnly/);

  assert.equal((await alice.get('/api/auth/me')).body.data.user.name, 'Alice');
  assert.equal((await request(app).post('/api/auth/signup').send({ name: 'Al', email: 'alice@example.com', password: 'whatever123' })).status, 409);
  assert.equal((await request(app).post('/api/auth/login').send({ email: 'alice@example.com', password: 'wrong' })).status, 401);
  assert.equal((await request(app).post('/api/auth/login').send({ email: 'alice@example.com', password: 'correct horse battery' })).status, 200);

  await bob.post('/api/auth/signup').send({ name: 'Bob', email: 'bob@example.com', password: 'another password' });
});

test('startup creation: validated, AI failure leaves nothing behind', async () => {
  assert.equal((await alice.post('/api/startups').send({ name: 'X' })).status, 400);

  ai.failOn('blueprint');
  const failed = await alice.post('/api/startups').send(STARTUP);
  assert.equal(failed.status, 502);
  assert.equal(await count('startups'), 0);
  assert.equal(await count('investors'), 0);

  const res = await alice.post('/api/startups').send(STARTUP);
  assert.equal(res.status, 201);
  startupId = res.body.data.startup.id;
  const { startup, simulation } = res.body.data;
  assert.equal(startup.personas.length, 3);
  assert.equal(startup.investors.length, 5);
  for (const inv of startup.investors) {
    assert.equal(inv.criteria, undefined, 'investor criteria must stay private');
    assert.ok(inv.checkMax <= 1000000000, 'absurd cheque size was clamped');
    assert.ok(inv.checkMin >= 500000);
  }
  assert.equal(simulation.month, 1);
  assert.equal(simulation.metrics.cash, 7500000);
  assert.equal(simulation.metrics.MRR, 0);
});

test('ownership: another user cannot see or touch the startup', async () => {
  assert.equal((await bob.get(`/api/startups/${startupId}`)).status, 404);
  assert.equal((await bob.get(`/api/startups/${startupId}/plan`)).status, 404);
  assert.equal((await bob.post(`/api/startups/${startupId}/advance`).send({ actionIds: [] })).status, 404);
  assert.equal((await bob.delete(`/api/startups/${startupId}`)).status, 404);
  assert.equal((await bob.get('/api/startups')).body.data.length, 0);
  assert.equal((await alice.get('/api/startups')).body.data.length, 1);
  assert.equal((await alice.get('/api/startups/not-an-id')).status, 404);
});

test('month plan: generated once, clamped, stable', async () => {
  const before = ai.count('monthPlan');
  const a = await alice.get(`/api/startups/${startupId}/plan`);
  const b = await alice.get(`/api/startups/${startupId}/plan`);
  assert.equal(a.status, 200);
  assert.equal(ai.count('monthPlan'), before + 1, 'second read must reuse the stored plan');
  assert.deepEqual(a.body.data, b.body.data);
  const plan = a.body.data;
  assert.equal(plan.event, null, 'no event in month 1');
  assert.equal(plan.capacity, 2);
  const absurd = plan.actions.find((x) => x.title === 'Absurd moonshot');
  assert.ok(absurd.cost <= 7500000 * 0.6 && absurd.successProbability <= 0.95 && absurd.effects.newUsers.max <= 400);
  assert.equal(new Set(plan.actions.map((x) => x.id)).size, plan.actions.length);
});

test('advance: rules enforced, numbers consistent', async () => {
  const plan = (await alice.get(`/api/startups/${startupId}/plan`)).body.data;
  const ids = plan.actions.map((a) => a.id);
  assert.equal((await alice.post(`/api/startups/${startupId}/advance`).send({ actionIds: ids.slice(0, 3) })).status, 400, 'over capacity');
  assert.equal((await alice.post(`/api/startups/${startupId}/advance`).send({ actionIds: ['nope'] })).status, 400, 'unknown move');

  const res = await alice.post(`/api/startups/${startupId}/advance`).send({ actionIds: ids.slice(0, 2) });
  assert.equal(res.status, 200);
  const m = res.body.data.simulation.metrics;
  assert.equal(res.body.data.simulation.month, 2);
  assert.equal(m.ARR, m.MRR * 12);
  assert.equal(m.MRR, m.customers * m.price);
  assert.equal(res.body.data.entry.actions.length, 2);
  assert.ok(res.body.data.entry.narrative.length > 0);
  // Replaying the stale plan must not work.
  assert.equal((await alice.post(`/api/startups/${startupId}/advance`).send({ actionIds: ids.slice(0, 2) })).status, 400);
});

test('customers and investors: chat, pitch, one pitch per month, offers', async () => {
  const { startup } = (await alice.get(`/api/startups/${startupId}`)).body.data;
  const persona = startup.personas[0];
  const chat = await alice.post(`/api/startups/${startupId}/personas/${persona.id}/chat`).send({ message: 'Would you pay ₹399?' });
  assert.equal(chat.status, 200);
  assert.equal(chat.body.data.messages.length, 2);
  assert.equal((await alice.get(`/api/startups/${startupId}/personas/${persona.id}/chat`)).body.data.length, 2);
  assert.equal((await alice.post(`/api/startups/${startupId}/personas/00000000-0000-4000-8000-000000000000/chat`).send({ message: 'hi' })).status, 404);
  assert.equal((await alice.post(`/api/startups/${startupId}/personas/not-a-uuid/chat`).send({ message: 'hi' })).status, 404);
  assert.equal((await bob.get(`/api/startups/${startupId}/personas/${persona.id}/chat`)).status, 404);

  const inv = startup.investors[0];
  assert.equal((await alice.post(`/api/startups/${startupId}/investors/${inv.id}/pitch`).send({ pitch: 'too short' })).status, 400);
  const pitchText = 'We help college students get a personal fitness plan for ₹399 a month. We have early paying users and want to prove the campus ambassador channel.';
  const p = await alice.post(`/api/startups/${startupId}/investors/${inv.id}/pitch`).send({ pitch: pitchText });
  assert.equal(p.status, 200);
  assert.ok(['term_sheet', 'counter_offer', 'soft_pass', 'rejected'].includes(p.body.data.decision));
  assert.equal(p.body.data.investor.criteria, undefined);
  assert.equal((await alice.post(`/api/startups/${startupId}/investors/${inv.id}/pitch`).send({ pitch: pitchText })).status, 400, 'second pitch same month');

  const before = (await alice.get(`/api/startups/${startupId}`)).body.data.simulation.metrics;
  if (p.body.data.offer) {
    const accepted = await alice.post(`/api/startups/${startupId}/investors/${inv.id}/offer`).send({ accept: true });
    assert.equal(accepted.status, 200);
    const after = accepted.body.data.simulation.metrics;
    assert.equal(after.cash, before.cash + p.body.data.offer.amount);
    assert.ok(after.founderEquity < 100);
    assert.equal(accepted.body.data.investor.status, 'invested');
  } else {
    assert.equal((await alice.post(`/api/startups/${startupId}/investors/${inv.id}/offer`).send({ accept: true })).status, 400);
  }
  const ichat = await alice.post(`/api/startups/${startupId}/investors/${inv.id}/chat`).send({ message: 'What would change your mind?' });
  assert.equal(ichat.status, 200);
  assert.ok(ichat.body.data.messages.length >= 4, 'formal pitch is part of the conversation');
});

test('full run: events need a choice, simulation ends, post-mortem and leaderboard', async () => {
  assert.equal((await alice.get(`/api/startups/${startupId}/postmortem`)).status, 400, 'not before the end');
  let status = 'active';
  let sawEvent = false;
  for (let guard = 0; guard < 30 && status === 'active'; guard++) {
    const plan = (await alice.get(`/api/startups/${startupId}/plan`)).body.data;
    const body = { actionIds: plan.actions.filter((a) => a.affordable).slice(0, plan.capacity).map((a) => a.id) };
    if (plan.event) {
      sawEvent = true;
      assert.equal((await alice.post(`/api/startups/${startupId}/advance`).send(body)).status, 400, 'event must be answered');
      body.eventOptionId = plan.event.options[0].id;
    }
    const res = await alice.post(`/api/startups/${startupId}/advance`).send(body);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    status = res.body.data.simulation.status;
  }
  assert.ok(['completed', 'failed'].includes(status));
  assert.ok(sawEvent, 'at least one event should fire in a 12-month run');
  assert.equal((await alice.get(`/api/startups/${startupId}/plan`)).status, 400);

  const pm = await alice.get(`/api/startups/${startupId}/postmortem`);
  assert.equal(pm.status, 200);
  const sc = pm.body.data.scorecard;
  assert.ok(sc.overall >= 0 && sc.overall <= 1000);
  assert.ok(pm.body.data.text.verdict);
  const calls = ai.count('postMortem');
  await alice.get(`/api/startups/${startupId}/postmortem`);
  assert.equal(ai.count('postMortem'), calls, 'post-mortem is cached');

  const lb = await bob.get('/api/leaderboard');
  assert.equal(lb.body.data[0].startup, 'FitMind');
  assert.equal(lb.body.data[0].founder, 'Alice');
});

test('gym: every game generates, grades, awards XP once, hides the key', async () => {
  const overview = (await alice.get('/api/gym')).body.data;
  assert.equal(overview.games.length, 6);
  assert.equal(overview.xp, 0);

  const answers = { unit_economics: 500, red_flag: 0, says_vs_means: 1, prioritize: [0, 1, 2, 3], fermi: 9000000, pitch30: 'FarmLink connects restaurants directly with 120 local farms for fresher produce at lower cost.' };
  let totalXp = 0;
  for (const game of overview.games) {
    const start = await alice.post(`/api/gym/${game.id}/start`);
    assert.equal(start.status, 201, `${game.id}: ${JSON.stringify(start.body)}`);
    assert.equal(start.body.data.key, undefined);
    assert.equal(JSON.stringify(start.body).includes('correctIndex'), false, `${game.id} leaked its answer`);
    assert.equal(JSON.stringify(start.body).includes('idealOrder'), false);
    const id = start.body.data.id;

    assert.equal((await bob.post(`/api/gym/challenges/${id}/answer`).send({ answer: answers[game.id] })).status, 404, 'other users cannot answer it');
    const res = await alice.post(`/api/gym/challenges/${id}/answer`).send({ answer: answers[game.id] });
    assert.equal(res.status, 200, `${game.id}: ${JSON.stringify(res.body)}`);
    const { result, xp } = res.body.data;
    assert.ok(result.score >= 0 && result.score <= 1);
    assert.ok(result.feedback.length > 0);
    totalXp += xp;
    assert.equal((await alice.post(`/api/gym/challenges/${id}/answer`).send({ answer: answers[game.id] })).status, 409, 'no double XP');
  }
  assert.equal((await alice.post('/api/gym/nonsense/start')).status, 404);

  const after = (await alice.get('/api/gym')).body.data;
  assert.equal(after.xp, totalXp);
  assert.ok(after.xp > 0);
  assert.equal(after.streak, 1);
  assert.equal(after.playedToday, true);
  const lb = (await alice.get('/api/gym/leaderboard')).body.data;
  assert.equal(lb.entries[0].name, 'Alice');
  assert.equal(lb.entries[0].you, true);
});

test('gym: unit economics answer is computed by code, not the model', async () => {
  // Mock scenario: spend 200000, 400 customers, ₹500, 60% margin, 5% churn → CAC 500, LTV 6000.
  for (let i = 0; i < 6; i++) {
    const start = await bob.post('/api/gym/unit_economics/start');
    const prompt = start.body.data.challenge.prompt;
    const correct = prompt.includes('CAC)') ? 500 : prompt.includes('LTV)') ? 6000 : null;
    if (correct === null) continue;
    const res = await bob.post(`/api/gym/challenges/${start.body.data.id}/answer`).send({ answer: correct });
    assert.equal(res.body.data.result.score, 1, prompt);
    assert.equal(res.body.data.result.correct, true);
  }
});

test('delete removes the startup and everything attached', async () => {
  assert.equal((await alice.delete(`/api/startups/${startupId}`)).status, 200);
  assert.equal((await alice.get(`/api/startups/${startupId}`)).status, 404);
  assert.equal((await alice.get('/api/startups')).body.data.length, 0);
  for (const table of ['simulations', 'simulation_months', 'personas', 'investors', 'pitches', 'chat_messages']) {
    assert.equal(await count(table), 0, `${table} should be empty after the cascade`);
  }
  assert.equal(await count('users'), 2, 'deleting a startup must not delete users');
});

test('daily AI quota: charged per use, saved plans are free, failures refunded, race-safe', async () => {
  const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: 'pglite://memory', JWT_SECRET: 'test-secret-that-is-long-enough-123456', AI_DAILY_LIMIT: '7' });
  const small = createApp(env);
  const signup = async (name) => {
    const agent = request.agent(small);
    const res = await agent.post('/api/auth/signup').send({ name, email: `${name.toLowerCase()}@quota.test`, password: 'a long enough password' });
    assert.equal(res.status, 201);
    return agent;
  };
  const used = async (agent) => (await agent.get('/api/usage')).body.data;

  const carol = await signup('Carol');
  assert.deepEqual({ used: (await used(carol)).used, limit: (await used(carol)).limit }, { used: 0, limit: 7 });

  // creating a startup costs 5
  const created = await carol.post('/api/startups').send(STARTUP);
  assert.equal(created.status, 201);
  assert.equal((await used(carol)).used, 5);

  // the first plan of a month costs 2; reloading it is free
  const id = created.body.data.startup.id;
  assert.equal((await carol.get(`/api/startups/${id}/plan`)).status, 200);
  assert.equal((await used(carol)).used, 7);
  assert.equal((await carol.get(`/api/startups/${id}/plan`)).status, 200);
  assert.equal((await used(carol)).used, 7);

  // out of allowance: refused with 429, and nothing is half-created or charged
  const startupsBefore = (await carol.get('/api/startups')).body.data.length;
  const refused = await carol.post('/api/startups').send(STARTUP);
  assert.equal(refused.status, 429);
  assert.match(refused.body.message, /allowance/);
  assert.equal((await used(carol)).used, 7);
  assert.equal((await carol.get('/api/startups')).body.data.length, startupsBefore);
  assert.equal((await used(carol)).remaining, 0);

  // a model outage is the platform's fault, so the user is not charged
  const dave = await signup('Dave');
  ai.failOn('blueprint');
  assert.equal((await dave.post('/api/startups').send(STARTUP)).status, 502);
  for (let i = 0; i < 40 && (await used(dave)).used !== 0; i++) await new Promise((r) => setTimeout(r, 25));
  assert.equal((await used(dave)).used, 0);

  // two simultaneous requests can never overspend: exactly one gets through
  const erin = await signup('Erin');
  const [a, b] = await Promise.all([erin.post('/api/startups').send(STARTUP), erin.post('/api/startups').send(STARTUP)]);
  assert.deepEqual([a.status, b.status].sort(), [201, 429]);
  assert.equal((await used(erin)).used, 5);

  // allowances are per user
  assert.equal((await used(await signup('Frank'))).used, 0);
});
