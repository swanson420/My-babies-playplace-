# 12. Arcade library

Folder: `src/arcade/`. Addresses: `/arcade/`. Tables: `migrations/0012_arcade.sql`.
Feature: `'arcade'`. Every address needs it unless this says otherwise.

The shelf of SNES and Game Boy Advance games. Saves are the next module.

## How it works

- Only the parent adds games: a title, the console, the game file (`game`), and a cover picture if there is one (`image`). Both are `scope: 'family'`.
- `.sfc` and `.smc` are SNES. `.gba` is GBA. The console has to match the file.
- The parent can hide a game from everyone, or only from certain kids. New games show for everyone.
- Each person has their own favorites and recently played.
- **Hiding a game never touches anyone's saves.** A game with saves can't be deleted, only hidden.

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

## What it must give other modules

Use these exact names. Later modules are already written around them.

```
FROM ARCADE, '../arcade/index.js'. Settings type: ArcadeEnv.
- getGame(env, gameId) returns { id, title, console, isHidden } or null.
  `console` is 'snes' or 'gba'.
- canPlay(env, who, gameId) returns true or false.
```

## Addresses

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /arcade/games` | user | | `ok`, `games`: `id`, `title`, `console`, `hasCover`, `isFavorite`, `lastPlayedAt`. The parent also gets `isHidden`, `hiddenFrom`, `sizeBytes` |
| `POST /arcade/games` | admin | game as the body, `?id=&title=&console=&fileName=` | `ok`, `game` |
| `PUT /arcade/games/:id/cover` | admin | picture as the body | `ok`, `game` |
| `PATCH /arcade/games/:id` | admin | `title?`, `isHidden?`, `hiddenFrom?` | `ok`, `game` |
| `DELETE /arcade/games/:id` | admin | | `ok` |
| `GET /arcade/games/:id/file` | can play | | the game |
| `GET /arcade/games/:id/cover` | can play | | the cover |
| `PUT /arcade/games/:id/favorite` | can play | `isFavorite` | `ok` |
| `POST /arcade/games/:id/played` | can play | | `ok` |

Errors: `INVALID_GAME` 400, `GAME_HAS_SAVES` 409, `NOT_FOUND` 404, also for a game hidden from that kid.

## Watch out

- `canPlay` is true only if the game isn't hidden from everyone or from that person. The parent can always play. It doesn't check the feature switch, because `requireFeature` does.
- Arcade saves will link to `arcade_games(id)` without `ON DELETE CASCADE`. A foreign key error when deleting a game means it has saves. Favorites and recently played do use CASCADE.
- A game's ID never changes, even when it's renamed.
- Use made-up bytes in tests. No real games in the repo.

## Tests

- A game hidden from Kid 1 is missing from their list, and its file, cover, and favorite addresses are all `NOT_FOUND`. Kid 2 still has it.
- Deleting a game removes its file and cover from the storage total.
- A `.gba` file sent as SNES is refused.
- With Arcade off, the game file can't be downloaded.
