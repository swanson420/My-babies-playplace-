-- One row is one dot. Reading it deletes the row. It never holds the message itself.
CREATE TABLE notices (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  key TEXT NOT NULL CHECK (key <> ''),
  kind TEXT NOT NULL CHECK (
    kind IN ('chat', 'turn', 'game_over', 'board', 'note', 'broken', 'fixed')
  ),
  feature TEXT CHECK (
    feature IN ('chat', 'board', 'games', 'arcade', 'music', 'drawings', 'rooms', 'journals')
  ),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, key)
);

-- Phones ask for these every few seconds.
CREATE INDEX idx_notices_account_created ON notices (account_id, created_at DESC);
