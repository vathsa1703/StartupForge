'use strict';

const { z } = require('zod');
const { generateJSON } = require('./client');

const str = (max = 400) => z.coerce.string().transform((s) => s.slice(0, max));
const n = z.coerce.number().catch(0);

const effectsSchema = z
  .object({
    newUsers: z.object({ min: n, max: n }).catch({ min: 0, max: 0 }),
    churnDelta: n,
    qualityDelta: n,
    brandDelta: n,
    priceChangePct: n,
    conversionDelta: n,
    teamDelta: n,
  })
  .partial()
  .catch({});

const actionSchema = z.object({
  id: str(40).optional(),
  title: str(80),
  description: str(300),
  category: z.enum(['marketing', 'product', 'team', 'finance', 'operations']).catch('operations'),
  cost: n,
  monthlyCostDelta: n.optional(),
  successProbability: z.coerce.number().catch(0.6),
  effects: effectsSchema,
});

const eventSchema = z
  .object({
    title: str(100),
    description: str(400),
    severity: z.enum(['positive', 'neutral', 'negative']).catch('neutral'),
    options: z
      .array(z.object({ label: str(80), description: str(240), cost: n, monthlyCostDelta: n.optional(), successProbability: z.coerce.number().catch(0.6), effects: effectsSchema }))
      .min(2)
      .max(4),
  })
  .nullable()
  .catch(null);

const monthPlanSchema = z.object({
  briefing: str(500),
  actions: z.array(actionSchema).min(4).max(10),
  event: eventSchema,
});

const fmt = (v) => Number(v || 0).toLocaleString('en-IN');

function stateBlock(m) {
  return `Month ${m.month}
Cash in bank: ₹${fmt(m.cash)}
Users: ${fmt(m.users)} (${fmt(m.customers)} paying at ₹${fmt(m.price)}/month)
MRR: ₹${fmt(m.MRR)} | Monthly costs: ₹${fmt(m.burnRate)} | Net burn: ₹${fmt(m.netBurn)}
Runway: ${m.defaultAlive ? 'profitable (default alive)' : `${m.runwayMonths} months`}
Monthly churn: ${(m.churn * 100).toFixed(1)}% | Team: ${m.teamSize} | Product quality: ${m.quality}/100 | Brand awareness: ${m.brand}/100
Paid CAC per user: ₹${fmt(m.CAC)}`;
}

function historyBlock(history) {
  if (!history.length) return 'None yet — this is the first month.';
  return history
    .slice(-4)
    .map((h) => `Month ${h.month}: did [${(h.actions || []).map((a) => `${a.title}${a.success ? '' : ' (underperformed)'}`).join('; ') || 'nothing'}]${h.event ? `; event "${h.event.title}" → chose "${h.event.chosen}"` : ''}. Users ${fmt(h.metrics.users)}, MRR ₹${fmt(h.metrics.MRR)}, cash ₹${fmt(h.metrics.cash)}.`)
    .join('\n');
}

/**
 * The moves on the table this month, written for THIS startup in ITS current
 * situation. The engine decides whether an event happens (includeEvent); the AI
 * decides what it is. Numbers are proposals that guardrails clamp.
 */
async function generateMonthPlan({ startup, metrics, history, includeEvent }) {
  return generateJSON({
    task: 'monthPlan',
    temperature: 0.85,
    maxTokens: 3500,
    schema: monthPlanSchema,
    system:
      'You are the game master of a realistic startup simulation. You propose concrete moves a founder could make this month, specific to their product, market and current numbers. No generic advice. All money in INR as plain numbers.',
    user: `Startup: ${startup.name} — ${startup.description}
Industry: ${startup.industry} | Customers: ${startup.targetAudience} | Market: ${startup.market}
Business model: ${startup.economics?.businessModel || 'n/a'}

Current state:
${stateBlock(metrics)}

Recent history:
${historyBlock(history)}

Return JSON:
{
  "briefing": "2-3 sentences: what matters most this month given the numbers above",
  "actions": [8 distinct moves, at least one each for marketing, product, team and finance, tailored to this startup right now. Do not repeat moves from last month verbatim. Each:
    {"title": "specific, e.g. names the channel/feature/hire", "description": "what exactly happens, 1-2 sentences", "category": "marketing|product|team|finance|operations",
     "cost": one-off INR this month (must be payable from the cash above; include at least two moves under ₹25000 and one free move),
     "monthlyCostDelta": change in recurring monthly costs in INR (0 if none; hires should NOT put salary here),
     "successProbability": 0.2-0.95, honest,
     "effects": {"newUsers": {"min","max"} expected new users if it works, "churnDelta": change in monthly churn as a fraction (e.g. -0.01), "qualityDelta": -15..15, "brandDelta": -15..15, "priceChangePct": percent price change or 0, "conversionDelta": change in paid conversion as a fraction, "teamDelta": headcount change}}
  ],
  "event": ${includeEvent
      ? `an unexpected event specific to this startup's market this month: {"title","description","severity": "positive|neutral|negative", "options": [2-3 genuinely different responses, each {"label","description","cost","monthlyCostDelta","successProbability","effects": {same shape as above}}]}. Every option must be a real trade-off; no obviously correct choice.`
      : 'null'}
}`,
  });
}

const narrationSchema = z.object({
  narrative: str(700),
  lesson: str(300),
});

/** Tell the story of a month whose numbers the engine has already decided. */
async function narrateMonth({ startup, report, event }) {
  const o = report.outcomes
    .map((x) => `- ${x.title}: ${x.skipped ? 'could not afford it' : x.success ? `worked (${x.usersGained >= 0 ? '+' : ''}${x.usersGained} users)` : 'underperformed'}`)
    .join('\n');
  return generateJSON({
    task: 'narrate',
    temperature: 0.8,
    maxTokens: 500,
    schema: narrationSchema,
    system: 'You narrate a startup simulation. You never invent or change numbers: you explain the given results in a grounded, specific, slightly wry voice.',
    user: `Startup: ${startup.name} — ${startup.description}
Month ${report.month} results (fixed, do not alter):
${o || '- The founder did nothing this month.'}
${event ? `Event: ${event.title} — founder chose "${event.chosen}".` : ''}
Users ${fmt(report.before.users)} → ${fmt(report.after.users)} (${fmt(report.breakdown.usersOrganic)} organic, ${fmt(report.breakdown.usersChurned)} churned)
MRR ₹${fmt(report.before.MRR)} → ₹${fmt(report.after.MRR)}
Cash ₹${fmt(report.before.cash)} → ₹${fmt(report.after.cash)} (change: ${report.after.cash - report.before.cash < 0 ? '-' : '+'}₹${fmt(Math.abs(report.after.cash - report.before.cash))})
Runway: ${report.after.defaultAlive ? 'profitable' : `${report.after.runwayMonths} months`}${report.bankrupt ? ' — THE COMPANY RAN OUT OF MONEY.' : ''}

Money rule: copy rupee amounts exactly as written above (for example ₹18,65,468). India counts in lakh and crore, so never convert to "million" or "billion", and never round an amount to a different unit.
Return JSON: {"narrative": "3-4 sentences telling what happened this month and why, consistent with the numbers", "lesson": "one sentence a mentor would say about this month's decisions"}`,
  });
}

const postMortemSchema = z.object({
  verdict: str(300),
  summary: str(900),
  bestDecision: str(300),
  worstDecision: str(300),
  nextTime: z.array(str(200)).min(1).max(4),
});

/** Written verdict. The grades are computed by the engine and passed in. */
async function writePostMortem({ startup, status, scorecard, history, finalMetrics }) {
  return generateJSON({
    task: 'postMortem',
    temperature: 0.6,
    maxTokens: 900,
    schema: postMortemSchema,
    // The words must agree with the computed scores: a run that scored well is not
    // described as a failure, and a run that scored badly is not praised.
    system: 'You are a direct, experienced startup mentor writing a post-mortem. Be specific and honest. The scores are already decided; explain them, do not re-grade. Your tone must agree with the scores: with an overall score of 700 or more the run went well, so say so and name the one thing that would have made it better; between 400 and 700 it was mixed; below 400 it went badly. Praise what scored 7 or higher and criticise only what scored 5 or lower.',
    user: `Startup: ${startup.name} — ${startup.description}
Outcome: ${status === 'failed' ? 'ran out of money' : 'survived the full simulation'} after ${scorecard.stats.monthsSurvived} months.
Final: users ${fmt(finalMetrics.users)}, MRR ₹${fmt(finalMetrics.MRR)}, cash ₹${fmt(finalMetrics.cash)}, churn ${(finalMetrics.churn * 100).toFixed(1)}%, founder equity ${finalMetrics.founderEquity}%, raised ₹${fmt(finalMetrics.totalRaised)}.
Scores (1-10): product instinct ${scorecard.founderScore.productInstinct}, financial discipline ${scorecard.founderScore.financialDiscipline}, market awareness ${scorecard.founderScore.marketAwareness}, resilience ${scorecard.founderScore.resilience}, pitch quality ${scorecard.founderScore.pitchQuality ?? 'never pitched'}. Overall ${scorecard.overall}/1000.

Month by month:
${historyBlock(history.slice(-12)) /* last 12 entries */}

Return JSON: {"verdict": "one honest sentence that matches the overall score", "summary": "4-5 sentences on what happened and why", "bestDecision": "the single best call and why", "worstDecision": "the single worst call and why", "nextTime": ["2-3 concrete things to do differently"]}`,
  });
}

module.exports = { generateMonthPlan, narrateMonth, writePostMortem, stateBlock, monthPlanSchema };
