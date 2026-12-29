-- 15. Journals

CREATE TABLE journal_entries (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  sealed_content TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_journal_entries_account
  ON journal_entries (account_id, created_at DESC, id DESC);
