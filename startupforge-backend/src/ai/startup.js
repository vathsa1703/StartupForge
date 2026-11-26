'use strict';

const { z } = require('zod');
const { generateJSON } = require('./client');

const str = (max = 400) => z.coerce.string().max(max * 4).transform((s) => s.slice(0, max));
const n = z.coerce.number();

const blueprintSchema = z.object({
  marketAnalysis: z.object({
    TAM: str(200),
    SAM: str(200),
    SOM: str(200),
    summary: str(600),
    competitors: z.array(z.object({ name: str(80), strengths: z.array(str(160)).max(5), weaknesses: z.array(str(160)).max(5) })).min(1).max(5),
    risks: z.array(z.object({ title: str(100), description: str(400) })).min(1).max(6),
  }),
  personas: z
    .array(
      z.object({
        name: str(60),
        age: n,
        occupation: str(100),
        income: str(80),
        painPoints: z.array(str(200)).min(1).max(5),
        willingnessToPay: str(100),
        personality: str(400),
        objections: z.array(str(200)).max(4).default([]),
      })
    )
    .min(2)
    .max(5),
  economics: z.object({
    businessModel: str(120),
    price: n,
    grossMargin: n,
    baseCAC: n,
    paidConversion: n,
    baseChurn: n,
    salaryPerHead: n,
    fixedCosts: n,
    teamSize: n,
    rationale: str(500),
  }),
  investors: z
    .array(
      z.object({
        name: str(60),
        firm: str(80).default(''),
        type: z.enum(['angel', 'seed_vc', 'impact', 'strategic', 'growth']).catch('angel'),
        personality: str(200),
        thesis: str(300),
        redFlags: z.array(str(120)).max(5).default([]),
        checkMin: n,
        checkMax: n,
        criteria: z.object({ minMRR: n, minMonthlyGrowth: n, maxChurn: n, minRunwayMonths: n, weightTraction: n, weightTeam: n, weightMission: n }),
      })
    )
    .min(3)
    .max(6),
});

/**
 * One call builds everything specific to this startup: the market read, who
 * the customers are, how the business makes money, and which investors would
 * plausibly look at it. Numbers are proposals; the engine clamps them.
 */
async function generateBlueprint(startup) {
  return generateJSON({
    task: 'blueprint',
    temperature: 0.7,
    maxTokens: 4000,
    schema: blueprintSchema,
    system:
      'You are a veteran startup analyst and operator. You give brutally honest, specific, realistic assessments grounded in the stated market. Never flatter. All money is in Indian Rupees (INR) as plain numbers without symbols or commas.',
    user: `Analyse this startup and design its simulation.

Name: ${startup.name}
What it does: ${startup.description}
Industry: ${startup.industry}
Target customers: ${startup.targetAudience}
Market / geography: ${startup.market}

Return JSON with exactly these keys:
{
  "marketAnalysis": { "TAM": "size with a number and how you got it", "SAM": "...", "SOM": "...", "summary": "3-4 sentences, honest", "competitors": [3 real or realistic competitors: {"name","strengths":[..],"weaknesses":[..]}], "risks": [3-4: {"title","description"}] },
  "personas": [3 distinct target customers for THIS product: {"name" (realistic for the market), "age", "occupation", "income" (monthly, text), "painPoints":[3], "willingnessToPay" (text, per month), "personality" (2-3 sentences for roleplay), "objections":[2 reasons they might not buy]}],
  "economics": {
    "businessModel": "e.g. B2C subscription, B2B SaaS, marketplace take-rate",
    "price": monthly revenue per paying customer in INR,
    "grossMargin": 0-1,
    "baseCAC": cost in INR to acquire ONE new user (not paying customer) via paid channels,
    "paidConversion": 0-1 share of users who pay,
    "baseChurn": 0-1 typical MONTHLY churn for this kind of product,
    "salaryPerHead": average monthly salary in INR for an early team member in this market,
    "fixedCosts": monthly non-salary costs in INR (tools, infra, rent),
    "teamSize": founding team size 1-3 (the company starts with only a few lakh to a few tens of lakh rupees: size the team and salaries so the total monthly cost is well under a tenth of the starting cash),
    "rationale": "why these numbers, 2-3 sentences"
  },
  "investors": [5 fictional investors who would realistically see this deal, with different personalities and theses: {"name","firm","type": one of angel|seed_vc|impact|strategic|growth, "personality","thesis","redFlags":[2-3], "checkMin","checkMax" (INR), "criteria": {"minMRR" (INR), "minMonthlyGrowth" (0-1), "maxChurn" (0-1 monthly), "minRunwayMonths", "weightTraction","weightTeam","weightMission" (0-1, how much each matters to them)}}]
}
Use fictional investor names and firms. Be specific to this startup; do not give generic answers.`,
  });
}

module.exports = { generateBlueprint, blueprintSchema };
