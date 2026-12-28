# 8b. Family games: Checkers

Build 8a first. This adds one file, `src/games/rules/checkers.ts`, one line in the list of games, and its tests. It uses `GameRules` and `rules-kit.ts` from 8a. **No new tables, addresses, or changes to the engine.** If the engine needs a change, say what and stop.

## The game

- 8 by 8, 12 pieces each, on the dark squares.
- Pieces move forward one diagonal. Kings go both ways, one square at a time.
- **If you can jump, you have to.** If there's more than one jump, any of them is fine.
- A jump that can keep going has to keep going. The whole chain is one move, so a move is a list of squares.
- Reaching the far side makes a king and ends the move.
- You lose with no pieces or no moves. 80 moves in a row with no jump and no new king is a tie.
- `easy` picks at random, but takes a winning move. `medium` looks two or three moves ahead.

## Watch out

- Looking ahead is the slow part. Test that `medium` stays under 5 ms on a busy board.

## Tests

- Jumps are forced, chains finish, and kings work in both directions.
- The tie rule happens.
