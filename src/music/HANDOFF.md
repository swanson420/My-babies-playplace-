# Music: handoff (`src/music`)

Family music library (`scope: 'family'`) and per-person songs (`scope: 'personal'`), plus favorites and playlists (up to 200 songs). Backed by `migrations/0014_music.sql`.

## Public Exports (`src/music/index.ts`)

* **`MusicEnv`**: `FilesEnv & SwitchesEnv`.
* **`handleMusicRequest(request, env)`**: Worker handler mounted under `/music` in `src/worker.ts`, wrapped in `serve`.
* **`musicBackup`**: `tableBackup` list ordered `music_songs`, `music_favorites`, `music_playlists`, `music_playlist_songs`.

## Routes

| Route | Who | Send | Status | Reply |
|---|---|---|---|---|
| `GET /music/songs` | `requireFeature('music')` | | 200 | `ok`, `songs` (`id`, `title`, `artist`, `ownerId`, `isFavorite`) |
| `POST /music/songs` | admin | song body + `?id=&title=&artist=&ownerId=&fileName=` | 201 | `ok`, `song` |
| `PATCH /music/songs/:id` | admin | `title?`, `artist?` | 200 | `ok`, `song` |
| `DELETE /music/songs/:id` | admin | | 200 | `ok` |
| `GET /music/songs/:id/audio` | can see (`requireFeature('music')`) | | 200 / 206 | song stream (returned directly from `getFileResponse`) |
| `PUT /music/songs/:id/favorite` | can see (`requireFeature('music')`) | `{ isFavorite }` | 200 | `ok` |
| `GET /music/playlists` | `requireFeature('music')` | | 200 | `ok`, `playlists` (`id`, `name`, `songIds`) |
| `PUT /music/playlists/:id` | owner (`requireFeature('music')`) | `{ name, songIds }` | 200 | `ok`, `playlist` |
| `DELETE /music/playlists/:id` | owner (`requireFeature('music')`) | | 200 | `ok` |

## Errors

| Code | Status | When |
|---|---|---|
| `INVALID_SONG` | 400 | Bad `id`, `title`, `artist`, `ownerId`, `fileName`, or non-boolean `isFavorite` |
| `INVALID_PLAYLIST` | 400 | Bad `id`, `name`, `songIds` not an array, or >200 songs |
| `INVALID_JSON` | 400 | Invalid JSON object |
| `INVALID_ID` | 400 | Malformed percent-encoding in URL path segments |
| `NOT_LOGGED_IN` | 401 | No working login was sent |
| `ACCOUNT_OFF` | 403 | Caller account is paused |
| `ADMIN_ONLY` | 403 | Kid tried to add, edit, or delete a song |
| `FEATURE_OFF` | 403 | Kid called a route while `'music'` is turned off |
| `NOT_FOUND` | 404 | Unknown song/playlist/route, empty segment, or another kid's song/playlist |
| `SERVER_ERROR` | 500 | Unexpected error (logged server-side) |

## How it behaves

* **Seeking intact:** `GET /music/songs/:id/audio` returns `getFileResponse` untouched so HTTP `206` seeking works on iPhones.
* **Playlist validation:** Loads all songs visible to the caller in one query instead of using >100 `?` placeholders.
* **Cascading cleanup:** Deleting a song removes it from all playlists and favorites while preserving the relative order of remaining songs.
