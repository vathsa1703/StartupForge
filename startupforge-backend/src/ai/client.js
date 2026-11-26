'use strict';

/**
 * Thin AI client. Everything the product shows that is specific to a startup
 * (analysis, personas, investors, monthly moves, events, mini-games) comes
 * through here. Two rules:
 *   1. Structured calls use JSON mode and are validated against a zod schema;
 *      one automatic retry feeds the validation error back to the model.
 *   2. The provider is swappable (setProvider) so tests run without a key.
 */

class AIError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'AIError';
    this.statusCode = 502;
    this.cause = cause;
  }
}

let provider = null;

function groqProvider({ apiKey, model }) {
  const Groq = require('groq-sdk');
  const groq = new Groq({ apiKey });
  return async function complete({ messages, temperature = 0.7, maxTokens = 2048, json = false }) {
    // gpt-oss models reason before answering, and that thinking counts against the
    // token limit: keep it short so the JSON answer is never cut off.
    const reasoning = /gpt-oss/i.test(model) ? { reasoning_effort: 'low' } : {};
    const res = await groq.chat.completions.create({
      model,
      messages,
      temperature,
      max_completion_tokens: maxTokens + (reasoning.reasoning_effort ? 1500 : 0),
      ...reasoning,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    });
    return res.choices?.[0]?.message?.content ?? '';
  };
}

function setProvider(fn) {
  provider = fn;
}

function getProvider() {
  if (!provider) throw new AIError('AI provider is not configured');
  return provider;
}

function extractJSON(text) {
  const cleaned = String(text).replace(/```(?:json)?/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('Response was not valid JSON');
  }
}

/**
 * @param {object} opts
 * @param {string} opts.system
 * @param {string} opts.user
 * @param {import('zod').ZodTypeAny} opts.schema
 * @param {string} [opts.task] label for logs/tests
 */
async function generateJSON({ system, user, schema, temperature = 0.7, maxTokens = 3000, task = 'json' }) {
  const complete = getProvider();
  const messages = [
    { role: 'system', content: `${system}\nRespond with a single JSON object only. No markdown, no commentary.` },
    { role: 'user', content: user },
  ];
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    let raw;
    try {
      raw = await complete({ messages, temperature, maxTokens, json: true, task });
    } catch (err) {
      throw new AIError(`AI request failed (${task})`, err);
    }
    try {
      const parsed = schema.safeParse(extractJSON(raw));
      if (parsed.success) return parsed.data;
      lastError = parsed.error.issues.slice(0, 6).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    } catch (err) {
      lastError = err.message;
    }
    messages.push({ role: 'assistant', content: String(raw).slice(0, 4000) });
    messages.push({ role: 'user', content: `That did not match the required format (${lastError}). Return the corrected JSON object only.` });
  }
  throw new AIError(`AI returned an unusable response (${task}): ${lastError}`);
}

/** Free-text chat completion with a rolling window so long chats never overflow the context. */
async function generateChat({ system, history, temperature = 0.85, maxTokens = 600, window = 24, task = 'chat' }) {
  const complete = getProvider();
  const recent = history.slice(-window).map((m) => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
  try {
    const text = await complete({ messages: [{ role: 'system', content: system }, ...recent], temperature, maxTokens, json: false, task });
    if (!text || !text.trim()) throw new Error('empty reply');
    return text.trim();
  } catch (err) {
    throw new AIError(`AI request failed (${task})`, err);
  }
}

module.exports = { AIError, groqProvider, setProvider, getProvider, generateJSON, generateChat, extractJSON };
