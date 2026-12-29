CREATE TABLE broken_reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES accounts(id),
  text TEXT NOT NULL CHECK (length(text) <= 500),
  screen TEXT NOT NULL CHECK (length(screen) <= 200),
  is_fixed INTEGER NOT NULL DEFAULT 0 CHECK (is_fixed IN (0, 1)),
  fixed_at INTEGER,
  created_at INTEGER NOT NULL,
  CHECK ((is_fixed = 0 AND fixed_at IS NULL) OR (is_fixed = 1 AND fixed_at IS NOT NULL))
);

CREATE INDEX idx_broken_reports_status_created
  ON broken_reports (is_fixed ASC, created_at DESC);

CREATE INDEX idx_broken_reports_reporter_created
  ON broken_reports (reporter_id, created_at DESC);
