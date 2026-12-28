# 8a. Family games: the engine and Connect Four

Folder: `src/games/`. Addresses: `/games/`. Tables: `migrations/0008_games.sql`.
Feature: `'games'`. Every address needs it unless this says otherwise.

Everything the four games share, plus the first game. Checkers, Color Cards, and Battleship come next as 8b, 8c, and 8d, and only add one file each.

## How it works

**Three ways to play**
- `online`: 2 or more family members, each on their own phone.
- `bot`: one person against the computer, `easy` or `medium`.
- `local`: one phone passed around. Whoever started it moves for every seat.

An online game starts right away. Nobody has to accept.

**The rules file.** Each game is one file in `src/games/rules/` with no database, clock, or `Math.random` in it:

```ts
export interface GameRules<State, Move, View> {
  kind: string;
  minSeats: number;
  maxSeats: number;
  init(seed: number, seats: number): State;          // the seed makes all the randomness
  turn(state: State): number | null;                 // whose turn, or null when it's over
  legalMoves(state: State, seat: number): Move[];    // empty when it isn't their turn
  apply(state: State, seat: number, move: Move): State; // throws on an illegal move
  viewFor(state: State, seat: number): View;         // only what this seat may see
  result(state: State): { winners: number[] } | null;   // everyone, for a tie
  botMove(view: View, moves: Move[], level: 'easy' | 'medium', seed: number): Move;
}
```

`botMove` gets the view and not the state, so it can't cheat. **Give it a fresh random number, never the game's own seed.** With that seed it could work out the whole deck.

`apply` decides what's legal. The engine never checks a move against `legalMoves`, because Battleship can't list every way to place ships.

**A move:** check it's their turn, apply it, then let any computer players go until it's a person's turn or the game is over. Save all of it in one batch, with the notices and coins.

**Notices:** `turn` for whoever is next, key `game:<id>`. When it ends, `game_over` for everyone except whoever made the last move. Making a move puts out your own dot.

**Coins,** for `online` and `bot` only: 10 for finishing, 15 if you won, and 10 each for a tie. `source` is the game's ID. `local` pays nothing.

**Ending early:** any player can end a game that isn't finished. Nobody gets coins.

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

FROM NOTICES, '../notices/index.js'. Settings type: NoticesEnv.
- planNotice(env, { to, kind, feature, key }).statements lights a dot. `to`
  is a list of account IDs. `kind` is 'chat' | 'turn' | 'game_over' | 'board'
  | 'note' | 'broken' | 'fixed'. `feature` is a Feature, or null. `key` says
  what it's about, like 'chat:<id>'. The same key twice is still one dot.
- planReadNotice(env, accountId, key).statements puts out one person's dot.
- planForgetNotice(env, key).statements puts it out for everyone.
- All three go in your batch. Don't send a person a notice about something
  they did themselves.

FROM COINS, '../coins/index.js'. Settings type: CoinsEnv.
- planCredit(env, { accountId, amount, source }).statements goes in your
  batch. The same accountId and source never pays twice. It stops at the
  daily limit by itself.
- getEarned(env, accountId, source) returns what was really paid. Call it
  after the batch.
- getBalance(env, accountId).
- listOwnedItems(env, accountId) returns every item they can use, including
  free ones: { id, name, kind, art, hasPicture }. `kind` is 'wallpaper' or
  'decoration'.
```

## Addresses

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /games` | user | | `ok`, `games` they're in, their turn first, then the last 20 finished |
| `POST /games` | user | `id`, `kind`, `mode`, and `opponents` (account IDs) for online, `bots` (how many) and `level` for bot, or `names` for local | `ok`, `game` |
| `GET /games/:id` | player | `?after=<moveCount>` | `ok`, `changed: false`, or `ok`, `changed: true`, `game` |
| `POST /games/:id/moves` | player | `number`, `move` | `ok`, `game` |
| `POST /games/:id/end` | player | | `ok`, `game` |

`game` has `id`, `kind`, `mode`, `players`, `moveCount`, `status`, `turn`, `yourSeat`, `view`, `legalMoves`, `winners`, and `coinsEarned`. For `local`, `yourSeat` is whoever's turn it is.

Errors: `INVALID_GAME` 400, `ILLEGAL_MOVE` 400, `NOT_YOUR_TURN` 409, `GAME_MOVED_ON` 409, `GAME_OVER` 409, `PLAYER_NOT_AVAILABLE` 409 when an opponent is turned off or has games off, `NOT_FOUND` 404, also for a game you aren't in.

## Watch out

- Don't limit `kind` in the table. 8b, 8c, and 8d add kinds without a new migration.
- **Never send the state, the seed, or another seat's view.** Not in replies, notices, or errors.
- Keep the moves in their own table with the game and `number` as its key. Two taps then can't both save. The second one fails the batch, and becomes `GAME_MOVED_ON`.
- A repeat of the same move with the same `number` by the same player is a double tap. Answer `ok` with the game as it is now.
- `coinsEarned` comes from `getEarned` after the batch, because the daily limit can lower it.
- The computer gets very little time on the free plan. A computer player's whole turn should take under 5 ms.
- If a player is turned off mid-game, the others can still end it.

## Tests

Write `test/games/rules-kit.ts`, one function that tests any `GameRules`. Each game gives it the rules, one or more illegal moves, and a function that changes whatever a seat can't see. 8b, 8c, and 8d use it too:
- Computer players finish 200 games with different seeds, all within a sensible number of moves.
- The same seed and moves always give the same game.
- Everything in `legalMoves` is accepted, and the illegal moves are refused.
- Changing what's hidden from a seat never changes that seat's view.

And for the engine:
- Kid 1 and Kid 2 finish a game on different phones, and both get paid once.
- Two moves sent at the same moment save one.
- A `local` game pays nobody, and ending early pays nobody.
- Kid 3 can't see or move in it.
- Connect Four wins across, down, and both diagonals, and a full board is a tie.
