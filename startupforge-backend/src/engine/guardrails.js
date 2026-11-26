'use strict';

/**
 * The AI proposes actions, events and investors with numeric parameters.
 * Nothing it says is trusted as-is: every number is clamped to a range that
 * makes sense for the startup's current state before the engine uses it.
 */

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

const CATEGORIES = ['marketing', 'product', 'team', 'finance', 'operations'];

/**
 * Clamp an effect block (shared by actions and event options).
 * @param {object} effects raw effects from the AI
 * @param {object} state current simulation state
 */
function sanitizeEffects(effects = {}, state) {
  const users = Math.max(0, num(state.users));
  // A single move can't plausibly add more than ~1.5x the current base, with a floor for day-one startups.
  const maxNewUsers = Math.max(400, Math.round(users * 1.5));
  let minU = clamp(Math.round(num(effects.newUsers?.min)), 0, maxNewUsers);
  let maxU = clamp(Math.round(num(effects.newUsers?.max)), 0, maxNewUsers);
  if (maxU < minU) [minU, maxU] = [maxU, minU];

  return {
    newUsers: { min: minU, max: maxU },
    churnDelta: clamp(num(effects.churnDelta), -0.05, 0.05),
    qualityDelta: clamp(num(effects.qualityDelta), -15, 15),
    brandDelta: clamp(num(effects.brandDelta), -15, 15),
    priceChangePct: clamp(num(effects.priceChangePct), -50, 100),
    conversionDelta: clamp(num(effects.conversionDelta), -0.05, 0.05),
    teamDelta: clamp(Math.round(num(effects.teamDelta)), -3, 5),
  };
}

function sanitizeCostFields(raw, state) {
  const cash = Math.max(0, num(state.cash));
  return {
    // One-off spend; can't exceed what a sane founder could commit in one month.
    cost: clamp(Math.round(num(raw.cost)), 0, Math.max(50000, Math.round(cash * 0.6))),
    // Recurring monthly change (hires, tools, rent).
    monthlyCostDelta: clamp(Math.round(num(raw.monthlyCostDelta)), -Math.round(state.fixedCosts + state.teamSize * state.salaryPerHead), 600000),
    successProbability: clamp(num(raw.successProbability, 0.6), 0.15, 0.95),
  };
}

/** Risk label is computed from the numbers, never taken from the AI. */
function riskLabel(successProbability, cost, cash) {
  const costShare = cash > 0 ? cost / cash : 1;
  const score = (1 - successProbability) + costShare * 0.8;
  if (score < 0.3) return 'Low';
  if (score < 0.55) return 'Medium';
  if (score < 0.8) return 'High';
  return 'Very High';
}

function sanitizeAction(raw, state, index) {
  const cost = sanitizeCostFields(raw, state);
  const action = {
    id: String(raw.id || `a${index + 1}`).replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || `a${index + 1}`,
    title: String(raw.title || 'Untitled move').slice(0, 80),
    description: String(raw.description || '').slice(0, 300),
    category: CATEGORIES.includes(raw.category) ? raw.category : 'operations',
    ...cost,
    effects: sanitizeEffects(raw.effects, state),
  };
  action.risk = riskLabel(action.successProbability, action.cost, state.cash);
  action.affordable = action.cost <= state.cash;
  return action;
}

function sanitizeActions(rawList, state) {
  const seen = new Set();
  return (Array.isArray(rawList) ? rawList : [])
    .slice(0, 10)
    .map((a, i) => sanitizeAction(a || {}, state, i))
    .map((a, i) => {
      // ids must be unique within the month
      let id = a.id;
      while (seen.has(id)) id = `${a.id}-${i}`;
      seen.add(id);
      return { ...a, id };
    });
}

function sanitizeEvent(raw, state) {
  if (!raw || !Array.isArray(raw.options) || raw.options.length === 0) return null;
  const options = raw.options.slice(0, 4).map((o, i) => {
    const cost = sanitizeCostFields(o || {}, state);
    const opt = {
      id: `o${i + 1}`,
      label: String(o?.label || `Option ${i + 1}`).slice(0, 80),
      description: String(o?.description || '').slice(0, 240),
      ...cost,
      effects: sanitizeEffects(o?.effects, state),
    };
    opt.risk = riskLabel(opt.successProbability, opt.cost, state.cash);
    return opt;
  });
  return {
    title: String(raw.title || 'Market event').slice(0, 100),
    description: String(raw.description || '').slice(0, 400),
    severity: ['positive', 'neutral', 'negative'].includes(raw.severity) ? raw.severity : 'neutral',
    options,
  };
}

/** Investor check sizes in INR by type, used to clamp AI-generated investors. */
const CHECK_BANDS = {
  angel: [500000, 7500000],
  seed_vc: [5000000, 50000000],
  impact: [2500000, 30000000],
  strategic: [5000000, 100000000],
  growth: [100000000, 1000000000],
};

/**
 * The AI writes each investor's bar. Left alone it often sets one no founder
 * could clear inside the simulation (e.g. an angel asking for ₹5L MRR), so the
 * bar is capped by investor type to what a good run can actually reach.
 */
const CRITERIA_CAPS = {
  angel: { minMRR: 50000, minRunwayMonths: 4 },
  impact: { minMRR: 150000, minRunwayMonths: 4 },
  seed_vc: { minMRR: 300000, minRunwayMonths: 6 },
  strategic: { minMRR: 300000, minRunwayMonths: 6 },
  growth: { minMRR: 5000000, minRunwayMonths: 9 },
};

/** How many paying customers each kind of investor wants to see, at most. */
const CUSTOMER_BARS = { angel: 25, impact: 50, seed_vc: 120, strategic: 120, growth: 1200 };

function sanitizeInvestor(raw, index, ctx = {}) {
  const type = Object.keys(CHECK_BANDS).includes(raw.type) ? raw.type : 'angel';
  const typeCap = CRITERIA_CAPS[type];
  // An MRR bar that only makes sense for a different price point is unreachable:
  // ₹50,000 MRR is 33 customers at ₹1,500 but 333 at ₹150.
  const cap = { ...typeCap, minMRR: ctx.price ? Math.min(typeCap.minMRR, Math.round(ctx.price * CUSTOMER_BARS[type])) : typeCap.minMRR };
  const [bandMin, bandMax] = CHECK_BANDS[type];
  let checkMin = clamp(Math.round(num(raw.checkMin, bandMin)), bandMin, bandMax);
  let checkMax = clamp(Math.round(num(raw.checkMax, bandMax)), bandMin, bandMax);
  if (checkMax < checkMin) [checkMin, checkMax] = [checkMax, checkMin];
  return {
    id: `inv${index + 1}`,
    name: String(raw.name || `Investor ${index + 1}`).slice(0, 60),
    firm: String(raw.firm || '').slice(0, 80),
    type,
    personality: String(raw.personality || '').slice(0, 200),
    thesis: String(raw.thesis || '').slice(0, 300),
    redFlags: (Array.isArray(raw.redFlags) ? raw.redFlags : []).slice(0, 5).map((s) => String(s).slice(0, 120)),
    checkMin,
    checkMax,
    // What this investor needs to see before writing a cheque.
    criteria: {
      minMRR: clamp(Math.round(num(raw.criteria?.minMRR)), 0, cap.minMRR),
      minMonthlyGrowth: clamp(num(raw.criteria?.minMonthlyGrowth), 0, 0.3),
      maxChurn: clamp(num(raw.criteria?.maxChurn, 0.15), 0.05, 0.6),
      minRunwayMonths: clamp(num(raw.criteria?.minRunwayMonths, 0), 0, cap.minRunwayMonths),
      weightTraction: clamp(num(raw.criteria?.weightTraction, 0.4), 0, 1),
      weightTeam: clamp(num(raw.criteria?.weightTeam, 0.3), 0, 1),
      weightMission: clamp(num(raw.criteria?.weightMission, 0.3), 0, 1),
    },
  };
}

module.exports = {
  clamp,
  num,
  CATEGORIES,
  CHECK_BANDS,
  sanitizeEffects,
  sanitizeAction,
  sanitizeActions,
  sanitizeEvent,
  sanitizeInvestor,
  riskLabel,
};
