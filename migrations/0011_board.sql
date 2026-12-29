-- 11. Family board

CREATE TABLE board_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  rev INTEGER NOT NULL DEFAULT 0
);

INSERT INTO board_state (id, rev) VALUES (1, 0);

CREATE TABLE board_posts (
  id TEXT PRIMARY KEY CHECK (lower(id) != 'read'),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  text TEXT NOT NULL DEFAULT '' CHECK (length(text) <= 1000),
  file_id TEXT REFERENCES files(id),
  drawing_id TEXT REFERENCES drawings(id) ON DELETE SET NULL,
  had_drawing INTEGER NOT NULL DEFAULT 0 CHECK (had_drawing IN (0, 1)),
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_board_posts_created
  ON board_posts (created_at DESC, id DESC);

CREATE TABLE board_reactions (
  post_id TEXT NOT NULL REFERENCES board_posts(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL CHECK (length(trim(emoji)) > 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, account_id)
);
