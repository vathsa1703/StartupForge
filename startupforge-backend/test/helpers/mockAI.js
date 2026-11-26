'use strict';

/**
 * Stand-in AI provider for tests only. Returns structurally valid responses
 * per task (including some deliberately absurd numbers, so guardrails are
 * exercised). The real product never uses this.
 */
function createMockAI() {
  const calls = [];
  let failNext = null;

  const effects = (o = {}) => ({ newUsers: { min: 0, max: 0 }, churnDelta: 0, qualityDelta: 0, brandDelta: 0, priceChangePct: 0, conversionDelta: 0, teamDelta: 0, ...o });

  const responders = {
    blueprint: () => ({
      marketAnalysis: {
        TAM: '₹12,000 crore', SAM: '₹1,800 crore', SOM: '₹40 crore', summary: 'Crowded but under-served.',
        competitors: [{ name: 'RivalOne', strengths: ['brand'], weaknesses: ['price'] }, { name: 'RivalTwo', strengths: ['reach'], weaknesses: ['ux'] }, { name: 'RivalThree', strengths: ['funding'], weaknesses: ['focus'] }],
        risks: [{ title: 'Low willingness to pay', description: 'Students are price sensitive.' }, { title: 'Churn', description: 'Seasonal usage.' }, { title: 'CAC', description: 'Paid channels are expensive.' }],
      },
      personas: [
        { name: 'Ananya Rao', age: 21, occupation: 'Student', income: '₹8,000', painPoints: ['no time', 'no plan', 'cost'], willingnessToPay: '₹199/month', personality: 'Curious, frugal.', objections: ['price'] },
        { name: 'Karthik N', age: 24, occupation: 'Analyst', income: '₹45,000', painPoints: ['long hours', 'stress', 'diet'], willingnessToPay: '₹499/month', personality: 'Busy, sceptical.', objections: ['trust'] },
        { name: 'Meera S', age: 29, occupation: 'Designer', income: '₹70,000', painPoints: ['consistency', 'boredom', 'injury'], willingnessToPay: '₹799/month', personality: 'Warm, demanding.', objections: ['habit'] },
      ],
      economics: { businessModel: 'B2C subscription', price: 399, grossMargin: 0.78, baseCAC: 280, paidConversion: 0.09, baseChurn: 0.08, salaryPerHead: 55000, fixedCosts: 25000, teamSize: 2, rationale: 'Typical for consumer apps.' },
      investors: ['angel', 'seed_vc', 'impact', 'strategic', 'growth'].map((type, i) => ({
        name: `Investor ${i + 1}`, firm: `Fund ${i + 1}`, type, personality: 'Direct.', thesis: 'Backs consumer subscriptions.', redFlags: ['high churn'],
        checkMin: 1, checkMax: 9e15, // absurd on purpose: must be clamped to the type's band
        criteria: { minMRR: i === 0 ? 0 : 50000 * i, minMonthlyGrowth: 0.05, maxChurn: 0.2, minRunwayMonths: 2, weightTraction: 0.5, weightTeam: 0.25, weightMission: 0.25 },
      })),
    }),
    monthPlan: (prompt) => ({
      briefing: 'Find a channel that works before the money runs out.',
      actions: [
        { title: 'Campus ambassador push', description: 'Recruit 20 ambassadors.', category: 'marketing', cost: 60000, successProbability: 0.65, effects: effects({ newUsers: { min: 150, max: 400 }, brandDelta: 3 }) },
        { title: 'Onboarding revamp', description: 'Fix the first-run flow.', category: 'product', cost: 30000, successProbability: 0.75, effects: effects({ churnDelta: -0.012, qualityDelta: 5 }) },
        { title: 'Hire a growth intern', description: 'One junior hire.', category: 'team', cost: 10000, successProbability: 0.85, effects: effects({ teamDelta: 1 }) },
        { title: 'Raise prices 10%', description: 'Test a higher price.', category: 'finance', cost: 0, successProbability: 0.9, effects: effects({ priceChangePct: 10 }) },
        { title: 'Referral rewards', description: 'Give a month free.', category: 'marketing', cost: 15000, successProbability: 0.6, effects: effects({ newUsers: { min: 40, max: 120 } }) },
        { title: 'Talk to 10 churned users', description: 'Free.', category: 'operations', cost: 0, successProbability: 0.9, effects: effects({ qualityDelta: 2 }) },
        { title: 'Absurd moonshot', description: 'Numbers the engine must clamp.', category: 'marketing', cost: 9e12, successProbability: 7, effects: effects({ newUsers: { min: 1e9, max: 1e12 }, churnDelta: -5 }) },
        { title: 'Cut tools spend', description: 'Cancel unused SaaS.', category: 'finance', cost: 0, monthlyCostDelta: -5000, successProbability: 0.95, effects: effects() },
      ],
      event: prompt.includes('an unexpected event')
        ? { title: 'Competitor slashes prices', description: 'RivalOne goes 50% off.', severity: 'negative', options: [
            { label: 'Match the discount', description: 'Protect share.', cost: 0, successProbability: 0.7, effects: effects({ priceChangePct: -20, churnDelta: -0.005 }) },
            { label: 'Hold and differentiate', description: 'Ship quality.', cost: 20000, successProbability: 0.6, effects: effects({ qualityDelta: 4, churnDelta: 0.008 }) },
          ] }
        : null,
    }),
    narrate: () => ({ narrative: 'The month went roughly as the numbers say.', lesson: 'Watch the runway.' }),
    postMortem: () => ({ verdict: 'Decent discipline, slow growth.', summary: 'It survived.', bestDecision: 'Onboarding.', worstDecision: 'Late marketing.', nextTime: ['Sell earlier'] }),
    ratePitch: () => ({ clarity: 8, traction: 7, team: 7, mission: 8, strongestPoint: 'Clear ask', weakestPoint: 'Thin moat' }),
    investorReply: () => 'Here is my answer, founder.',
    investorChat: () => 'What is your churn, exactly?',
    personaChat: () => 'Honestly, ₹399 feels like a lot for me.',
    'gym.unit_economics': () => ({ company: 'BrewBox', story: 'A coffee subscription spent on ads.', adSpend: 200000, newCustomers: 400, pricePerMonth: 500, grossMarginPct: 60, monthlyChurnPct: 5 }),
    'gym.red_flag': () => ({ title: 'Term sheet', context: 'Clause list…', prompt: 'Most serious problem?', options: ['2x participating preference', 'Board seat', 'ESOP pool', 'Info rights'], correctIndex: 0, explanation: 'Participating preference double-dips.' }),
    'gym.says_vs_means': () => ({ title: 'Nice idea', context: '"I would totally use this!"', prompt: 'What now?', options: ['Ask what they did last time', 'Build it', 'Raise money', 'Add features'], correctIndex: 0, explanation: 'Compliments are not commitment.' }),
    'gym.prioritize': () => ({ title: 'Six weeks of cash', context: 'Runway is 6 weeks.', items: [{ title: 'Close the pilot', detail: 'd' }, { title: 'Redesign logo', detail: 'd' }, { title: 'Fix payment bug', detail: 'd' }, { title: 'Write blog', detail: 'd' }], idealOrder: [2, 0, 3, 1], explanation: 'Cash first.' }),
    'gym.fermi': () => ({ title: 'Chai', question: 'Cups of chai sold daily in Bengaluru?', unit: 'cups per day', steps: ['13M people', '60% drink', '1.5 cups outside'], low: 5000000, high: 20000000, best: 11000000 }),
    'gym.pitch30': () => ({ title: 'FarmLink', company: 'Connects farmers to restaurants. 120 farms.', listener: 'An angel at a demo day.' }),
    'gym.pitch30.grade': () => ({ clarity: 8, specificity: 7, hook: 6, feedback: 'Clear, add a number.', rewrite: 'FarmLink gets restaurants fresher produce direct from 120 farms.' }),
  };

  async function complete({ messages, task, json }) {
    calls.push(task);
    if (failNext && failNext === task) {
      failNext = null;
      throw new Error('simulated provider outage');
    }
    const responder = responders[task];
    if (!responder) throw new Error(`mock AI has no responder for task "${task}"`);
    const out = responder(messages.map((m) => m.content).join('\n'));
    return json ? JSON.stringify(out) : String(out);
  }

  return { complete, calls, failOn: (task) => { failNext = task; }, count: (task) => calls.filter((c) => c === task).length };
}

module.exports = { createMockAI };
