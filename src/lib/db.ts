import { Pool } from 'pg';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';

const connectionString = process.env.DATABASE_URL || process.env.PG_CONNECTION_STRING;
const usePostgres = Boolean(connectionString);

let dbImpl: any;

if (usePostgres) {
  const globalForPg = globalThis as unknown as { _pgPool?: Pool };
  const pool = globalForPg._pgPool ?? new Pool({ connectionString });
  if (!globalForPg._pgPool) globalForPg._pgPool = pool;

  async function initPg() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        title TEXT NOT NULL DEFAULT 'New Chat',
        model TEXT NOT NULL DEFAULT 'llama3',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS messages (
        id BIGSERIAL PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
  }

  initPg().catch((err) => {
    // eslint-disable-next-line no-console
    console.error('Error initializing Postgres schema', err);
  });

  function convertSql(sql: string) {
    let i = 0;
    let s = sql.replace(/datetime\(\s*'now'\s*\)/gi, 'CURRENT_TIMESTAMP');
    s = s.replace(/\?/g, () => `$${++i}`);
    return s;
  }

  dbImpl = {
    prepare(sql: string) {
      const converted = convertSql(sql);
      return {
        async get(...params: unknown[]) {
          const res = await pool.query(converted, params as any[]);
          return res.rows[0];
        },
        async all(...params: unknown[]) {
          const res = await pool.query(converted, params as any[]);
          return res.rows;
        },
        async run(...params: unknown[]) {
          const isInsert = /^\s*INSERT\s+/i.test(converted) && !/RETURNING\s+/i.test(converted);
          if (isInsert) {
            const withReturning = converted + ' RETURNING id';
            const res = await pool.query(withReturning, params as any[]);
            return { lastInsertRowid: Number(res.rows[0]?.id ?? null), changes: res.rowCount };
          }

          const res = await pool.query(converted, params as any[]);
          return { changes: res.rowCount, lastInsertRowid: null };
        },
      };
    },
  };
} else {
  // Fallback to SQLite for local development when DATABASE_URL is not set.
  const DB_PATH = path.join(process.cwd(), 'data', 'chatbot.db');
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

  // Cache the db connection across hot reloads in dev
  const globalForDb = globalThis as unknown as { _db?: DatabaseSync };

  function initSqlite(): DatabaseSync {
    if (globalForDb._db) return globalForDb._db;

    const db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');

    db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
      )
    `);

    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        title TEXT NOT NULL DEFAULT 'New Chat',
        model TEXT NOT NULL DEFAULT 'llama3',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      )
    `);

    db.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
        content TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
      )
    `);

    globalForDb._db = db;
    return db;
  }

  const sqliteDb = initSqlite();

  dbImpl = {
    prepare(sql: string) {
      const stmt = sqliteDb.prepare(sql);
      return {
        async get(...params: unknown[]) {
          return stmt.get(...params);
        },
        async all(...params: unknown[]) {
          return stmt.all(...params);
        },
        async run(...params: unknown[]) {
          return stmt.run(...params);
        },
      };
    },
  };
}

export const db = dbImpl;
