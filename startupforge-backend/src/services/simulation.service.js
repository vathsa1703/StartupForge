'use strict';

const { getDb, isUuid } = require('../db');
const repo = require('../db/repo');
const { HttpError, badRequest, notFound } = require('../middleware/errors');
const { initialState, metrics, FUNDING_PRESETS } = require('../engine/economics');
const { advanceMonth } = require('../engine/month');
const { createRng, newSeed } = require('../engine/rng');
const { sanitizeActions, sanitizeEvent, sanitizeInvestor } = require('../engine/guardrails');
const { evaluatePitch, acceptOffer } = require('../engine/investors');
const { founderScorecard } = require('../engine/scoring');
const { generateBlueprint } = require('../ai/startup');
const { generateMonthPlan, narrateMonth, writePostMortem } = require('../ai/simulation');
const { ratePitch, investorReply, investorChat, personaChat } = require('../ai/people');

const MAX_STARTUPS_PER_USER = 25;
const EVENT_PROBABILITY = 0.4;

const snapshot = (state) => ({ ...metrics(state), lifetimeSpend: Math.round(state.lifetimeSpend), lifetimeRevenue: Math.round(state.lifetimeRevenue) });
/** How many moves a team can execute in a month: bigger teams can do more. */
const capacityFor = (teamSize) => 2 + (teamSize >= 5 ? 1 : 0) + (teamSize >= 10 ? 1 : 0);
const fmt = (v) => Number(v || 0).toLocaleString('en-IN');

/* ----------------------------- serializers ----------------------------- */

function publicInvestor(inv) {
  const { criteria, ...rest } = inv; // what an investor needs to see stays hidden from the player
  return rest;
}

function publicStartup(startup) {
  const { ownerId, ...rest } = startup;
  return { ...rest, investors: startup.investors.map(publicInvestor) };
}

function publicSimulation(sim) {
  return {
    id: sim.id,
    status: sim.status,
    horizon: sim.horizon,
    month: sim.state.month,
    metrics: sim.metrics,
    history: sim.history,
    capacity: capacityFor(sim.state.teamSize),
    score: sim.score,
    turn: sim.turn,
  };
}

/* ------------------------------- loading -------------------------------- */

async function loadOwned(userId, startupId) {
  if (!isUuid(startupId)) throw notFound('Startup not found');
  const startup = await repo.startups.owned(userId, startupId);
  if (!startup) throw notFound('Startup not found');
  const sim = await repo.simulations.byStartup(startup.id);
  if (!sim) throw notFound('Simulation not found');
  return { startup, sim };
}

/* ------------------------------- creation ------------------------------- */

async function createStartup(user, input) {
  if ((await repo.startups.count(user.id)) >= MAX_STARTUPS_PER_USER) {
    throw badRequest(`You can keep up to ${MAX_STARTUPS_PER_USER} startups. Delete one to create another.`);
  }

  // The AI call happens before anything is written, and the writes are one
  // transaction, so a failure never leaves a half-created startup behind.
  const blueprint = await generateBlueprint(input);
  const state = initialState(blueprint.economics, input.fundingPreset);

  return getDb().tx(async (q) => {
    const startup = await repo.startups.create(
      {
        ownerId: user.id,
        name: input.name,
        description: input.description,
        industry: input.industry,
        targetAudience: input.targetAudience,
        market: input.market,
        fundingPreset: input.fundingPreset,
        marketAnalysis: blueprint.marketAnalysis,
        economics: {
          businessModel: blueprint.economics.businessModel,
          rationale: blueprint.economics.rationale,
          price: state.price,
          grossMargin: state.grossMargin,
          baseCAC: state.baseCAC,
          paidConversion: state.paidConversion,
          baseChurn: state.baseChurn,
          startingCash: state.cash,
        },
        personas: blueprint.personas,
        investors: blueprint.investors.map((inv, i) => sanitizeInvestor(inv, i, { price: state.price })),
      },
      q
    );
    const sim = await repo.simulations.create({ startupId: startup.id, ownerId: user.id, seed: newSeed(), horizon: input.horizon, state, metrics: snapshot(state) }, q);
    return { startup, sim };
  });
}

async function listStartups(user) {
  const rows = await repo.startups.list(user.id);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    industry: r.industry,
    market: r.market,
    createdAt: r.created_at,
    status: r.status,
    month: r.month,
    horizon: r.horizon,
    score: r.score,
    metrics: r.metrics ? { MRR: r.metrics.MRR, users: r.metrics.users, cash: r.metrics.cash, runwayMonths: r.metrics.runwayMonths, defaultAlive: r.metrics.defaultAlive } : null,
  }));
}

async function deleteStartup(user, startupId) {
  if (!isUuid(startupId) || !(await repo.startups.remove(user.id, startupId))) throw notFound('Startup not found');
}

/* ------------------------------ month plan ------------------------------ */

async function getPlan(startup, sim) {
  if (sim.status !== 'active') throw badRequest('This simulation has ended');
  const month = sim.state.month;
  if (sim.pendingPlan && sim.pendingPlan.month === month) return sim.pendingPlan;

  // Whether something unexpected happens is the engine's call (seeded); what it is, is the AI's.
  const includeEvent = month > 1 && createRng(sim.seed, 'event', month).chance(EVENT_PROBABILITY);
  const raw = await generateMonthPlan({ startup, metrics: sim.metrics, history: sim.history, includeEvent });
  const plan = {
    month,
    briefing: raw.briefing,
    actions: sanitizeActions(raw.actions, sim.state),
    event: includeEvent ? sanitizeEvent(raw.event, sim.state) : null,
    capacity: capacityFor(sim.state.teamSize),
  };

  // Two tabs asking at once must end up with the same plan.
  const stored = await repo.simulations.storePlan(sim.id, sim.turn, plan);
  if (stored) return stored;
  const current = await repo.simulations.byStartup(startup.id);
  if (current?.pendingPlan?.month === current?.state.month) return current.pendingPlan;
  throw new HttpError(409, 'The simulation changed in another tab. Please refresh.');
}

/* ------------------------------- advancing ------------------------------- */

function plainNarrative(report) {
  const a = report.after;
  return `Users went from ${fmt(report.before.users)} to ${fmt(a.users)} and MRR from ₹${fmt(report.before.MRR)} to ₹${fmt(a.MRR)}. Cash is now ₹${fmt(a.cash)}${a.defaultAlive ? ' and the company is profitable.' : `, about ${a.runwayMonths} months of runway.`}`;
}

async function advance(startup, sim, { actionIds, eventOptionId }) {
  if (sim.status !== 'active') throw badRequest('This simulation has ended');
  const plan = sim.pendingPlan;
  if (!plan || plan.month !== sim.state.month) throw badRequest("Load this month's options first");

  const ids = [...new Set(actionIds)];
  if (ids.length > plan.capacity) throw badRequest(`Your team can execute at most ${plan.capacity} moves this month`);
  const actions = ids.map((id) => {
    const action = plan.actions.find((a) => a.id === id);
    if (!action) throw badRequest('One of the chosen moves is not on the table this month');
    return action;
  });

  let eventOption = null;
  if (plan.event) {
    eventOption = plan.event.options.find((o) => o.id === eventOptionId);
    if (!eventOption) throw badRequest("Choose how to respond to this month's event");
  }

  const { state: nextState, report } = advanceMonth(sim.state, actions, eventOption, sim.seed);
  const eventRecord = plan.event ? { title: plan.event.title, description: plan.event.description, severity: plan.event.severity, chosen: eventOption.label } : null;

  let story;
  try {
    story = await narrateMonth({ startup, report, event: eventRecord });
  } catch (err) {
    // The month's numbers are already decided; narration is a nicety.
    console.error('[narrate] falling back to plain summary:', err.message);
    story = { narrative: plainNarrative(report), lesson: '' };
  }

  const entry = {
    month: report.month,
    actions: report.outcomes.filter((o) => o.kind === 'action').map((o) => ({ ...o, category: actions.find((a) => a.id === o.id)?.category })),
    event: eventRecord ? { ...eventRecord, outcome: report.outcomes.find((o) => o.kind === 'event') } : null,
    metrics: snapshot(nextState),
    breakdown: report.breakdown,
    narrative: story.narrative,
    lesson: story.lesson,
  };

  let status = 'active';
  if (report.bankrupt) status = 'failed';
  else if (nextState.month > sim.horizon) status = 'completed';

  const events = { negativeEvents: 0, recoveredAfterNegative: 0, ...(sim.events || {}) };
  if (eventRecord?.severity === 'negative') {
    events.negativeEvents += 1;
    if (report.after.users >= report.before.users && !report.bankrupt) events.recoveredAfterNegative += 1;
  }

  const update = { state: nextState, metrics: snapshot(nextState), status, events };
  if (status !== 'active') {
    const scorecard = founderScorecard({ history: [...sim.history, entry].map((h) => h.metrics), horizon: sim.horizon, status, pitchScores: sim.pitches.map((p) => p.score), events });
    update.score = scorecard.overall;
    update.postMortem = { scorecard, text: null };
  }

  // One transaction: the month is recorded, the state moves on and stale offers
  // lapse together, and only if no other tab played this month first.
  const saved = await getDb().tx(async (q) => {
    const row = await repo.simulations.applyMonth(sim.id, sim.turn, update, entry, q);
    if (!row) return null;
    await repo.startups.lapseOffers(startup.id, nextState.month, q);
    await repo.startups.touch(startup.id, q);
    return row;
  });
  if (!saved) throw new HttpError(409, 'This month was already played in another tab. Please refresh.');

  return { report, entry, sim: { ...saved, history: [...sim.history, entry], pitches: sim.pitches } };
}

/* -------------------------------- investors ------------------------------ */

function findInvestor(startup, investorId) {
  const investor = startup.investors.find((i) => i.id === investorId);
  if (!investor) throw notFound('Investor not found');
  return investor;
}

async function pitch(startup, sim, investorId, pitchText) {
  if (sim.status !== 'active') throw badRequest('This simulation has ended');
  const investor = findInvestor(startup, investorId);
  if (investor.status === 'invested') throw badRequest(`${investor.name} has already invested`);
  if (investor.offer) throw badRequest(`Respond to ${investor.name}'s offer first`);
  if (investor.lastPitchMonth === sim.state.month) throw badRequest(`You already pitched ${investor.name} this month. Make progress, then come back.`);

  const rating = await ratePitch({ investor, startup, metrics: sim.metrics, pitch: pitchText });
  const evaluation = evaluatePitch(investor, sim.state, sim.history.map((h) => h.metrics), rating, sim.seed, investor.pitchCount);

  let reply;
  try {
    reply = await investorReply({ investor, startup, evaluation, rating });
  } catch (err) {
    console.error('[investorReply] falling back:', err.message);
    reply = evaluation.offer
      ? `I'm in for ₹${fmt(evaluation.offer.amount)} for ${evaluation.offer.equity}% at a ₹${fmt(evaluation.offer.preMoney)} pre-money valuation.`
      : `It's a pass for now.${evaluation.failedCriteria.length ? ` I need to see ${evaluation.failedCriteria.join(', ')}.` : ''}`;
  }

  const feedback = { strongestPoint: rating.strongestPoint, weakestPoint: rating.weakestPoint, missing: evaluation.failedCriteria, score: evaluation.score };
  const offer = evaluation.offer ? { ...evaluation.offer, month: sim.state.month } : null;

  const updated = await getDb().tx(async (q) => {
    const inv = await repo.startups.updateInvestor(investor.id, { status: evaluation.decision, pitchCount: investor.pitchCount + 1, lastPitchMonth: sim.state.month, lastResponse: reply, lastFeedback: feedback, offer }, q);
    await repo.simulations.addPitch(sim.id, { investorId: investor.id, month: sim.state.month, score: evaluation.score, decision: evaluation.decision }, q);
    // The formal pitch and its answer are part of the conversation with this investor.
    await repo.chats.add(startup.id, 'investor', investor.id, [{ role: 'user', content: `[Formal pitch] ${pitchText}` }, { role: 'assistant', content: reply }], q);
    return inv;
  });

  return { investor: publicInvestor(updated), decision: evaluation.decision, reply, offer, feedback };
}

async function respondToOffer(startup, sim, investorId, accept) {
  if (sim.status !== 'active') throw badRequest('This simulation has ended');
  const investor = findInvestor(startup, investorId);
  if (!investor.offer) throw badRequest('There is no open offer from this investor');
  const offer = investor.offer;

  // Cash arriving and the cap table changing must happen together.
  return getDb().tx(async (q) => {
    let nextSim = sim;
    let fields;
    if (accept) {
      const nextState = acceptOffer(sim.state, offer);
      const row = await repo.simulations.setState(sim.id, sim.turn, nextState, snapshot(nextState), q);
      if (!row) throw new HttpError(409, 'The simulation changed in another tab. Please refresh.');
      nextSim = { ...row, history: sim.history, pitches: sim.pitches };
      fields = { status: 'invested', invested: { amount: offer.amount, equity: offer.equity, month: sim.state.month }, offer: null };
    } else {
      fields = { status: 'declined', offer: null };
    }
    const updated = await repo.startups.updateInvestor(investor.id, fields, q);
    return { investor: publicInvestor(updated), sim: nextSim };
  });
}

/* ---------------------------------- chat --------------------------------- */

/** kind: 'investor' | 'persona'. Returns the person, or 404s if they aren't part of this startup. */
function findPerson(startup, kind, targetId) {
  const list = kind === 'investor' ? startup.investors : startup.personas;
  const person = isUuid(targetId) ? list.find((p) => p.id === targetId) : null;
  if (!person) throw notFound(kind === 'investor' ? 'Investor not found' : 'Customer not found');
  return person;
}

async function chat(startup, sim, kind, targetId, message) {
  const person = findPerson(startup, kind, targetId);
  const previous = await repo.chats.messages(startup.id, kind, person.id);
  const history = [...previous.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content: message }];

  const reply =
    kind === 'investor'
      ? await investorChat({ investor: person, startup, metrics: sim.metrics, history, lastDecision: person.status === 'not_pitched' ? null : person.status.replace('_', ' ') })
      : await personaChat({ persona: person, startup, metrics: sim.metrics, history });

  await repo.chats.add(startup.id, kind, person.id, [{ role: 'user', content: message }, { role: 'assistant', content: reply }]);
  return { reply, messages: await repo.chats.messages(startup.id, kind, person.id) };
}

async function chatHistory(startup, kind, targetId) {
  const person = findPerson(startup, kind, targetId);
  return repo.chats.messages(startup.id, kind, person.id);
}

/* ------------------------------- post-mortem ----------------------------- */

async function postMortem(startup, sim) {
  if (sim.status === 'active') throw badRequest('The simulation is still running');
  if (sim.postMortem?.text) return sim.postMortem;
  const scorecard = sim.postMortem?.scorecard;

  let text = null;
  try {
    text = await writePostMortem({ startup, status: sim.status, scorecard, history: sim.history, finalMetrics: sim.metrics });
  } catch (err) {
    console.error('[postMortem] written verdict unavailable:', err.message);
  }
  const result = { scorecard, text };
  if (text) await repo.simulations.setPostMortem(sim.id, result);
  return result;
}

async function leaderboard(limit = 20) {
  const rows = await repo.simulations.leaderboard(limit);
  return rows.map((r, i) => ({ rank: i + 1, founder: r.founder, startup: r.startup, industry: r.industry, score: r.score, status: r.status, MRR: r.mrr, months: r.months }));
}

module.exports = {
  FUNDING_PRESETS,
  loadOwned,
  createStartup,
  listStartups,
  deleteStartup,
  getPlan,
  advance,
  pitch,
  respondToOffer,
  chat,
  chatHistory,
  postMortem,
  leaderboard,
  publicStartup,
  publicSimulation,
  publicInvestor,
  capacityFor,
};
