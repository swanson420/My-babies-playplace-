CREATE TABLE IF NOT EXISTS setup_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  completed_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS used_codes (
  code_hash TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (purpose IN ('setup', 'recovery')),
  used_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('admin', 'kid')),
  display_name TEXT NOT NULL,
  avatar TEXT NOT NULL,
  color TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  pin_reset_notice INTEGER NOT NULL DEFAULT 0 CHECK (pin_reset_notice IN (0, 1)),
  pin_reset_at INTEGER,                    -- when the parent last gave them a new PIN
  auth_version INTEGER NOT NULL DEFAULT 1, -- goes up on every PIN change
  last_seen_at INTEGER,                    -- latest activity (updated at most every 10 minutes)
  previous_seen_at INTEGER,                -- when their visit before this one was
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Guarantee exactly one admin account at the database level
CREATE UNIQUE INDEX IF NOT EXISTS idx_single_admin
  ON accounts (role)
  WHERE role = 'admin';

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions (account_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

-- Phones each person has logged in on before. These never have to wait.
CREATE TABLE IF NOT EXISTS known_phones (
  account_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  PRIMARY KEY (account_id, device_id),
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

-- Wrong PINs from new phones, counted together for each person
CREATE TABLE IF NOT EXISTS login_attempts (
  account_id TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL,
  locked_until INTEGER,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_attempts_updated ON login_attempts (updated_at);
