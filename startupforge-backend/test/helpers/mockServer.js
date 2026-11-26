'use strict';

/**
 * UI development / end-to-end testing only: runs the real API against an
 * embedded Postgres (PGlite) with the test AI stand-in, so the frontend can be exercised
 * without a database or a Groq key. Data vanishes when the process stops.
 *
 *   npm run dev:mock        (API on http://localhost:5055)
 */
const { createPgliteDb, setDb, migrate } = require('../../src/db');
const { createApp } = require('../../src/app');
const { loadEnv } = require('../../src/config/env');
const { setProvider } = require('../../src/ai/client');
const { createMockAI } = require('./mockAI');

(async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = createPgliteDb(new PGlite());
  setDb(db);
  await migrate(db);
  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: process.env.PORT || '5055',
    DATABASE_URL: 'pglite://memory',
    JWT_SECRET: 'mock-server-secret-not-for-production-use',
    CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || 'http://localhost:3000',
  });
  const ai = createMockAI();
  // A little latency so loading states are visible while developing the UI.
  setProvider(async (args) => {
    await new Promise((r) => setTimeout(r, 150));
    return ai.complete(args);
  });
  createApp(env).listen(env.PORT, () => console.log(`MOCK StartupForge API on :${env.PORT} (in-memory DB, fake AI) for ${env.clientOrigins.join(', ')}`));
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
