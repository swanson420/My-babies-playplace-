# Decisions

Settled 29 December 2026. Where this differs from `PLAN.md` or a file in `specs/`, this wins.

## Home: the street

- There is no bottom bar. Home is a street, and every feature is a building you tap.
- Buildings: My Room, Chat, Family Board, Games, Arcade, Music, Drawing, Journal.
- Stickers are inside My Room.
- "Something broke" and "Parent stuff" are buttons at the bottom of the street. Only the parent sees "Parent stuff".
- A feature that is switched off for someone has its building hidden, with trees there instead.
- This replaces `PLAN.md` rule 9 (bottom bar). The other ease-of-use rules still apply.

## People

- One admin, the parent. Everyone else is a regular login (`kid` in the code, so feature switches apply).
- 5 accounts at most.

## Behavior

- **Saving:** last save wins, drawings included. No new warnings. Journals and arcade saves keep the "changed on another phone" warnings they already have.
- **Journals:** no extra PIN.
- **Coins:** unchanged.
- **Backups:** call unshared drawings "private on the site", and promise no more than that.
- **No signal:** keep what was typed or drawn on the phone and offer "Try again".
- **Empty shelves:** where there are no songs or games yet, show "Ask your grown-up".
- **Feature switched off mid-use:** off means off, right away. Show "That's closed right now" and keep anything typed or drawn on the phone.

## Done tests for every screen batch

- Every screen has a loading, empty, error and switched-off state.
- Losing signal while sending never loses or duplicates what someone made.
- After "Switch person", nothing from the previous person is visible, including by pressing Back.
- The youngest can find My Room, the stickers and Drawing without help.

## Back-end changes: listed, not built

### A. Say who ended a game

- **Now:** any player can end it. The game records no one, and the other player's dot is cleared.
- **Change:** record who ended it, send that with the game, and give the other online players a dot.
- **Needs:** a new migration.
- **Done when:** Kid 2 sees "ended by Kid 1" after Kid 1 ends their game. Nobody gets coins.

### B. Parent can remove family chat messages for everyone

- **Now:** deleting hides a message only for the person who deleted it.
- **Change:** the parent gets "remove for everyone" in the family chat only. Private chats stay closed to the parent. A kid's delete works as before.
- **Watch:** phones already showing the message must be told to drop it. `specs/06-chat.md` says the parent gets nothing extra in chat, so update it.
- **Done when:** the message disappears from every phone and from the chat list preview, a kid is refused, and private chats behave as before.

### C. Mood-only journal entries

- **Now:** an entry with no text is refused.
- **Change:** accept text, a mood, or both.
- **Done when:** a mood alone saves and reopens, and an entry with neither is still refused.

## Choices

The word in `code` is what gets saved.

**Avatars:** 🦊 `fox`, 🦉 `owl`, 🐼 `panda`, 🦁 `lion`, 🐲 `dragon`, 🦄 `unicorn`, 🚀 `rocket`, ⭐ `star`, 🐱 `cat`, 🐻 `bear`, 🐸 `frog`

**Colors:** `blue`, `red`, `yellow`, `green`, `teal`, `purple`, `pink`, `orange`

**Stickers:** ⭐ Star, ❤️ Heart, 🌈 Rainbow, ☀️ Sun, 🌙 Moon, 🌸 Flower, 🐶 Puppy, 🐱 Kitten, 🦋 Butterfly, 🦖 Dinosaur, 🚗 Car, 🍕 Pizza

**Reactions (chat and board):** 👍 ❤️ 😂 😮 😢 🎉
