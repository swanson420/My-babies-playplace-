# 8c. Family games: Color Cards (Uno-style)

Build 8a first. This adds one file, `src/games/rules/color_cards.ts`, one line in the list of games, and its tests. It uses `GameRules` and `rules-kit.ts` from 8a. **No new tables, addresses, or changes to the engine.** If the engine needs a change, say what and stop.

Don't call it Uno anywhere, since that's a real brand. The kind is `color_cards`.

## The game

- 2 to 4 players, 7 cards each.
- Four colors. Each has one 0, two each of 1 to 9, two Skips, two Reverses, and two Draw Twos. Plus 4 Wilds and 4 Wild Draw Fours. That's 108.
- Match the color, the number, or the kind. A Wild goes on anything, and whoever plays it picks the color.
- Can't play? Draw one. If it fits, you may play it or keep it. Then your turn is over.
- Draw Two and Wild Draw Four: the next player draws and misses their turn. They don't stack, and a Wild Draw Four can always be played.
- With 2 players, Reverse works like Skip.
- The first card turned up is always a number.
- When the deck runs out, shuffle the played cards into a new one and leave the top card. If there's still nothing to draw, the turn just passes.
- First one out of cards wins. There's no scoring.
- Skip the "say it when you have one card" rule. The screen can do that part.
- `easy` plays any card that fits. `medium` saves its Wilds and gets rid of the color it has most of.

## Watch out

- A view has your own cards, how many cards everyone else has, the top card, the color, and the direction. Never the deck, its order, or anyone else's cards.
- "I drew a card" is shown to the others without saying which one.

## Tests

- The cards always add up to 108.
- Skip, Reverse, both draws, running out of deck, and 2-player Reverse.
- No view ever has another player's cards or the deck in it.
