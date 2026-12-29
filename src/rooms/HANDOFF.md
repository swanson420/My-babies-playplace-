# Rooms: handoff (`src/rooms`)

Personal family rooms with owned wallpapers/decorations, image or drawing posters (max 12), and sticky notes (max 200 chars). Backed by `migrations/0010_rooms.sql`. Every route requires the `'rooms'` feature switch for the caller.

## Public Exports (`src/rooms/index.ts`)

Import only from `../rooms/index.js` — never from internal files.

* **`RoomsEnv`**: `FilesEnv & SwitchesEnv & NoticesEnv & CoinsEnv & DrawingsEnv`.
* **`handleRoomsRequest(request, env)`**: Worker handler mounted under `/rooms` in `src/worker.ts`, wrapped in `serve`.
* **`roomsBackup`**: `tableBackup` list ordered `rooms`, `room_posters`, `room_notes`.

## Routes

Every route requires `requireFeature(request, env, 'rooms')`. A room can still be visited even if the room's owner has `'rooms'` turned off.

| Route | Who | Send | Status | Reply |
|---|---|---|---|---|
| `GET /rooms/:who` | user | | 200 | `ok`, `room`: `color`, `wallpaper`, `things`, `posters`, `notes` |
| `PUT /rooms/me` | user | `color`, `wallpaper`, `things` | 200 | `ok`, `room` |
| `POST /rooms/me/posters` | user | picture body + `?id=&x=&y=&size=`, or JSON `{ id, drawingId, x, y, size }` | 201 | `ok`, `poster` |
| `PATCH /rooms/me/posters/:id` | user | `x?`, `y?`, `size?` | 200 | `ok`, `poster` |
| `DELETE /rooms/me/posters/:id` | user | | 200 | `ok` |
| `GET /rooms/:who/posters/:id/picture` | user | | 200 | picture (`cache-control: private, no-cache`) |
| `POST /rooms/:who/notes` | user | `id`, `text` | 201 | `ok`, `note` |
| `DELETE /rooms/:who/notes/:id` | owner, writer, admin | | 200 | `ok` |

## Errors

| Code | Status | When |
|---|---|---|
| `INVALID_ROOM` | 400 | Bad `color`, `wallpaper`, `things`, poster fields, or note `id`/`text` (including invisible/control chars or >200 chars) |
| `INVALID_JSON` | 400 | Invalid JSON object |
| `INVALID_ID` | 400 | Malformed percent-encoding in URL path segments |
| `NOT_LOGGED_IN` | 401 | No working login was sent |
| `ACCOUNT_OFF` | 403 | Caller account is paused |
| `FEATURE_OFF` | 403 | Kid called any `/rooms` route while `'rooms'` is turned off |
| `NOT_YOUR_ITEM` | 403 | Wallpaper or decoration in `PUT /rooms/me` is not owned/free or wrong `kind` |
| `NOT_YOUR_DRAWING` | 403 | Tried to hang someone else's drawing as a poster |
| `NOT_FOUND` | 404 | Unknown room/poster/note/drawing/route, empty path segment, unshared drawing poster, or unauthorized note delete |
| `TOO_MANY` | 409 | More than 60 decorations in a room or more than 12 posters in a room |
| `SERVER_ERROR` | 500 | Unexpected error (logged server-side) |

## How it behaves

* **Default room without writing:** Uninitialized rooms return `{ color: 'sky', wallpaper: 'wall-sky', things: [], posters: [], notes: [] }` with no DB insert.
* **Single ownership lookup:** `PUT /rooms/me` checks every wallpaper and decoration with one `listOwnedItems` call and strips client-sent extra fields.
* **Drawing posters:** Hanging a drawing shares it in the same batch (`planShareDrawing`). If the drawing is later unshared, the poster is hidden from `GET /rooms/:who` and returns `404` on `/picture`. Deleting the drawing cascades and deletes the poster row (`ON DELETE CASCADE`).
* **Which kind of poster:** With `?id=` in the address, the body is the picture. Without it, the body is JSON with a `drawingId`.
* **All or nothing:** If the room is full or the id is taken, nothing in the batch saves, so the drawing isn't shared and the file isn't kept.
* **Uploaded posters:** Double-tap `id` is checked before uploading. Deleting removes the file row in the same batch (`planDeleteFile`) and then deletes R2 bytes (`deleteFileObject`).
* **Notes & notices:** Leaving a note in someone else's room sends a `note` notice with `feature: 'rooms'` and `key: "room:<ownerId>"`. Writing in your own room sends no notice.
