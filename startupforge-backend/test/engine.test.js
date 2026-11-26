'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { initialState, metrics } = require('../src/engine/economics');
const { advanceMonth } = require('../src/engine/month');
const { sanitizeActions, sanitizeEvent, sanitizeInvestor } = require('../src/engine/guardrails');
const { evaluatePitch, acceptOffer } = require('../src/engine/investors');
const { founderScorecard } = require('../src/engine/scoring');

const ECON = { price: 499, grossMargin: 0.75, baseCAC: 350, paidConversion: 0.1, baseChurn: 0.07, salaryPerHead: 60000, fixedCosts: 30000, teamSize: 2 };

const rawActions = [
  { id: 'ads', title: 'Instagram ads', category: 'marketing', cost: 80000, successProbability: 0.6, effects: { newUsers: { min: 150, max: 450 }, brandDelta: 3 } },
  { id: 'feature', title: 'Ship onboarding revamp', category: 'product', cost: 40000, successProbability: 0.75, effects: { churnDelta: -0.015, qualityDelta: 6 } },
  { id: 'hire', title: 'Hire an engineer', category: 'team', cost: 20000, monthlyCostDelta: 0, successProbability: 0.9, effects: { teamDelta: 1, qualityDelta: 2 } },
  { id: 'bad', title: 'Absurd AI claim', category: 'marketing', cost: 999999999, successProbability: 5, effects: { newUsers: { min: 1e9, max: 1e10 }, churnDelta: -9 } },
];

function play(seed, pick) {
  let state = initialState(ECON, 'pre_seed');
  const history = [{ ...metrics(state), lifetimeSpend: 0 }];
  for (let m = 1; m <= 12; m++) {
    const actions = sanitizeActions(rawActions, state).filter((a) => pick.includes(a.id));
    const { state: next, report } = advanceMonth(state, actions, null, seed);
    state = next;
    history.push({ ...report.after, lifetimeSpend: state.lifetimeSpend });
    if (report.bankrupt) break;
  }
  return { state, history };
}

test('guardrails clamp absurd AI numbers', () => {
  const state = initialState(ECON, 'bootstrapped');
  const [, , , bad] = sanitizeActions(rawActions, state);
  assert.ok(bad.cost <= Math.max(50000, state.cash * 0.6));
  assert.ok(bad.successProbability <= 0.95);
  assert.ok(bad.effects.newUsers.max <= 400);
  assert.ok(bad.effects.churnDelta >= -0.05);
  assert.equal(typeof bad.risk, 'string');
});

test('derived metrics never contradict each other', () => {
  const { history } = play('s1', ['ads', 'feature']);
  for (const h of history) {
    assert.equal(h.ARR, h.MRR * 12);
    assert.equal(h.MRR, h.customers * h.price);
    if (!h.defaultAlive && h.netBurn > 0) assert.ok(Math.abs(h.runwayMonths - h.cash / h.netBurn) < 0.1);
  }
});

test('same seed + same choices = same outcome; different seed differs', () => {
  const a = play('fixed-seed', ['ads', 'feature']);
  const b = play('fixed-seed', ['ads', 'feature']);
  const c = play('other-seed', ['ads', 'feature']);
  assert.deepEqual(a.history, b.history);
  assert.notDeepEqual(a.history, c.history);
});

test('a balanced strategy beats doing nothing over 12 months (most seeds)', () => {
  let wins = 0;
  for (let i = 0; i < 20; i++) {
    const smart = play(`seed${i}`, ['ads', 'feature']);
    const idle = play(`seed${i}`, []);
    if (smart.history.at(-1).users > idle.history.at(-1).users) wins++;
  }
  assert.ok(wins >= 16, `smart won only ${wins}/20`);
});

test('unaffordable moves are skipped, cash can go bankrupt', () => {
  let state = { ...initialState(ECON, 'bootstrapped'), salaryPerHead: 400000, teamSize: 10 }; // forced past the opening guardrail
  let bankrupt = false;
  for (let m = 0; m < 6 && !bankrupt; m++) {
    const r = advanceMonth(state, [], null, 'b');
    state = r.state;
    bankrupt = r.report.bankrupt;
  }
  assert.equal(bankrupt, true);
});

test('event options are sanitized and applied', () => {
  const state = initialState(ECON, 'pre_seed');
  const ev = sanitizeEvent({ title: 'Competitor price war', options: [{ label: 'Match price', priceChangePct: 0, cost: 0, successProbability: 0.8, effects: { priceChangePct: -30, churnDelta: -0.01 } }, { label: 'Hold' }] }, state);
  assert.equal(ev.options.length, 2);
  const { state: next, report } = advanceMonth(state, [], ev.options[0], 'ev');
  assert.ok(next.price < state.price);
  assert.equal(report.outcomes[0].kind, 'event');
});

test('investor decisions follow the numbers', () => {
  const inv = sanitizeInvestor({ name: 'A', type: 'angel', criteria: { minMRR: 20000, minMonthlyGrowth: 0.1, maxChurn: 0.12, weightTraction: 0.6, weightTeam: 0.2, weightMission: 0.2 } }, 0);
  const good = play('inv', ['ads', 'feature', 'hire']);
  const idle = play('inv', []);
  const rating = { clarity: 8, traction: 8, team: 7, mission: 7 };
  const g = evaluatePitch(inv, good.state, good.history, rating, 'inv');
  const i = evaluatePitch(inv, idle.state, idle.history, rating, 'inv');
  assert.ok(g.score > i.score, `good ${g.score} vs idle ${i.score}`);
  if (g.offer) {
    assert.ok(g.offer.equity > 0 && g.offer.equity <= 35);
    const after = acceptOffer(good.state, g.offer);
    assert.equal(after.cash, good.state.cash + g.offer.amount);
    assert.ok(after.founderEquity < 100);
  }
});

test('scorecard is computed and bounded', () => {
  const { history } = play('score', ['ads', 'feature']);
  const sc = founderScorecard({ history: history.slice(1), horizon: 12, status: 'completed', pitchScores: [0.7] });
  for (const v of Object.values(sc.founderScore)) assert.ok(v === null || (v >= 1 && v <= 10));
  assert.ok(sc.overall >= 0 && sc.overall <= 1000);
  assert.ok(sc.realWorldProbability >= 0 && sc.realWorldProbability <= 100);
});

test('opening position is always playable: at least ~10 months of runway', () => {
  const heavy = { ...ECON, teamSize: 3, salaryPerHead: 90000, fixedCosts: 80000 }; // about ₹3.5L a month
  for (const preset of ['bootstrapped', 'friends_family', 'pre_seed']) {
    const m = metrics(initialState(heavy, preset));
    assert.ok(m.defaultAlive || m.runwayMonths >= 9.9, `${preset}: runway ${m.runwayMonths}`);
    assert.ok(m.teamSize >= 1);
  }
  // a sensible plan is left untouched
  const fine = initialState(ECON, 'pre_seed');
  assert.equal(fine.teamSize, ECON.teamSize);
  assert.equal(fine.salaryPerHead, ECON.salaryPerHead);
});

test('investor bars are capped to what a startup can reach', () => {
  const harsh = { type: 'angel', checkMin: 2000000, checkMax: 5000000, criteria: { minMRR: 500000, minMonthlyGrowth: 0.9, maxChurn: 0.001, minRunwayMonths: 12, weightTraction: 1, weightTeam: 0, weightMission: 0 } };
  const inv = sanitizeInvestor(harsh, 0);
  assert.ok(inv.criteria.minMRR <= 50000);
  assert.ok(inv.criteria.minRunwayMonths <= 4);
  assert.ok(inv.criteria.minMonthlyGrowth <= 0.3);
  assert.ok(inv.criteria.maxChurn >= 0.05);
});

test('acquisition cost per user cannot dwarf what a user is worth', () => {
  // the AI's per-CUSTOMER figure used as per-USER: ₹2,500 against a ₹150/month product
  const s = initialState({ ...ECON, price: 150, grossMargin: 0.75, baseChurn: 0.08, paidConversion: 0.05, baseCAC: 2500 }, 'friends_family');
  const ltvPerUser = (150 * 0.75 / 0.08) * 0.05;
  assert.ok(s.baseCAC <= Math.round(ltvPerUser * 1.5) + 1, `CAC ${s.baseCAC}`);
  // a believable CAC is left alone
  assert.equal(initialState(ECON, 'pre_seed').baseCAC, ECON.baseCAC);
});

test('investor traction bars scale with the startup price', () => {
  const raw = { type: 'angel', checkMin: 2000000, checkMax: 5000000, criteria: { minMRR: 50000, maxChurn: 0.1 } };
  assert.equal(sanitizeInvestor(raw, 0, { price: 150 }).criteria.minMRR, 150 * 25);
  assert.equal(sanitizeInvestor(raw, 0, { price: 4000 }).criteria.minMRR, 50000); // type cap still applies
  assert.equal(sanitizeInvestor(raw, 0).criteria.minMRR, 50000); // no price known: type cap only
});
