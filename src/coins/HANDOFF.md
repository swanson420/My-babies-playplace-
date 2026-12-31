# Coins and room items: handoff (`src/coins`)

Tracks family coins (append-only `coin_ledger`) and room shop items (`shop_items`, `owned_items`). Backed by `migrations/0007_coins.sql`.

## Public Exports (`src/coins/index.ts`)

Import only from `../coins/index.js` — never from internal files.

* **`CoinsEnv`**: `FilesEnv & SwitchesEnv & TimeZoneEnv` (optional `FAMILY_TIME_ZONE?: string`).
* **`planCredit(env, { accountId, amount, source })`**: Returns `{ statements }` to include in the caller's `env.DB.batch([...])`. Trimmed `(accountId, source)` never pays twice. Caps automatically at `MAX_COINS_PER_DAY` (100) overall, and `GAME_COINS_PER_DAY` (100) for `game:` sources. Rejects `buy:` sources.
* **`getEarned(env, accountId, source)`**: Returns what was actually paid for `(accountId, source)`. Call after the batch.
* **`getBalance(env, accountId)`**: Returns `STARTING_COINS` (1000) plus the sum of `coin_ledger` for `accountId`.
* **`listOwnedItems(env, accountId)`**: Returns every item the account can use, including free ones: `{ id, name, kind, art, hasPicture }`. `kind` is `'wallpaper'` or `'decoration'`.
* **`handleCoinsRequest(request, env)`**: Worker handler mounted under `/coins` in `src/worker.ts`, wrapped in `serve`.
* **`coinsBackup`**: `tableBackup` list ordered `shop_items`, `coin_ledger`, `owned_items`.

## Settings

| Name | Needed | What it is for |
|---|---|---|
| `DB` | Yes | The D1 database (via `FilesEnv` / `SwitchesEnv`) |
| `FILES_BUCKET` | Yes | R2 bucket for parent-added item pictures (via `FilesEnv`) |
| `FAMILY_TIME_ZONE` | No | IANA time zone for daily coin reset (e.g. `America/New_York`). Defaults to `UTC`. |

Constants live in `src/coins/settings.ts`: `STARTING_COINS = 1000`, `MAX_COINS_PER_DAY = 100`, `GAME_COINS_PER_DAY = 100`.

## Routes

| Route | Who | Send | Status | Reply |
|---|---|---|---|---|
| `GET /coins/me` | user (`requireUser`) | | 200 | `ok`, `balance`, `earnedToday`, `mostPerDay` |
| `GET /coins/items` | user (`requireFeature('rooms')`) | | 200 | `ok`, `items` (each with `isOwned`; kids only see `isForSale` or owned) |
| `GET /coins/items/:id/picture` | user (`requireFeature('rooms')`) | | 200 | the picture, even after it leaves the shop, because visitors see it in people's rooms |
| `POST /coins/items/:id/buy` | user (`requireFeature('rooms')`) | | 200 | `ok`, `balance`, `item` |
| `POST /coins/items` | admin (`requireAdmin`) | picture body, `?id=&name=&kind=&price=` | 201 | `ok`, `item` |
| `PATCH /coins/items/:id` | admin (`requireAdmin`) | `name?`, `price?`, `isForSale?` | 200 | `ok`, `item` |

## Errors

| Code | Status | When |
|---|---|---|
| `INVALID_ITEM` | 400 | Bad `id`, `name` (blank, >64 chars, or invisible/control chars), `kind`, `price` (must be decimal integer 0..1000), or `isForSale` |
| `INVALID_AMOUNT` | 400 | `planCredit` called with a negative or non-integer amount |
| `INVALID_SOURCE` | 400 | `planCredit` called with a blank source or a `buy:` reserved prefix |
| `INVALID_JSON` | 400 | Invalid JSON object on `PATCH /coins/items/:id` |
| `INVALID_ID` | 400 | Malformed percent-encoding in URL path segments or blank `accountId` in `planCredit` |
| `NOT_LOGGED_IN` | 401 | No working login was sent |
| `ACCOUNT_OFF` | 403 | Caller account is paused |
| `ADMIN_ONLY` | 403 | Kid called `POST /coins/items` or `PATCH /coins/items/:id` |
| `FEATURE_OFF` | 403 | Kid called shop/buy/picture route while `'rooms'` is turned off |
| `NOT_FOUND` | 404 | Unknown item, picture, route, or empty segment |
| `NOT_ENOUGH_COINS` | 409 | Balance does not cover the item price |
| `ALREADY_OWNED` | 409 | Item is free (`price = 0`) or already owned by the caller |
| `NOT_FOR_SALE` | 409 | Item is currently hidden from the shop (`is_for_sale = 0`) |
| `SERVER_ERROR` | 500 | Unexpected error (logged server-side) |

## How it behaves

* **No stored balance:** Balance is always `STARTING_COINS + SUM(coin_ledger.amount)`.
* **Atomic buying:** `buyItem` runs a 2-statement D1 batch. Statement 1 deducts `-price` only if `is_for_sale = 1`, `price > 0`, not already owned, and balance covers `price`. Statement 2 grants ownership only if Statement 1's specific `ledgerId` row exists.
* **Purchase source prefix:** Purchase entries use `source = "buy:<itemId>"` so the same person can never be charged twice for the same item.
* **Atomic earning:** `planCredit` uses `INSERT OR IGNORE ... SELECT MIN(amount, remaining)` guarded by `remaining > 0` and `UNIQUE(account_id, source)`.
* **No delete, no add-coins route:** Items are never deleted, and no HTTP route lets anyone add coins.
* **No notices:** Buying an item does not send a notice.
