'use strict';

/**
 * Serverless entry point (Vercel). Vercel imports this file and serves the
 * exported Express app as a single function. Local development and ordinary
 * Node hosts keep using src/server.js.
 */
const express = require('express');
const { createPgDb, setDb, migrate } = require('./src/db');
const { loadEnv } = require('./src/config/env');
const { createApp } = require('./src/app');
const { setProvider, groqProvider } = require('./src/ai/client');

const env = loadEnv();
setProvider(groqProvider({ apiKey: env.GROQ_API_KEY, model: env.GROQ_MODEL }));

// Each warm instance handles requests concurrently, so a small pool is enough.
const db = createPgDb({ connectionString: env.DATABASE_URL, ssl: env.databaseSsl, transport: env.databaseTransport, max: 3 });
setDb(db);

/** Same rule as src/server.js: schema changes go over the direct connection when there is one. */
async function applySchema() {
  if (!env.DATABASE_URL_UNPOOLED) return migrate(db);
  const migrator = createPgDb({ connectionString: env.DATABASE_URL_UNPOOLED, ssl: env.databaseSsl, max: 1, transport: env.databaseTransport });
  try {
    await migrate(migrator);
  } finally {
    await migrator.close();
  }
}

// Runs once per cold start, on the first request; a no-op when the tables exist.
// A failure is not cached, so the next request tries again.
let schemaReady = null;

const app = express();
app.use((req, res, next) => {
  schemaReady = schemaReady || applySchema().catch((err) => {
    schemaReady = null;
    throw err;
  });
  schemaReady.then(() => next(), (err) => {
    console.error('[db] schema setup failed:', err.message);
    res.status(503).json({ success: false, message: 'The database is not reachable right now. Try again in a moment.' });
  });
});
app.use(createApp(env));

module.exports = app;
