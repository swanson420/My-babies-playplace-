CREATE TABLE chats (
  id TEXT PRIMARY KEY,
  member_a TEXT REFERENCES accounts(id),
  member_b TEXT REFERENCES accounts(id),
  rev INTEGER NOT NULL DEFAULT 0 CHECK (rev >= 0),
  created_at INTEGER NOT NULL,
  CHECK (
    (id = 'family' AND member_a IS NULL AND member_b IS NULL) OR
    (id != 'family' AND member_a IS NOT NULL AND member_b IS NOT NULL AND member_a < member_b)
  ),
  UNIQUE (member_a, member_b)
);

CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id),
  sender_id TEXT NOT NULL REFERENCES accounts(id),
  text TEXT NOT NULL CHECK (length(text) >= 1 AND length(text) <= 1000),
  created_at INTEGER NOT NULL,
  rev INTEGER NOT NULL CHECK (rev > 0)
);

CREATE INDEX idx_chat_messages_chat_created
  ON chat_messages (chat_id, created_at DESC, id DESC);

CREATE INDEX idx_chat_messages_chat_rev
  ON chat_messages (chat_id, rev ASC);

CREATE TABLE chat_deletions (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  deleted_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, message_id)
);

CREATE TABLE chat_reactions (
  message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL CHECK (length(emoji) >= 1 AND length(emoji) <= 32),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, account_id)
);

INSERT INTO chats (id, member_a, member_b, rev, created_at)
VALUES ('family', NULL, NULL, 0, 0);
