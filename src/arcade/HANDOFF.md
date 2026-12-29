# Arcade library: handoff (`src/arcade`)

Shelf of SNES (`.sfc`/`.smc`) and Game Boy Advance (`.gba`) games with family-scoped files, optional covers, per-kid hiding, favorites, and recently played. Backed by `migrations/0012_arcade.sql`.

## Public Exports (`src/arcade/index.ts`)

Import only from `../arcade/index.js` — never from internal files.

* **`ArcadeEnv`**: `FilesEnv & SwitchesEnv`.
* **`getGame(env, gameId)`**: Returns `{ id, title, console, isHidden }` or `null`. `console` is `'snes'` or `'gba'`.
* **`canPlay(env, who, gameId)`**: Returns `true` if the game exists and is not hidden globally or from `who.id`. Parent always returns `true`. Does **not** check the feature switch (`requireFeature` does).
* **`handleArcadeRequest(request, env)`**: Worker handler mounted under `/arcade` in `src/worker.ts`, wrapped in `serve`.
* **`arcadeBackup`**: `tableBackup` list ordered `arcade_games`, `arcade_hidden_from`, `arcade_favorites`, `arcade_recent`.

## Routes

| Route | Who | Send | Status | Reply |
|---|---|---|---|---|
| `GET /arcade/games` | user (`requireFeature('arcade')`) | | 200 | `ok`, `games` (parent also gets `isHidden`, `hiddenFrom`, `sizeBytes`) |
| `POST /arcade/games` | admin | game body + `?id=&title=&console=&fileName=` | 201 | `ok`, `game` |
| `PUT /arcade/games/:id/cover` | admin | cover image body | 200 | `ok`, `game` |
| `PATCH /arcade/games/:id` | admin | `title?`, `isHidden?`, `hiddenFrom?` | 200 | `ok`, `game` |
| `DELETE /arcade/games/:id` | admin | | 200 | `ok` |
| `GET /arcade/games/:id/file` | can play (`requireFeature('arcade')`) | | 200 | game file |
| `GET /arcade/games/:id/cover` | can play (`requireFeature('arcade')`) | | 200 | cover picture |
| `PUT /arcade/games/:id/favorite` | can play (`requireFeature('arcade')`) | `{ isFavorite }` | 200 | `ok` |
| `POST /arcade/games/:id/played` | can play (`requireFeature('arcade')`) | | 200 | `ok` |

## Errors

| Code | Status | When |
|---|---|---|
| `INVALID_GAME` | 400 | Bad `id`, `title`, `console`, mismatched extension (`.sfc`/`.smc` vs `.gba`), bad `hiddenFrom`, or non-boolean `isFavorite` |
| `INVALID_JSON` | 400 | Invalid JSON object |
| `INVALID_ID` | 400 | Malformed percent-encoding in URL path segments |
| `NOT_LOGGED_IN` | 401 | No working login was sent |
| `ACCOUNT_OFF` | 403 | Caller account is paused |
| `ADMIN_ONLY` | 403 | Kid called an admin route |
| `FEATURE_OFF` | 403 | Kid called a route while `'arcade'` is turned off |
| `NOT_FOUND` | 404 | Unknown game/cover/route, empty path segment, or game hidden from caller |
| `GAME_HAS_SAVES` | 409 | Deleting a game that still has rows referencing `arcade_games(id)` |
| `SERVER_ERROR` | 500 | Unexpected error (logged server-side) |

## How it behaves

* **Console/file matching:** SNES requires `.sfc` or `.smc`; GBA requires `.gba`.
* **Hidden games:** Hidden from a kid returns `NOT_FOUND` on `file`, `cover`, `favorite`, and `played`, and omits the game from `GET /arcade/games`.
* **Delete protection:** Foreign key errors on delete map to `409 GAME_HAS_SAVES` without removing R2 objects. Otherwise both game file and cover file are deleted from D1 and R2.
* **Immutable ID:** Renaming a game never changes its ID.
* **Phones check back every time:** the game and cover are sent with `cache-control: private, no-cache`. If nothing changed, the phone uses its own copy and nothing is downloaded again.
