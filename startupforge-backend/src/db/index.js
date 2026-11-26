'use strict';

const fs = require('fs');
const path = require('path');

/**
 * One small interface over the database so the app doesn't care whether it is
 * talking to a real Postgres server (pg) or the embedded one used in tests:
 *
 *   db.query(sql, params) -> { rows }
 *   db.tx(async (q) => { await q.query(...) })   all-or-nothing
 *   db.exec(sql)                                 multi-statement, no params
 *   db.close()
 */

let current = null;

function createPgDb({ connectionString, ssl, max = 10, transport = 'tcp' }) {
  // 'websocket' speaks the same Postgres protocol over port 443 (Neon's serverless
  // driver). It exists for networks that block outbound port 5432, such as some
  // offices and ISPs. Production hosts should use the default TCP transport.
  const driver = transport === 'websocket' ? websocketDriver() : require('pg');
  const { Pool, types } = driver;
  // bigint columns hold rupee amounts well below 2^53; read them as numbers.
  types.setTypeParser(20, (v) => Number(v));
  const pool = new Pool({ connectionString, max, ...(ssl && transport !== 'websocket' ? { ssl: { rejectUnauthorized: false } } : {}) });
  pool.on('error', (err) => console.error('[db] idle client error:', err.message));
  return {
    query: (sql, params) => pool.query(sql, params),
    exec: (sql) => pool.query(sql),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ query: (sql, params) => client.query(sql, params) });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

function websocketDriver() {
  const neon = require('@neondatabase/serverless');
  neon.neonConfig.webSocketConstructor = require('ws');
  return neon;
}

/** Adapter for PGlite (embedded Postgres) used by tests and the mock server. */
function createPgliteDb(pglite) {
  const fix = (res) => ({ rows: res.rows.map(normalizeBigints) });
  return {
    query: async (sql, params) => fix(await pglite.query(sql, params)),
    exec: (sql) => pglite.exec(sql),
    tx: (fn) => pglite.transaction((t) => fn({ query: async (sql, params) => fix(await t.query(sql, params)) })),
    close: () => pglite.close(),
  };
}

function normalizeBigints(row) {
  for (const k of Object.keys(row)) if (typeof row[k] === 'bigint') row[k] = Number(row[k]);
  return row;
}

function setDb(db) {
  current = db;
}

function getDb() {
  if (!current) throw new Error('Database is not configured');
  return current;
}

async function migrate(db = getDb()) {
  await db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => typeof v === 'string' && UUID.test(v);

/** JSONB parameter: always send text so arrays aren't mistaken for Postgres arrays. */
const json = (v) => (v === undefined || v === null ? null : JSON.stringify(v));

module.exports = { createPgDb, createPgliteDb, setDb, getDb, migrate, isUuid, json };
