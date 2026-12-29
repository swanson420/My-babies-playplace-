-- 10. Rooms

CREATE TABLE rooms (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  color TEXT NOT NULL CHECK (length(trim(color)) > 0),
  wallpaper TEXT NOT NULL CHECK (length(trim(wallpaper)) > 0),
  things_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE room_posters (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  file_id TEXT REFERENCES files(id),
  drawing_id TEXT REFERENCES drawings(id) ON DELETE CASCADE,
  x REAL NOT NULL,
  y REAL NOT NULL,
  size REAL NOT NULL CHECK (size > 0),
  created_at INTEGER NOT NULL,
  CHECK ((file_id IS NOT NULL AND drawing_id IS NULL) OR (file_id IS NULL AND drawing_id IS NOT NULL))
);

CREATE INDEX idx_room_posters_account
  ON room_posters (account_id, created_at ASC);

CREATE TABLE room_notes (
  id TEXT PRIMARY KEY,
  room_owner_id TEXT NOT NULL REFERENCES accounts(id),
  author_id TEXT NOT NULL REFERENCES accounts(id),
  text TEXT NOT NULL CHECK (length(trim(text)) > 0 AND length(text) <= 200),
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_room_notes_owner
  ON room_notes (room_owner_id, created_at DESC);
