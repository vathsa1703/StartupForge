'use strict';

const { clamp } = require('./guardrails');

/**
 * Founder scorecard, computed from what actually happened in the simulation.
 * The AI later writes the verdict in words, but it is handed these numbers and
 * does not invent the grades.
 *
 * @param {object} params
 * @param {object[]} params.history monthly metrics snapshots (month 1..n)
 * @param {number} params.horizon planned number of months
 * @param {string} params.status 'completed' | 'failed'
 * @param {number[]} params.pitchScores 0..1 pitch evaluation scores
 * @param {{negativeEvents:number, recoveredAfterNegative:number}} params.events
 */
function founderScorecard({ history, horizon, status, pitchScores = [], events = { negativeEvents: 0, recoveredAfterNegative: 0 } }) {
  const first = history[0] || {};
  const last = history[history.length - 1] || {};
  const months = history.length;
  const to10 = (x) => Math.round(clamp(x, 0, 1) * 9 + 1); // 1..10

  // Financial discipline: never got dangerously low on runway, and spent efficiently.
  const runways = history.map((h) => (h.defaultAlive ? 24 : h.runwayMonths ?? 0));
  const minRunway = runways.length ? Math.min(...runways) : 0;
  const totalSpend = Math.max(1, last.lifetimeSpend || 1);
  const efficiency = clamp((last.ARR || 0) / totalSpend, 0, 2) / 2;
  const financialDiscipline = to10(0.6 * clamp(minRunway / 6, 0, 1) + 0.4 * efficiency);

  // Product instinct: quality went up and churn went down.
  const qualityGain = clamp(((last.quality ?? 40) - (first.quality ?? 40)) / 40 + 0.5, 0, 1);
  const churnImprovement = clamp(((first.churn ?? 0.1) - (last.churn ?? 0.1)) / 0.1 + 0.5, 0, 1);
  const productInstinct = to10(0.5 * qualityGain + 0.5 * churnImprovement);

  // Market awareness: growth and healthy LTV/CAC.
  const growth = first.users > 0 ? Math.pow(Math.max(1, last.users) / first.users, 1 / Math.max(1, months - 1)) - 1 : (last.users || 0) > 0 ? 0.3 : 0;
  const ltvCac = last.LTV && last.CAC ? last.LTV / last.CAC : 0;
  const marketAwareness = to10(0.5 * clamp(growth / 0.25, 0, 1) + 0.5 * clamp(ltvCac / 3, 0, 1));

  // Resilience: how long you lasted and whether you bounced back from bad events.
  const survival = clamp(months / Math.max(1, horizon), 0, 1);
  const recovery = events.negativeEvents > 0 ? events.recoveredAfterNegative / events.negativeEvents : 0.6;
  const resilience = to10(0.7 * survival + 0.3 * recovery);

  const pitchQuality = pitchScores.length ? to10(pitchScores.reduce((a, b) => a + b, 0) / pitchScores.length) : null;

  const parts = [financialDiscipline, productInstinct, marketAwareness, resilience, pitchQuality ?? 5];
  const base = parts.reduce((a, b) => a + b, 0) / parts.length / 10; // 0.1..1
  const arrBonus = clamp(Math.log10(Math.max(1, last.ARR || 0)) / 8, 0, 1); // ₹10Cr ARR ~ full bonus
  const statusFactor = status === 'failed' ? 0.6 : 1;
  const overall = Math.round(clamp((0.75 * base + 0.25 * arrBonus) * statusFactor, 0, 1) * 1000);

  // Rough "would this survive in the real world" estimate from the same signals.
  const realWorldProbability = Math.round(100 / (1 + Math.exp(-(overall - 550) / 90)));

  return {
    founderScore: { productInstinct, financialDiscipline, marketAwareness, resilience, pitchQuality },
    overall,
    realWorldProbability,
    stats: { monthsSurvived: months, minRunwayMonths: Number(minRunway.toFixed(1)), monthlyUserGrowth: Number(growth.toFixed(3)), ltvToCac: Number(ltvCac.toFixed(2)) },
  };
}

module.exports = { founderScorecard };
