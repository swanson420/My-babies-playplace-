# Arcade saves: handoff (`src/saves`)

Per-person SNES and GBA game saves (`battery`, `auto`, `slot1`, `slot2`, `slot3`) with optimistic concurrency (`basedOn` / `SAVE_CONFLICT`), retention limits (5 battery, 2 auto, 1 per slot), and strict owner-only privacy. Backed by `migrations/0013_saves.sql`.

## Public Exports (`src/saves/index.ts`)

* **`SavesEnv`**: `ArcadeEnv` (no extra bindings required).
* **`handleSavesRequest(request, env)`**: Worker handler mounted under `/saves` in `src/worker.ts`, wrapped in `serve`.
* **`savesBackup`**: `tableBackup` list for `arcade_saves` (`isPrivate: true`).

## Routes

| Route | Who | Send | Status | Reply |
|---|---|---|---|---|
| `GET /saves/:gameId` | `requireFeature('arcade')` + `canPlay` | | 200 | `ok`, `saves` (`id`, `kind`, `number`, `core`, `createdAt`, newest first) |
| `POST /saves/:gameId/:kind` | `requireUser` + `getGame` | save body + `?id=&basedOn=&core=` | 201 / 200 | `ok`, `save` (or `409 SAVE_CONFLICT` with `newest`) |
| `GET /saves/:gameId/:saveId/file` | owner + `requireFeature('arcade')` + `canPlay` | | 200 | save file (`cache-control: private, no-cache`) |

## Errors

| Code | Status | When |
|---|---|---|
| `INVALID_SAVE` | 400 | Bad `kind`, `id`, `basedOn`, or `core` |
| `INVALID_ID` | 400 | Malformed percent-encoding in URL path segments |
| `NOT_LOGGED_IN` | 401 | No working login was sent |
| `ACCOUNT_OFF` | 403 | Caller account is paused |
| `FEATURE_OFF` | 403 | Kid called `GET /saves/:gameId` or `/file` while `'arcade'` is off |
| `NOT_FOUND` | 404 | Unknown game/save/route, empty segment, hidden game (on read), or someone else's save |
| `SAVE_CONFLICT` | 409 | `basedOn` doesn't match newest save number (includes `newest`) |
| `SERVER_ERROR` | 500 | Unexpected error (logged server-side) |

## How it behaves

* **Safe saving:** `POST /saves/:gameId/:kind` checks `requireUser` and `getGame` (never `requireFeature`/`canPlay`) so progress is never lost if Arcade was just turned off or a game was just hidden.
* **Retention:** Keeps last 5 `battery`, last 2 `auto`, and 1 each of `slot1`/`slot2`/`slot3`, pruning older rows in the same batch and removing their R2 bytes after.
* **No CASCADE on `game_id`:** Prevents deleting any game that has saves (`409 GAME_HAS_SAVES` in Arcade).
