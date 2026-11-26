'use strict';

require('dotenv').config();
const { z } = require('zod');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(5000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'), // pooled connection: normal app traffic
  // Direct (non-pooled) connection, used only to apply the schema. Neon sets this automatically.
  DATABASE_URL_UNPOOLED: z.string().optional(),
  // Set to true for hosted Postgres that requires TLS (Neon, Supabase, Railway public URL).
  DATABASE_SSL: z.enum(['true', 'false']).default('false'),
  // 'websocket' reaches Postgres over port 443 for networks that block port 5432 (Neon only).
  DATABASE_TRANSPORT: z.enum(['tcp', 'websocket']).default('tcp'),
  JWT_SECRET: z.string().min(24, 'JWT_SECRET must be at least 24 characters'),
  // Units of AI work each account may use per UTC day (a startup costs 5, a chat message 1).
  AI_DAILY_LIMIT: z.coerce.number().int().min(1).default(120),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default('openai/gpt-oss-120b'),
  // Comma-separated list of allowed frontend origins.
  CLIENT_ORIGIN: z.string().default('http://localhost:3000'),
});

function loadEnv(source = process.env) {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}\nSee .env.example.`);
  }
  const env = parsed.data;
  if (env.NODE_ENV !== 'test' && !env.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY is required. See .env.example.');
  }
  return { ...env, clientOrigins: env.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean), isProd: env.NODE_ENV === 'production', databaseSsl: env.DATABASE_SSL === 'true', databaseTransport: env.DATABASE_TRANSPORT };
}

module.exports = { loadEnv };
