# Family board: handoff (`src/board`)

Shared family posts with text (up to 1,000 chars), optional family photo or shared drawing, single-emoji-per-person reactions, and a global `rev` counter. Backed by `migrations/0011_board.sql`. Every route requires the `'board'` feature switch.

## Public Exports (`src/board/index.ts`)

Import only from `../board/index.js` — never from internal files.

* **`BoardEnv`**: `FilesEnv & SwitchesEnv & NoticesEnv & DrawingsEnv`.
* **`handleBoardRequest(request, env)`**: Worker handler mounted under `/board` in `src/worker.ts`, wrapped in `serve`.
* **`boardBackup`**: `tableBackup` list ordered `board_state`, `board_posts`, `board_reactions`.

## Routes

Every route requires `requireFeature(request, env, 'board')`.

| Route | Who | Send | Status | Reply |
|---|---|---|---|---|
| `GET /board` | user | `?rev=` or `?before=` | 200 | `ok`, `changed: false`, or `ok`, `changed: true`, `posts` (up to 30, newest first), `rev` |
| `POST /board` | user | photo body + `?id=&text=`, or JSON `{ id, text, drawingId? }` | 201 | `ok`, `post` |
| `DELETE /board/:id` | writer, admin | | 200 | `ok` |
| `PUT /board/:id/reaction` | user | `{ emoji }` or `{ emoji: null }` | 200 | `ok`, `post` |
| `GET /board/:id/picture` | user | | 200 | photo or drawing (`cache-control: private, no-cache`) |
| `POST /board/read` | user | | 200 | `ok` |

## Errors

| Code | Status | When |
|---|---|---|
| `INVALID_POST` | 400 | Bad `id` (including reserved `read`), missing text/photo/drawing, text over 1,000 characters (an emoji counts as one) or with hidden characters (new lines are fine), or bad `before` cursor |
| `INVALID_REACTION` | 400 | `emoji` not a visible string with no spaces (1 to 32 long) or `null` |
| `INVALID_JSON` | 400 | Invalid JSON object |
| `INVALID_ID` | 400 | Malformed percent-encoding in URL path segments |
| `NOT_LOGGED_IN` | 401 | No working login was sent |
| `ACCOUNT_OFF` | 403 | Caller account is paused |
| `FEATURE_OFF` | 403 | Kid called any `/board` route while `'board'` is turned off |
| `NOT_YOUR_DRAWING` | 403 | Tried to post someone else's drawing |
| `NOT_FOUND` | 404 | Unknown post/drawing/picture/route, empty path segment, or unauthorized delete |
| `SERVER_ERROR` | 500 | Unexpected error (logged server-side) |

## How it behaves

* **Which kind of post:** `POST /board` with `?id=` in the address is a photo. Without it, the body is JSON.
* **Double taps:** the same `id` from the same person answers with the saved post. Only one photo is kept.
* **Global revision (`rev`):** Posting, deleting, and reacting all bump `board_state.rev` in the same batch. Matching `?rev=` returns `{ ok: true, changed: false }` without loading posts.
* **Deleted/unshared drawings:** `board_posts.drawing_id` uses `ON DELETE SET NULL`. `had_drawing = 1` distinguishes a post whose drawing was deleted or unshared (`pictureGone: true`) from a text-only post (`pictureGone: false`).
* **Family photos:** Uploaded with `scope: 'family'`. Deleting the post deletes its file row and R2 bytes.
* **Notices:** A new post sends a `board` notice (`feature: 'board'`, `key: 'board'`) to everyone in `whoHasFeature(env, 'board')` except the author. One dot no matter how many posts.
