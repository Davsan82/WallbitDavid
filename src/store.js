import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openStore(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=4000;
    CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, expires INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS snapshots (day TEXT PRIMARY KEY, data TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS quotes (
      symbol TEXT NOT NULL, day TEXT NOT NULL, source TEXT NOT NULL, price REAL NOT NULL,
      PRIMARY KEY(symbol, day, source)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS labels (uuid TEXT PRIMARY KEY, category TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS watch (
      symbol TEXT PRIMARY KEY, threshold REAL, direction TEXT, note TEXT NOT NULL,
      triggered TEXT
    ) STRICT;
  `);
  const statements = new Map();
  const stmt = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  return {
    get: (sql, ...args) => stmt(sql).get(...args),
    all: (sql, ...args) => stmt(sql).all(...args),
    run: (sql, ...args) => stmt(sql).run(...args),
    atomic(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const result = fn(); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    setting: name => stmt('SELECT value FROM settings WHERE name=?').get(name)?.value,
    save: (name, value) => stmt('INSERT OR REPLACE INTO settings VALUES(?, ?)').run(name, value),
    close: () => db.close()
  };
}
