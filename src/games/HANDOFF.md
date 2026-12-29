# Games: handoff (`src/games`)

Shared turn-based game engine and Connect Four (`connect4`). Backed by `migrations/0008_games.sql`.
Feature gate: `'games'` on every route via `requireFeature(request, env, 'games')`.

## Public Exports (`src/games/index.ts`)

Import only from `../games/index.js` — never from internal files.

* **`GamesEnv`**: `AccountsEnv & SwitchesEnv & NoticesEnv & CoinsEnv` (no extra bindings required).
* **`GameRules<State, Move, View>`**: Pure game rules contract used by `src/games/rules/` (8b, 8c, 8d).
* **`handleGamesRequest(request, env)`**: Worker route handler mounted under `/games` in `src/worker.ts`, wrapped in `serve`.
* **`gamesBackup`**: `tableBackup` list ordered `games`, `game_players`, `game_moves`.

## Routes

| Route | Who | Send | Reply |
| --- | --- | --- | --- |
| `GET /games` | user (`games` on) | | `200 { ok, games }` (caller's turn first, other playing games, then last 20 finished/ended) |
| `POST /games` | user (`games` on) | `id`, `kind`, `mode`, plus `opponents` (online), `bots` + `level` (bot), or `names` (local) | `200 { ok, game }` |
| `GET /games/:id` | player (`games` on) | `?after=<moveCount>` | `200 { ok, changed: false }` or `200 { ok, changed: true, game }` |
| `POST /games/:id/moves` | player (`games` on) | `number`, `move` | `200 { ok, game }` |
| `POST /games/:id/end` | player (`games` on) | | `200 { ok, game }` |

Each `game` object contains: `id`, `kind`, `mode`, `players`, `moveCount`, `status`, `turn`, `yourSeat`, `view`, `legalMoves`, `winners`, `coinsEarned`. Never includes `seed`, `state_json`, or another seat's view.

## Errors

| Code | Status | When |
| --- | --- | --- |
| `INVALID_GAME` | 400 | Bad `id`, unknown `kind`, invalid `mode`, bad seat count, bad `names`, or bad `bots`/`level` |
| `ILLEGAL_MOVE` | 400 | Bad `number`, missing or huge `move`, or `rules.apply` threw. A plain `Error` from the rules is shown to the kid |
| `INVALID_JSON` | 400 | Body was not a JSON object |
| `INVALID_ID` | 400 | Malformed percent-encoding in URL path |
| `NOT_LOGGED_IN` | 401 | No working login was sent |
| `ACCOUNT_OFF` | 403 | Caller account is paused |
| `FEATURE_OFF` | 403 | Kid called `/games` while `'games'` is turned off |
| `NOT_FOUND` | 404 | Unknown game, game caller isn't in, double-tap ID belonging to someone else, or unknown route |
| `NOT_YOUR_TURN` | 409 | Caller moved out of turn |
| `GAME_MOVED_ON` | 409 | Stale `number` or concurrent move collision on `(game_id, number)` |
| `GAME_OVER` | 409 | Move or end on a finished/ended game |
| `PLAYER_NOT_AVAILABLE` | 409 | Online opponent is missing, turned off, or has `'games'` turned off |
| `SERVER_ERROR` | 500 | Unexpected error (logged server-side) |

## Notes

* **Coin source prefix:** Game payouts use `source = "game:<id>"` so `src/coins` applies `GAME_COINS_PER_DAY` (100/day) and prevents duplicate payouts.
* **Notices:** `turn` notices use key `game:<id>`. On `finished`, `game_over` notices go to every other human player in `online` games. Ending early clears `game:<id>` for everyone via `planForgetNotice`.
* **Bots:** Every `botMove` call receives a fresh random seed from `crypto.getRandomValues` — never the game's own `seed`.
* **Adding 8b, 8c, 8d:** Add one file in `src/games/rules/` and register it in `src/games/registry.ts`. No migration needed.
* **Checking for news:** `?after=` only answers `changed: false` while the game is still going, so the other phone finds out when somebody ends it early.
* **Double taps:** the same `number` and the same `move` from the same person is a repeat. A different `move` with that `number` is `GAME_MOVED_ON`.
