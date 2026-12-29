-- 12. Arcade library

CREATE TABLE arcade_games (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  console TEXT NOT NULL CHECK (console IN ('snes', 'gba')),
  file_id TEXT NOT NULL REFERENCES files(id),
  size_bytes INTEGER NOT NULL,
  cover_file_id TEXT REFERENCES files(id),
  is_hidden INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE arcade_hidden_from (
  game_id TEXT NOT NULL REFERENCES arcade_games(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (game_id, account_id)
);

CREATE TABLE arcade_favorites (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL REFERENCES arcade_games(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, game_id)
);

CREATE TABLE arcade_recent (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL REFERENCES arcade_games(id) ON DELETE CASCADE,
  last_played_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, game_id)
);
