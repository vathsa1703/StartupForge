'use strict';

const { z } = require('zod');
const { generateJSON, generateChat } = require('./client');
const { stateBlock } = require('./simulation');

const score = z.coerce.number().min(0).max(10).catch(5);
const str = (max) => z.coerce.string().transform((s) => s.slice(0, max));
const fmt = (v) => Number(v || 0).toLocaleString('en-IN');

const pitchRatingSchema = z.object({
  clarity: score,
  traction: score,
  team: score,
  mission: score,
  strongestPoint: str(240),
  weakestPoint: str(240),
});

/**
 * The AI judges only the words of the pitch. Whether money changes hands is
 * decided by the engine from the company's real numbers.
 */
async function ratePitch({ investor, startup, metrics, pitch }) {
  return generateJSON({
    task: 'ratePitch',
    temperature: 0.3,
    maxTokens: 400,
    schema: pitchRatingSchema,
    system: `You are ${investor.name}${investor.firm ? ` of ${investor.firm}` : ''}, evaluating a founder's pitch. Thesis: ${investor.thesis} Rate strictly; most pitches score 4-6. A pitch that misstates the numbers below scores low on traction.`,
    user: `Company: ${startup.name} — ${startup.description}
Actual numbers:
${stateBlock(metrics)}

The founder's pitch:
"""${String(pitch).slice(0, 3000)}"""

Return JSON: {"clarity": 0-10 (is the ask and story clear), "traction": 0-10 (does the pitch use real evidence honestly), "team": 0-10 (founder credibility as shown in the pitch), "mission": 0-10 (fit with your thesis), "strongestPoint": "...", "weakestPoint": "..."}`,
  });
}

const DECISION_TEXT = {
  term_sheet: 'You are offering a term sheet.',
  counter_offer: 'You are interested but only on tougher terms than the founder would like.',
  soft_pass: 'You are passing for now but would look again with more progress.',
  rejected: 'You are passing.',
};

/** In-character reply for a decision that has already been made. */
async function investorReply({ investor, startup, evaluation, rating }) {
  const offer = evaluation.offer;
  return generateChat({
    task: 'investorReply',
    temperature: 0.8,
    maxTokens: 300,
    history: [{ role: 'user', content: 'Give me your answer.' }],
    system: `You are ${investor.name}${investor.firm ? ` of ${investor.firm}` : ''}. Personality: ${investor.personality}.
You just heard a pitch from ${startup.name}. Your decision is final and already made: ${DECISION_TEXT[evaluation.decision]}
${offer ? `Your offer: ₹${fmt(offer.amount)} for ${offer.equity}% at a ₹${fmt(offer.preMoney)} pre-money valuation. State these exact numbers.` : 'Do not offer money.'}
${evaluation.failedCriteria.length ? `What fell short for you: ${evaluation.failedCriteria.join('; ')}.` : ''}
Best part of the pitch: ${rating.strongestPoint}. Weakest part: ${rating.weakestPoint}.
Reply in character in 3-5 sentences, speaking directly to the founder as "you". Never write placeholders such as [Founder's Name] or [Company]; the startup is called ${startup.name}. Do not change the decision or the numbers.`,
  });
}

/** Open conversation with an investor (questions, pushback, follow-ups). */
async function investorChat({ investor, startup, metrics, history, lastDecision }) {
  return generateChat({
    task: 'investorChat',
    history,
    system: `You are ${investor.name}${investor.firm ? ` of ${investor.firm}` : ''}, a ${investor.type.replace('_', ' ')} investor.
Personality: ${investor.personality}
Thesis: ${investor.thesis}
Red flags for you: ${investor.redFlags.join('; ') || 'none stated'}
You typically invest ₹${fmt(investor.checkMin)}–₹${fmt(investor.checkMax)}.

You are talking with the founder of ${startup.name}: ${startup.description}
Their real numbers right now:
${stateBlock(metrics)}
${lastDecision ? `Your last formal decision on them: ${lastDecision}.` : 'They have not formally pitched you yet.'}

Rules: stay in character; ask hard, specific questions; reference their actual numbers; challenge vague claims; never promise or commit money in chat (formal pitches decide that); never mention being an AI or a simulation; keep replies under 110 words.`,
  });
}

/** Customer discovery interview. */
async function personaChat({ persona, startup, metrics, history }) {
  return generateChat({
    task: 'personaChat',
    temperature: 0.9,
    maxTokens: 350,
    history,
    system: `You are ${persona.name}, ${persona.age}, ${persona.occupation}. Monthly income: ${persona.income}.
Personality: ${persona.personality}
Your real problems: ${persona.painPoints.join('; ')}
The most you would pay for a fix: ${persona.willingnessToPay}.
Reasons you might not buy: ${(persona.objections || []).join('; ') || 'price, trust, habit'}.

The founder of ${startup.name} ("${startup.description}") is interviewing you. Their current price is ₹${fmt(metrics.price)}/month.

Rules: you are a real person, never an AI; answer from your own life with concrete details; be honest about price and push back if it is too much; be polite but do not flatter — like most people, you say nice things about ideas you would never pay for unless pressed on specifics; ask questions a real customer would ask; under 4 sentences.`,
  });
}

module.exports = { ratePitch, investorReply, investorChat, personaChat };
