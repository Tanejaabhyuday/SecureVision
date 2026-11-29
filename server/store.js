import { DatabaseSync } from "node:sqlite";

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS accounts (
      email TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE, network TEXT
    );
    CREATE TABLE IF NOT EXISTS devices (
      email TEXT REFERENCES accounts, digest TEXT, expires INTEGER,
      PRIMARY KEY(email,digest)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY, email TEXT REFERENCES accounts, expires INTEGER, method TEXT
    );
    CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY, email TEXT REFERENCES accounts, key BLOB, counter INTEGER
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY, email TEXT, time INTEGER, method TEXT,
      outcome TEXT, risk TEXT
    );
    CREATE INDEX IF NOT EXISTS events_email_time ON events(email,time);
    CREATE INDEX IF NOT EXISTS simulation_resets ON events(id) WHERE outcome='simulation reset';
    CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events
      BEGIN SELECT RAISE(ABORT,'Audit events are append only'); END;
    CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events
      BEGIN SELECT RAISE(ABORT,'Audit events are append only'); END;
  `);
  // Older installations keep their existing accounts, credentials and audit rows.
  db.exec(`CREATE TABLE IF NOT EXISTS browsers (
    id TEXT PRIMARY KEY, label TEXT NOT NULL, last_seen INTEGER NOT NULL,
    blocked INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0
  )`);
  for (const [table, column] of [
    ["sessions", "browser"],
    ["sessions", "origin"],
    ["events", "browser"],
  ]) {
    if (
      !db
        .prepare("PRAGMA table_info(" + table + ")")
        .all()
        .some((row) => row.name === column)
    )
      db.exec("ALTER TABLE " + table + " ADD COLUMN " + column + " TEXT");
  }
  db.exec(`CREATE INDEX IF NOT EXISTS events_browser ON events(browser,id);
    INSERT OR IGNORE INTO browsers(id,label,last_seen)
      SELECT DISTINCT digest,'Previously recognized browser',0 FROM devices`);
  return {
    db,
    one: (sql, ...args) => db.prepare(sql).get(...args),
    all: (sql, ...args) => db.prepare(sql).all(...args),
    run: (sql, ...args) => db.prepare(sql).run(...args),
    transaction(action) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = action();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
