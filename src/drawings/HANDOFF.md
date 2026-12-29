# Drawings and stickers: handoff (`src/drawings`)

A personal drawing pad (R2-backed images with optional family sharing) and a private sticker book (`sticker_pages`). Backed by `migrations/0009_drawings.sql`. Every route requires the `'drawings'` feature switch.

## Public Exports (`src/drawings/index.ts`)

Import only from `../drawings/index.js` — never from internal files.

* **`DrawingsEnv`**: `FilesEnv & SwitchesEnv` (no extra bindings required).
* **`getDrawing(env, drawingId)`**: Returns `{ id, accountId, title, isShared }` or `null`.
* **`planShareDrawing(env, drawingId)`**: Returns `{ statements }` to mark the drawing shared (`is_shared = 1`) in a caller's `env.DB.batch([...])`.
* **`respondWithDrawing(request, env, drawingId)`**: Sends the drawing picture with `cache-control: private, no-cache`. Does **not** check who is asking—callers must authorize first.
* **`handleDrawingsRequest(request, env)`**: Worker handler mounted under `/drawings` in `src/worker.ts`, wrapped in `serve`.
* **`drawingsBackup`**: `tableBackup` list for `drawings` and `sticker_pages` (both marked `isPrivate: true`).

## Routes

Every route requires `requireFeature(request, env, 'drawings')`.

| Route | Who | Send | Status | Reply |
|---|---|---|---|---|
| `GET /drawings` | user | | 200 | `ok`, `drawings` (caller's own) |
| `GET /drawings/shared` | user | | 200 | `ok`, `drawings` (everyone's shared drawings) |
| `POST /drawings` | user | picture body, `?id=&title=` | 201 | `ok`, `drawing` |
| `PUT /drawings/:id/picture` | owner | picture body | 200 | `ok`, `drawing` |
| `PATCH /drawings/:id` | owner | `title?`, `isShared?` | 200 | `ok`, `drawing` |
| `DELETE /drawings/:id` | owner | | 200 | `ok` |
| `GET /drawings/:id/picture` | owner, or anyone if shared | | 200 | picture (`cache-control: private, no-cache`) |
| `GET /drawings/pages` | user | | 200 | `ok`, `pages` (caller's own) |
| `PUT /drawings/pages/:id` | owner | `title`, `stickers` | 200 | `ok`, `page` (creates if new) |
| `DELETE /drawings/pages/:id` | owner | | 200 | `ok` |

## Errors

| Code | Status | When |
|---|---|---|
| `INVALID_DRAWING` | 400 | Bad drawing `id` (including reserved `pages`/`shared`), bad `title` (blank, >80 chars, or invisible/control chars), or non-boolean `isShared` |
| `INVALID_PAGE` | 400 | Bad page `id`, bad `title`, `stickers` not an array or >100 items, or invalid sticker entry (`sticker`, `x`, `y`, positive `size`, `rotation`) |
| `INVALID_JSON` | 400 | Invalid JSON object on `PATCH /drawings/:id` or `PUT /drawings/pages/:id` |
| `INVALID_ID` | 400 | Malformed percent-encoding in URL path segments |
| `NOT_LOGGED_IN` | 401 | No working login was sent |
| `ACCOUNT_OFF` | 403 | Caller account is paused |
| `FEATURE_OFF` | 403 | Kid called any `/drawings` route while `'drawings'` is turned off |
| `NOT_FOUND` | 404 | Unknown drawing/page/route, empty path segment, or item owned by someone else (including admin viewing an unshared drawing) |
| `SERVER_ERROR` | 500 | Unexpected error (logged server-side) |

## How it behaves

* **Strict owner-only privacy:** Neither other kids **nor the parent (`admin`)** can see an unshared drawing or another person's sticker page (`404 NOT_FOUND`).
* **Reserved words:** `pages` and `shared` are rejected as drawing IDs (`INVALID_DRAWING` 400).
* **Atomic picture replacement:** `PUT /drawings/:id/picture` uploads the new pending file first (a failed upload leaves the old picture intact), then batches the drawing's update, `planCommitFile` for the new one, and `planDeleteFile` for the old one, then removes the old R2 object. If another phone saves or deletes it at the same moment, it looks again, so no picture is left behind.
* **Cache header:** All picture responses force `cache-control: private, no-cache`.
* **Delete independence:** Deleting a drawing always succeeds without checking Rooms or Board.
