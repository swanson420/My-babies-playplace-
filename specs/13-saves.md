# 13. Arcade saves

Folder: `src/saves/`. Addresses: `/saves/`. Tables: `migrations/0013_saves.sql`.
Feature: `'arcade'`. Every address needs it unless this says otherwise.

Everybody's own game saves, so they can stop on one phone and keep going on another.

## How it works

- There are five kinds: `battery` (the game's own save), `auto` (a snapshot about once a minute), and `slot1`, `slot2`, `slot3` (snapshots they choose).
- Keep the last 5 `battery` saves, the last 2 `auto`, and 1 for each slot. Older ones are deleted when a new one goes in.
- Each save has a `number` that goes up by one, a file (`save`, `scope: 'personal'`), and `core`, which is the emulator and its version. A snapshot may not load in a different version, so the screen needs to know.
- **A newer save is never quietly replaced.** The phone sends `basedOn`, the number of the save it started from, or 0 if there wasn't one. If that isn't the newest anymore, the answer is `SAVE_CONFLICT` along with the newest save's details. The kid picks. To keep theirs, the phone sends it again with the new number.
- Nobody can see anyone else's saves, including the parent.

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

FROM ARCADE, '../arcade/index.js'. Settings type: ArcadeEnv.
- getGame(env, gameId) returns { id, title, console, isHidden } or null.
  `console` is 'snes' or 'gba'.
- canPlay(env, who, gameId) returns true or false.
```

## Addresses

`:kind` is one of the five.

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /saves/:gameId` | user, can play | | `ok`, `saves`: `id`, `kind`, `number`, `core`, `createdAt`, newest first |
| `POST /saves/:gameId/:kind` | user | save as the body, `?id=&basedOn=&core=` | `ok`, `save` |
| `GET /saves/:gameId/:saveId/file` | owner, can play | | the save |

Errors: `INVALID_SAVE` 400, `SAVE_CONFLICT` 409 with `newest`, `NOT_FOUND` 404.

## Watch out

- **Saving works even if the arcade was just turned off or the game was just hidden.** Use `requireUser` and `getGame` there, not `requireFeature` or `canPlay`. Otherwise a kid loses what they just did. Loading does check both.
- A unique rule on the person, game, kind, and `number` is what stops two phones from both winning. If the batch fails on it, that's `SAVE_CONFLICT`.
- Check `basedOn` before uploading, so most conflicts cost nothing. If the batch still fails, delete the file that was just uploaded: `planDeleteFile` in its own batch, then `deleteFileObject`.
- The new save and removing the old ones go in one batch. Remove old bytes after.
- `AppError` can't carry `newest`, so return that reply with `json(..., 409)`.
- Link to `arcade_games(id)` without `ON DELETE CASCADE`. Set `cache-control: private, no-cache` on files.
- A phone sends a save as it's being closed, and may send it again. The same `id` is a repeat, not a conflict.

## Tests

- Save on one phone, load on another, and get the same bytes.
- Two phones save from the same starting point: one works, one gets `SAVE_CONFLICT`, and nothing is lost.
- After 7 battery saves there are 5, and the storage total is right.
- Saving still works right after Arcade is turned off. Loading doesn't.
- A game with saves can't be deleted. A hidden one keeps its saves, and they're back when it is.
