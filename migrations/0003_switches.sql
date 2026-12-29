CREATE TABLE IF NOT EXISTS feature_switches (
  account_id TEXT NOT NULL,
  feature TEXT NOT NULL CHECK (
    feature IN ('chat', 'board', 'games', 'arcade', 'music', 'drawings', 'rooms', 'journals')
  ),
  is_on INTEGER NOT NULL CHECK (is_on IN (0, 1)),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, feature),
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
