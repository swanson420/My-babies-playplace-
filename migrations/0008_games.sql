-- Module 08a: Family games engine and Connect Four
-- kind is intentionally unconstrained so 8b, 8c, and 8d add games without a new migration.

CREATE TABLE games (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('online', 'bot', 'local')),
  status TEXT NOT NULL CHECK (status IN ('playing', 'finished', 'ended')),
  created_by TEXT NOT NULL REFERENCES accounts(id),
  seed INTEGER NOT NULL,
  state_json TEXT NOT NULL,
  move_count INTEGER NOT NULL DEFAULT 0 CHECK (move_count >= 0),
  turn_seat INTEGER,
  winners_json TEXT,
  bot_level TEXT CHECK (bot_level IS NULL OR bot_level IN ('easy', 'medium')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE game_players (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL CHECK (seat >= 0),
  account_id TEXT REFERENCES accounts(id),
  is_bot INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0, 1)),
  display_name TEXT NOT NULL,
  PRIMARY KEY (game_id, seat)
);

CREATE TABLE game_moves (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  number INTEGER NOT NULL CHECK (number >= 1),
  seat INTEGER NOT NULL CHECK (seat >= 0),
  account_id TEXT REFERENCES accounts(id),
  move_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, number)
);

CREATE INDEX idx_game_players_account ON game_players(account_id, game_id);
CREATE INDEX idx_games_created_by ON games(created_by, status, updated_at DESC);
CREATE INDEX idx_games_status_updated ON games(status, updated_at DESC);
