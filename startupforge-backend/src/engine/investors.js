'use strict';

const { createRng } = require('./rng');
const { clamp } = require('./guardrails');
const { metrics } = require('./economics');

/**
 * Investor decisions are computed, not improvised. The AI only rates the
 * founder's pitch text (clarity, traction story, team, mission); the decision,
 * cheque size, valuation and equity come from the company's actual numbers
 * measured against that investor's criteria.
 */

/** Average month-over-month growth of a metric over the last n months of history. */
function recentGrowth(history, key, n = 3) {
  const pts = history.slice(-(n + 1)).map((h) => h[key] || 0);
  if (pts.length < 2) return 0;
  const rates = [];
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    if (prev > 0) rates.push((pts[i] - prev) / prev);
    else if (pts[i] > 0) rates.push(1); // from zero to something: treat as strong
  }
  if (!rates.length) return 0;
  return rates.reduce((a, b) => a + b, 0) / rates.length;
}

/** Pre-money valuation in INR. Revenue companies: ARR multiple driven by growth. */
function preMoneyValuation(state, history) {
  const m = metrics(state);
  const growth = recentGrowth(history, 'MRR');
  const floor = 15000000 + state.quality * 250000 + state.brand * 150000 + state.teamSize * 500000; // ~₹1.5Cr+ pre-revenue
  if (m.ARR <= 0) return Math.round(floor);
  const multiple = clamp(4 + growth * 60, 3, 30);
  return Math.round(Math.max(floor, m.ARR * multiple));
}

/**
 * @param {object} investor sanitized investor (see guardrails.sanitizeInvestor)
 * @param {object} state current company state
 * @param {object[]} history monthly metrics snapshots
 * @param {{clarity:number,traction:number,team:number,mission:number}} pitchRating AI rating 0-10 each
 * @param {string} seed simulation seed
 * @param {number} attempt how many times this investor has been pitched before
 */
function evaluatePitch(investor, state, history, pitchRating, seed, attempt = 0) {
  const rng = createRng(seed, 'pitch', investor.id, state.month, attempt);
  const m = metrics(state);
  const c = investor.criteria;
  const growth = recentGrowth(history, 'users');

  // Hard requirements this investor checks first.
  const checks = [
    { key: 'minMRR', ok: m.MRR >= c.minMRR, label: `MRR at least ₹${c.minMRR.toLocaleString('en-IN')}` },
    { key: 'minMonthlyGrowth', ok: growth >= c.minMonthlyGrowth, label: `${Math.round(c.minMonthlyGrowth * 100)}%+ monthly user growth` },
    { key: 'maxChurn', ok: m.churn <= c.maxChurn, label: `churn under ${Math.round(c.maxChurn * 100)}%` },
    { key: 'minRunwayMonths', ok: m.defaultAlive || (m.runwayMonths ?? 0) >= c.minRunwayMonths, label: `${c.minRunwayMonths}+ months runway` },
  ];
  const failed = checks.filter((x) => !x.ok);

  const r = (k) => clamp(Number(pitchRating?.[k]) || 0, 0, 10) / 10;
  const tractionNumbers = clamp(
    0.35 * clamp(c.minMRR > 0 ? m.MRR / (c.minMRR * 2) : m.MRR > 0 ? 1 : 0.3, 0, 1) +
      0.35 * clamp(growth / Math.max(0.05, c.minMonthlyGrowth * 2), 0, 1) +
      0.3 * clamp(1 - m.churn / c.maxChurn, 0, 1),
    0,
    1
  );
  const traction = 0.7 * tractionNumbers + 0.3 * r('traction');
  const team = 0.5 * (state.quality / 100) + 0.2 * clamp(state.teamSize / 8, 0, 1) + 0.3 * r('team');
  const mission = 0.6 * r('mission') + 0.4 * r('clarity');

  const wSum = c.weightTraction + c.weightTeam + c.weightMission || 1;
  let score = (c.weightTraction * traction + c.weightTeam * team + c.weightMission * mission) / wSum;
  score -= failed.length * 0.12; // each missed requirement hurts
  score -= Math.min(0.15, attempt * 0.05); // re-pitching the same investor gets harder
  score = clamp(score + rng.normal(0, 0.05), 0, 1);

  let decision;
  if (score >= 0.7 && failed.length === 0) decision = 'term_sheet';
  else if (score >= 0.55 && failed.length <= 1) decision = 'counter_offer';
  else if (score >= 0.4) decision = 'soft_pass';
  else decision = 'rejected';

  let offer = null;
  if (decision === 'term_sheet' || decision === 'counter_offer') {
    let preMoney = preMoneyValuation(state, history);
    let amount = investor.checkMin + (investor.checkMax - investor.checkMin) * clamp((score - 0.55) / 0.45, 0, 1);
    if (decision === 'counter_offer') {
      amount *= 0.7;
      preMoney *= 0.8;
    }
    // No investor takes more than ~35% in one round.
    if (amount / (preMoney + amount) > 0.35) amount = (0.35 * preMoney) / 0.65;
    amount = Math.round(amount / 100000) * 100000; // round to ₹1L
    const equity = (amount / (preMoney + amount)) * 100;
    offer = { amount, preMoney: Math.round(preMoney), equity: Number(equity.toFixed(2)) };
  }

  return {
    decision,
    score: Number(score.toFixed(3)),
    failedCriteria: failed.map((f) => f.label),
    components: {
      traction: Number(traction.toFixed(3)),
      team: Number(team.toFixed(3)),
      mission: Number(mission.toFixed(3)),
    },
    offer,
  };
}

/** Apply an accepted offer to the company: cash in, founder diluted. */
function acceptOffer(state, offer) {
  const s = { ...state };
  s.cash += offer.amount;
  s.totalRaised += offer.amount;
  s.founderEquity = s.founderEquity * (1 - offer.equity / 100);
  return s;
}

module.exports = { evaluatePitch, preMoneyValuation, acceptOffer, recentGrowth };
