-- Module 2: Files
-- Metadata and lifecycle tracking for immutable R2 objects.
-- Restore order: Accounts (0001_accounts.sql) MUST be restored before Files due to FKs.

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('song', 'game', 'image', 'save')),
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  scope TEXT NOT NULL CHECK (scope IN ('personal', 'family')),
  owner_id TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
  created_by TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'committed', 'deleting')),
  created_at INTEGER NOT NULL,
  committed_at INTEGER,
  CHECK (
    (scope = 'family' AND owner_id IS NULL) OR
    (scope = 'personal' AND owner_id IS NOT NULL)
  ),
  CHECK (
    (status = 'committed' AND committed_at IS NOT NULL) OR
    (status != 'committed')
  )
);

CREATE INDEX IF NOT EXISTS idx_files_status_created_at
  ON files (status, created_at);

CREATE INDEX IF NOT EXISTS idx_files_kind_status
  ON files (kind, status);

CREATE INDEX IF NOT EXISTS idx_files_owner_status
  ON files (owner_id, status);

-- Queue of R2 objects whose D1 rows have been deleted but whose R2 deletion
-- has not yet been confirmed. Rows here still count toward the 8 GB quota
-- until R2 confirms deletion, and cleanupOrphans retries them.
CREATE TABLE IF NOT EXISTS r2_deletes (
  r2_key TEXT PRIMARY KEY,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_r2_deletes_created_at
  ON r2_deletes (created_at);
