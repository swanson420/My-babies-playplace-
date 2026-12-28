# 8d. Family games: Battleship

Build 8a first. This adds one file, `src/games/rules/battleship.ts`, one line in the list of games, and its tests. It uses `GameRules` and `rules-kit.ts` from 8a. **No new tables, addresses, or changes to the engine.** If the engine needs a change, say what and stop.

## The game

- 2 players, a 10 by 10 board, ships of 5, 4, 3, 3, and 2.
- First, each player places their ships. A move is either `{ place: [...] }` with all five ships, or `{ shoot: [x, y] }`.
- Seat 1 places, then seat 2, then they take turns shooting. One shot each turn, hit or miss.
- Ships go across or down, stay on the board, and don't overlap. Touching is fine.
- The shooter sees hit or miss, and which ship when one sinks.
- Sinking all five wins.
- `easy` shoots at random. `medium` shoots around a hit until the ship sinks. Neither shoots the same spot twice.

There are too many ways to place ships to list. While placing, `legalMoves` gives one ready-made random layout, for a "place them for me" button, and `apply` accepts any legal layout. The layout comes from the state's seed, so asking twice gives the same one.

## Watch out

- **The other player's ships are never in your view,** not even hidden in a field the screen ignores. Only your shots, their results, and ships you sank.
- In a `local` game, the screen covers up between turns. The view still only shows the seat whose turn it is.

## Tests

- Ships that overlap, hang off the board, or are the wrong size are refused.
- Moving the other player's ships around, where you haven't shot, changes nothing in your view.
- Shooting the same spot twice is refused.
