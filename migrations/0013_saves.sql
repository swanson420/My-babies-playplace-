-- 13. Arcade saves

CREATE TABLE arcade_saves (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  game_id TEXT NOT NULL REFERENCES arcade_games(id),
  kind TEXT NOT NULL CHECK (kind IN ('battery', 'auto', 'slot1', 'slot2', 'slot3')),
  number INTEGER NOT NULL CHECK (number >= 1),
  core TEXT NOT NULL CHECK (length(trim(core)) > 0),
  file_id TEXT NOT NULL REFERENCES files(id),
  created_at INTEGER NOT NULL,
  UNIQUE (account_id, game_id, kind, number)
);

CREATE INDEX idx_arcade_saves_lookup
  ON arcade_saves (account_id, game_id, kind, number DESC);
