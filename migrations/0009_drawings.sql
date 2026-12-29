-- 9. Drawings and stickers

CREATE TABLE drawings (
  id TEXT PRIMARY KEY CHECK (lower(id) NOT IN ('pages', 'shared')),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  file_id TEXT NOT NULL REFERENCES files(id),
  is_shared INTEGER NOT NULL DEFAULT 0 CHECK (is_shared IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_drawings_account
  ON drawings (account_id, updated_at DESC);

CREATE INDEX idx_drawings_shared
  ON drawings (is_shared, updated_at DESC);

CREATE TABLE sticker_pages (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  stickers_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_sticker_pages_account
  ON sticker_pages (account_id, updated_at DESC);
