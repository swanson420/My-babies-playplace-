-- 14. Music

CREATE TABLE music_songs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  artist TEXT NOT NULL DEFAULT '',
  owner_id TEXT REFERENCES accounts(id),
  file_id TEXT NOT NULL REFERENCES files(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE music_favorites (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  song_id TEXT NOT NULL REFERENCES music_songs(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, song_id)
);

CREATE TABLE music_playlists (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE music_playlist_songs (
  playlist_id TEXT NOT NULL REFERENCES music_playlists(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  song_id TEXT NOT NULL REFERENCES music_songs(id) ON DELETE CASCADE,
  PRIMARY KEY (playlist_id, position)
);
