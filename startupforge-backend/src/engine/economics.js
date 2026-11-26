'use strict';

const { clamp, num } = require('./guardrails');

/**
 * Company state. Only "stocks" are stored (cash, users, price, team...);
 * everything a founder reads on the dashboard (MRR, ARR, burn, runway) is
 * derived from them, so the numbers can never contradict each other.
 */

const FUNDING_PRESETS = {
  bootstrapped: 500000, // ₹5L savings
  friends_family: 2500000, // ₹25L
  pre_seed: 7500000, // ₹75L
};

const MIN_START_RUNWAY_MONTHS = 10;

/**
 * The AI proposes a team size, salaries and fixed costs. If that burns the
 * starting cash in under ~10 months the game is lost before it starts, so the
 * team and costs are trimmed until the opening position is playable.
 */
function affordableStart({ teamSize, salaryPerHead, fixedCosts }, cash) {
  const maxBurn = cash / MIN_START_RUNWAY_MONTHS;
  let team = teamSize;
  let salary = salaryPerHead;
  let fixed = fixedCosts;
  while (team > 1 && team * salary + fixed > maxBurn) team -= 1;
  if (team * salary + fixed > maxBurn) fixed = Math.max(0, Math.floor(maxBurn - team * salary));
  if (team * salary + fixed > maxBurn) salary = Math.max(15000, Math.floor((maxBurn - fixed) / team));
  return { teamSize: team, salaryPerHead: salary, fixedCosts: fixed };
}

/**
 * Build the month-1 state from AI-proposed unit economics, clamped to sane bands.
 * @param {object} econ { price, grossMargin, baseCAC, paidConversion, baseChurn, salaryPerHead, fixedCosts, teamSize }
 * @param {string} fundingPreset key of FUNDING_PRESETS
 */
/**
 * Paid CAC is per user, not per paying customer. The AI sometimes gives the
 * per-customer figure (e.g. ₹2,500 to win a ₹150/month shop), which makes every
 * business in the game unwinnable. A user is worth LTV x conversion, so CAC is
 * capped at 1.5x that: still allows a bad business, but not an impossible one.
 */
function sanePaidCAC({ baseCAC, price, grossMargin, churn, paidConversion }) {
  const ltvPerUser = (price * grossMargin / churn) * paidConversion;
  return clamp(baseCAC, 20, Math.max(40, Math.round(ltvPerUser * 1.5)));
}

function initialState(econ = {}, fundingPreset = 'friends_family') {
  const cash = FUNDING_PRESETS[fundingPreset] ?? FUNDING_PRESETS.friends_family;
  const costs = affordableStart(
    {
      teamSize: clamp(Math.round(num(econ.teamSize, 2)), 1, 20),
      salaryPerHead: clamp(Math.round(num(econ.salaryPerHead, 60000)), 15000, 500000),
      fixedCosts: clamp(Math.round(num(econ.fixedCosts, 30000)), 0, 5000000),
    },
    cash
  );
  return {
    month: 1,
    cash,
    users: 0,
    price: clamp(Math.round(num(econ.price, 499)), 10, 500000), // monthly price per paying customer
    grossMargin: clamp(num(econ.grossMargin, 0.7), 0.1, 0.95),
    baseCAC: sanePaidCAC({
      baseCAC: clamp(Math.round(num(econ.baseCAC, 400)), 20, 2000000),
      price: clamp(Math.round(num(econ.price, 499)), 10, 500000),
      grossMargin: clamp(num(econ.grossMargin, 0.7), 0.1, 0.95),
      churn: clamp(num(econ.baseChurn, 0.08), 0.01, 0.5),
      paidConversion: clamp(num(econ.paidConversion, 0.08), 0.005, 1),
    }),
    paidConversion: clamp(num(econ.paidConversion, 0.08), 0.005, 1),
    churn: clamp(num(econ.baseChurn, 0.08), 0.01, 0.5), // monthly user churn
    baseChurn: clamp(num(econ.baseChurn, 0.08), 0.01, 0.5), // industry baseline; improvements are relative to this
    salaryPerHead: costs.salaryPerHead,
    fixedCosts: costs.fixedCosts, // rent, tools, infra
    teamSize: costs.teamSize,
    quality: 40, // product quality 0-100
    brand: 10, // awareness 0-100
    founderEquity: 100,
    totalRaised: 0,
    lifetimeRevenue: 0,
    lifetimeSpend: 0,
  };
}

function payingCustomers(state) {
  return Math.floor(state.users * state.paidConversion);
}

/** Dashboard metrics, always derived from state. */
function metrics(state) {
  const customers = payingCustomers(state);
  const MRR = customers * state.price;
  const payroll = state.teamSize * state.salaryPerHead;
  const opex = payroll + state.fixedCosts;
  const grossProfit = MRR * state.grossMargin;
  const netBurn = opex - grossProfit; // positive = losing money each month
  const runway = netBurn > 0 ? Math.max(0, state.cash / netBurn) : null; // null = default alive
  const ltv = state.churn > 0 ? (state.price * state.grossMargin) / state.churn : null;
  return {
    month: state.month,
    cash: Math.round(state.cash),
    users: Math.round(state.users),
    customers,
    MRR: Math.round(MRR),
    ARR: Math.round(MRR * 12),
    price: state.price,
    churn: Number(state.churn.toFixed(4)),
    burnRate: Math.round(opex),
    netBurn: Math.round(netBurn),
    runwayMonths: runway === null ? null : Number(runway.toFixed(1)),
    defaultAlive: runway === null,
    teamSize: state.teamSize,
    quality: Math.round(state.quality),
    brand: Math.round(state.brand),
    CAC: Math.round(effectiveCAC(state)),
    LTV: ltv === null ? null : Math.round(ltv),
    founderEquity: Number(state.founderEquity.toFixed(2)),
    totalRaised: Math.round(state.totalRaised),
  };
}

/** Paid acquisition gets cheaper with brand and pricier with a weak product. */
function effectiveCAC(state) {
  const brandFactor = 1 - state.brand / 250; // up to -40%
  const qualityFactor = 1 + (50 - state.quality) / 200; // weak product costs up to +25%
  return Math.max(10, state.baseCAC * brandFactor * qualityFactor);
}

module.exports = { FUNDING_PRESETS, initialState, metrics, payingCustomers, effectiveCAC };
