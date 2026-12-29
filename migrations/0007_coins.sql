-- 7. Coins and room items

CREATE TABLE shop_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  kind TEXT NOT NULL CHECK (kind IN ('wallpaper', 'decoration')),
  price INTEGER NOT NULL CHECK (price >= 0 AND price <= 1000),
  art TEXT,
  file_id TEXT REFERENCES files(id),
  is_for_sale INTEGER NOT NULL DEFAULT 1 CHECK (is_for_sale IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK ((art IS NOT NULL AND file_id IS NULL) OR (art IS NULL AND file_id IS NOT NULL))
);

CREATE TABLE coin_ledger (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  amount INTEGER NOT NULL CHECK (amount != 0),
  source TEXT NOT NULL CHECK (length(trim(source)) > 0),
  day_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (account_id, source)
);

CREATE INDEX idx_coin_ledger_account_day
  ON coin_ledger (account_id, day_key);

CREATE TABLE owned_items (
  account_id TEXT NOT NULL REFERENCES accounts(id),
  item_id TEXT NOT NULL REFERENCES shop_items(id),
  purchased_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, item_id)
);

-- 12 built-in items: 3 free wallpapers, 3 free decorations, and 6 paid (25, 50, 100, 250)
INSERT INTO shop_items (id, name, kind, price, art, file_id, is_for_sale, created_at, updated_at) VALUES
  ('wall-sky', 'Sunny Sky', 'wallpaper', 0, 'wall-sky', NULL, 1, 0, 0),
  ('wall-meadow', 'Green Meadow', 'wallpaper', 0, 'wall-meadow', NULL, 1, 0, 0),
  ('wall-stripes', 'Cozy Stripes', 'wallpaper', 0, 'wall-stripes', NULL, 1, 0, 0),
  ('dec-plant', 'Potted Plant', 'decoration', 0, 'dec-plant', NULL, 1, 0, 0),
  ('dec-poster', 'Star Poster', 'decoration', 0, 'dec-poster', NULL, 1, 0, 0),
  ('dec-rug', 'Round Rug', 'decoration', 0, 'dec-rug', NULL, 1, 0, 0),
  ('wall-ocean', 'Ocean Waves', 'wallpaper', 25, 'wall-ocean', NULL, 1, 0, 0),
  ('dec-lamp', 'Paper Lantern', 'decoration', 25, 'dec-lamp', NULL, 1, 0, 0),
  ('wall-space', 'Night Galaxy', 'wallpaper', 50, 'wall-space', NULL, 1, 0, 0),
  ('dec-bookshelf', 'Mini Bookshelf', 'decoration', 50, 'dec-bookshelf', NULL, 1, 0, 0),
  ('dec-telescope', 'Star Telescope', 'decoration', 100, 'dec-telescope', NULL, 1, 0, 0),
  ('wall-castle', 'Cloud Castle', 'wallpaper', 250, 'wall-castle', NULL, 1, 0, 0);
