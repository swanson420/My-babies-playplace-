# 14. Music

Folder: `src/music/`. Addresses: `/music/`. Tables: `migrations/0014_music.sql`.
Feature: `'music'`. Every address needs it unless this says otherwise.

Everybody's own songs, plus a family library.

## How it works

- **Only the parent adds songs,** to the family library or to any one person's own.
- A kid sees the family library and their own songs. Never another kid's. The parent sees all of them.
- A song has a title, an artist if there is one, and the file (`song`). Family songs are `scope: 'family'`. Someone's own are `scope: 'personal'` with them as the owner.
- Kids make their own playlists and favorites from songs they can see. 200 songs at most in a playlist.
- Deleting a song takes it out of every playlist and favorite.
- There's no limit on how many songs. The 8 GB stop covers it.

## What you can use

Besides what is on the project card:

```
FROM SWITCHES, '../switches/index.js'. Settings type: SwitchesEnv.
- Feature is 'chat' | 'board' | 'games' | 'arcade' | 'music' | 'drawings' |
  'rooms' | 'journals'. FEATURES is the list of them.
- requireFeature(request, env, feature) returns who, like requireUser. It
  stops a kid with FEATURE_OFF (403). The parent always passes.
- listFeatures(env, accountId) returns { chat: true, board: false, ... }.
- whoHasFeature(env, feature) returns the IDs of everyone who is active and
  has it on. The parent is always in it.
```

## Addresses

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /music/songs` | user | | `ok`, `songs`: `id`, `title`, `artist`, `ownerId` (null for family), `isFavorite` |
| `POST /music/songs` | admin | song as the body, `?id=&title=&artist=&ownerId=&fileName=` | `ok`, `song` |
| `PATCH /music/songs/:id` | admin | `title?`, `artist?` | `ok`, `song` |
| `DELETE /music/songs/:id` | admin | | `ok` |
| `GET /music/songs/:id/audio` | can see it | | the song |
| `PUT /music/songs/:id/favorite` | can see it | `isFavorite` | `ok` |
| `GET /music/playlists` | user | | `ok`, `playlists`, their own, each with `songIds` in order |
| `PUT /music/playlists/:id` | owner | `name`, `songIds` | `ok`, `playlist`. Makes it if it's new |
| `DELETE /music/playlists/:id` | owner | | `ok` |

Errors: `INVALID_SONG` 400, `INVALID_PLAYLIST` 400, `NOT_FOUND` 404, also for a song they can't see.

## Watch out

- `getFileResponse` already handles skipping around in a song. Return it as it is, or seeking breaks on iPhones.
- Save a playlist as a whole, in one batch.
- D1 allows 100 `?` in one statement. Check a long list of songs in groups, or load the ones they can see and compare.
- Playlist songs and favorites use `ON DELETE CASCADE` for the song.
- No real songs in the repo. Use made-up bytes that start with `ID3`.

## Tests

- Kid 1 can't list, play, favorite, or add Kid 2's song to a playlist.
- Asking for part of a song gets a 206 with just that part.
- Deleting a song leaves the playlist and the order of the rest.
- A kid can't add, rename, or delete a song.
