'use strict';

const { createRng } = require('./rng');
const { clamp } = require('./guardrails');
const { metrics, effectiveCAC } = require('./economics');

/**
 * Advance the company by one month.
 *
 * Pure function: (state, chosen actions, chosen event option, seed) -> new state + report.
 * The AI never decides the outcome; it only proposed the moves (already clamped
 * by guardrails). Luck comes from a seeded RNG, so the same choices on the same
 * simulation always produce the same result.
 *
 * @param {object} state current state (see economics.initialState)
 * @param {object[]} actions sanitized actions the founder chose
 * @param {object|null} eventOption sanitized event option the founder chose
 * @param {string} seed simulation seed
 * @returns {{ state: object, report: object }}
 */
function advanceMonth(state, actions = [], eventOption = null, seed = 'seed') {
  const rng = createRng(seed, 'month', state.month);
  const s = { ...state };
  const before = metrics(state);

  const outcomes = [];
  let oneOffSpend = 0;
  let directUsers = 0;
  let churnAdj = 0;
  let priceChangePct = 0;

  const moves = [...actions.map((a) => ({ kind: 'action', ...a }))];
  if (eventOption) moves.push({ kind: 'event', title: eventOption.label, ...eventOption });

  for (const move of moves) {
    // Can't spend money you don't have: unaffordable moves simply don't happen.
    if (move.cost > s.cash - oneOffSpend) {
      outcomes.push({ id: move.id, title: move.title, kind: move.kind, success: false, skipped: true, reason: 'insufficient_cash', multiplier: 0 });
      continue;
    }
    const success = rng.chance(move.successProbability);
    // Success lands near plan; failure still yields a little (lessons, partial reach).
    const multiplier = success ? rng.range(0.8, 1.25) : rng.range(0, 0.3);
    const e = move.effects;

    oneOffSpend += move.cost;
    s.fixedCosts = Math.max(0, s.fixedCosts + move.monthlyCostDelta);

    // Users: the AI's estimate is blended with what the money can actually buy at
    // today's CAC, so paid reach is tied to unit economics (and brand lowers CAC).
    const aiEstimate = rng.range(e.newUsers.min, e.newUsers.max + 1);
    const paidReach = move.category === 'marketing' && move.cost > 0 ? move.cost / effectiveCAC(s) : null;
    const expected = paidReach === null ? aiEstimate : Math.min(e.newUsers.max || paidReach * 1.3, 0.5 * aiEstimate + 0.5 * paidReach);
    const gained = Math.round(expected * multiplier);
    directUsers += gained;
    churnAdj += e.churnDelta * (success ? 1 : 0.3);
    // Diminishing returns: the closer to perfect, the less each push adds.
    const qualityRoom = e.qualityDelta > 0 ? clamp((100 - s.quality) / 60, 0, 1) : 1;
    const brandRoom = e.brandDelta > 0 ? clamp((100 - s.brand) / 70, 0, 1) : 1;
    s.quality += e.qualityDelta * multiplier * qualityRoom;
    s.brand += e.brandDelta * multiplier * brandRoom;
    s.paidConversion += e.conversionDelta * multiplier;
    priceChangePct += e.priceChangePct; // pricing changes are a decision, not luck
    s.teamSize += e.teamDelta; // hires happen; their impact is through payroll/quality

    outcomes.push({ id: move.id, title: move.title, kind: move.kind, success, skipped: false, multiplier: Number(multiplier.toFixed(2)), usersGained: gained, cost: move.cost });
  }

  // --- pricing ---------------------------------------------------------------
  if (priceChangePct !== 0) {
    s.price = Math.max(10, Math.round(s.price * (1 + priceChangePct / 100)));
  }

  // --- natural drift ------------------------------------------------------------
  // Products rot without investment; a bigger team maintains quality.
  s.quality += -1.2 + Math.min(4, s.teamSize * 0.35);
  s.brand -= 0.8;
  s.teamSize = clamp(Math.round(s.teamSize), 1, 200);
  s.quality = clamp(s.quality, 0, 100);
  s.brand = clamp(s.brand, 0, 100);
  s.paidConversion = clamp(s.paidConversion, 0.005, 1);

  // --- users ------------------------------------------------------------------
  // Word of mouth scales with quality and awareness; early adopters trickle in.
  const organicRate = clamp(0.01 + (s.quality - 50) / 1500 + (s.brand - 30) / 2500, 0, 0.18);
  const earlyAdopters = s.users < 200 ? Math.round(rng.range(3, 12) + s.brand / 5) : 0;
  const organic = Math.round(s.users * organicRate * rng.range(0.7, 1.3)) + earlyAdopters;

  // Churn: base + decisions + product quality + price shock, with monthly noise.
  const qualityChurn = (55 - s.quality) / 1200;
  const priceShock = priceChangePct > 0 ? priceChangePct * 0.0015 : priceChangePct * 0.0005;
  // Persistent part of decisions. Churn can't be engineered below ~35% of the
  // industry baseline, and each improvement matters less as you approach it.
  const baseChurn = state.baseChurn ?? state.churn;
  const churnFloor = Math.max(0.008, baseChurn * 0.35);
  const room = churnAdj < 0 ? clamp((state.churn - churnFloor) / Math.max(0.001, baseChurn - churnFloor), 0, 1) : 1;
  s.churn = clamp(state.churn + churnAdj * 0.6 * room, churnFloor, 0.5);
  const effectiveChurn = clamp(s.churn + qualityChurn + priceShock + rng.normal(0, 0.004), 0.005, 0.7);
  const churned = Math.round(s.users * effectiveChurn);

  s.users = Math.max(0, Math.round(s.users + directUsers + organic - churned));

  // --- money -------------------------------------------------------------------
  const customers = Math.floor(s.users * s.paidConversion);
  const revenue = customers * s.price;
  const grossProfit = revenue * s.grossMargin;
  const payroll = s.teamSize * s.salaryPerHead;
  const opex = payroll + s.fixedCosts;
  s.cash = Math.round(s.cash + grossProfit - opex - oneOffSpend);
  s.lifetimeRevenue += revenue;
  s.lifetimeSpend += opex + oneOffSpend;
  s.month = state.month + 1;

  const after = metrics(s);
  const bankrupt = s.cash < 0;

  return {
    state: s,
    report: {
      month: state.month,
      outcomes,
      breakdown: {
        revenue: Math.round(revenue),
        grossProfit: Math.round(grossProfit),
        payroll: Math.round(payroll),
        fixedCosts: Math.round(s.fixedCosts),
        oneOffSpend: Math.round(oneOffSpend),
        usersFromMoves: directUsers,
        usersOrganic: organic,
        usersChurned: churned,
        effectiveChurn: Number(effectiveChurn.toFixed(4)),
        paidCACAtMonthEnd: Math.round(effectiveCAC(s)),
      },
      before,
      after,
      bankrupt,
    },
  };
}

module.exports = { advanceMonth };
