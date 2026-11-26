'use strict';

const { createPgDb, setDb, migrate } = require('./db');
const { loadEnv } = require('./config/env');
const { createApp } = require('./app');
const { setProvider, groqProvider } = require('./ai/client');

async function main() {
  const env = loadEnv();
  setProvider(groqProvider({ apiKey: env.GROQ_API_KEY, model: env.GROQ_MODEL }));

  // Schema changes go over the direct connection: poolers (PgBouncer) can reject
  // DDL with confusing "prepared statement already exists" errors.
  if (env.DATABASE_URL_UNPOOLED) {
    const migrator = createPgDb({ connectionString: env.DATABASE_URL_UNPOOLED, ssl: env.databaseSsl, max: 1, transport: env.databaseTransport });
    try {
      await migrate(migrator);
    } finally {
      await migrator.close();
    }
  }
  const db = createPgDb({ connectionString: env.DATABASE_URL, ssl: env.databaseSsl, transport: env.databaseTransport });
  setDb(db);
  if (!env.DATABASE_URL_UNPOOLED) await migrate(db); // creates tables on first boot; no-op afterwards
  console.log('Postgres connected, schema ready');

  const app = createApp(env);
  const server = app.listen(env.PORT, () => console.log(`StartupForge API listening on :${env.PORT} (${env.NODE_ENV})`));

  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down`);
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
