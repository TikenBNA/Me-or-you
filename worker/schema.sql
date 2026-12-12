-- Схема Cloudflare D1 для «К тебе или ко мне»
-- Применить: npx wrangler d1 execute ktebe --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY,
  username    TEXT,
  first_name  TEXT,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS selfies (
  id          TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL,
  name        TEXT,
  username    TEXT,
  age         INTEGER,
  city        TEXT,
  gesture     TEXT,
  photo       TEXT,
  status      TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected
  reason      TEXT,
  created_at  INTEGER NOT NULL,
  decided_at  INTEGER
);

CREATE INDEX IF NOT EXISTS idx_selfies_status ON selfies (status, created_at);

CREATE TABLE IF NOT EXISTS reports (
  id            TEXT PRIMARY KEY,
  from_id       INTEGER NOT NULL,
  from_username TEXT,
  to_id         INTEGER,
  to_username   TEXT,
  reason        TEXT NOT NULL,
  transcript    TEXT NOT NULL DEFAULT '[]',      -- JSON: [{who,text}]
  status        TEXT NOT NULL DEFAULT 'new',     -- new | resolved | dismissed
  action        TEXT,                            -- block | warn | null
  created_at    INTEGER NOT NULL,
  decided_at    INTEGER
);

CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status, created_at);

CREATE TABLE IF NOT EXISTS blocks (
  user_id    INTEGER PRIMARY KEY,
  username   TEXT,
  reason     TEXT,
  created_at INTEGER NOT NULL
);

