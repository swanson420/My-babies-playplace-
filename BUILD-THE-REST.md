# The rest of the site, start to finish

Steps 1 to 13 are built. This is how they were asked for. What's left is in `FINISH-SPEC.md`, and where the two disagree, that one is right. Step 14, going online, is still the plan.

## For the parent

Do one step at a time, in order:

1. Give the builder this file and say which step to build.
2. Open what they made on your phone. It works by itself, with pretend people.
3. Bring it to Claude. Claude tries it on the real back end and puts it on the street.

| Step | What | |
|---|---|---|
| 1 | Chat | |
| 2 | Family Board | |
| 3 | Drawing | |
| 4 | My Room, with the shop and stickers | **Let the kids try it after this one** |
| 5 | Journal | |
| 6 | Games: the lobby and Connect Four | |
| 7 | Checkers and Color Cards | |
| 8 | Battleship | |
| 9 | Music | |
| 10 | Arcade | Try the emulator on the kids' phones first |
| 11 | Something broke, and Parent stuff | |
| 12 | First day setup | |
| 13 | Backup | For a computer, not a phone |
| 14 | Going online | Claude does this one, when you say so |

---

# For every builder

## Who it's for

One parent and three kids, ages 6, 8 and 11, on phones. The 6 year old can't read much. The 11 year old can't think it's a baby site.

**Fun comes first.** The street is a neighborhood at night with neon signs. Each building should feel like walking inside that place, not like a form or an app menu. Draw with CSS and SVG.

## What to make

**One HTML file that works by itself**, for one building. Start from the page at the bottom of this file. No libraries, no internet.

- Put the whole building in the `building` script, as `PLACE`. Its CSS goes in there too, added inside `box`, with every rule starting with `#place-<id>` so it can't change the street.
- Put pretend answers in the pretend script, shaped exactly like the ones shown in your step. Make them remember changes while the page is open.
- Add a small Test button with: no internet, slow internet, nothing there yet, lots of stuff, and this feature turned off.
- Don't rebuild the street, the login, or another building.

`street` gives you:

| Use | For |
|---|---|
| `street.me`, `street.people` | Who's logged in, and everybody's name, picture and color. Paused people are in the list too, because old messages still need a name. |
| `street.features` | What's turned on for this person |
| `await street.ask("POST", "/chat/family/messages", { id, text })` | Talking to the server. Gives `{ status, body }`. Throws if there's no internet. |
| `await street.send("POST", "/drawings?id=...&title=...", blob)` | Sending a file. The file is the whole body, never a form. |
| `street.link("/drawings/d1/picture")` | An address for `<img>` or `<audio>` |
| `street.newId()` | A new `id` |
| `street.face("fox")` | The emoji for somebody's picture |
| `street.keep(name, value)`, `street.kept(name)` | Keeping something on this phone for this person |
| `street.deeper(onBack)`, `street.back()` | Every screen deeper than the first one, so the phone's back button works |

## How the server talks

- It worked: `{ "ok": true, ... }`. It didn't: `{ "ok": false, "code": "NOT_FOUND", "message": "..." }`. Decide by `code`. Show the `message`; it's already written for kids.
- Times are milliseconds.
- **You make the `id` when you create something.** If it fails, send it again with the **same `id`**, and it won't be saved twice.
- `FEATURE_OFF`: say "That's closed right now" and go back to the street. Keep what they typed or drew on the phone.
- `NOT_LOGGED_IN` and `ACCOUNT_OFF`: the street handles these. Just stop.
- The server decides who won, what's allowed and how many coins. Never work those out on the phone.

## True for every screen

These are from the plan and your decisions, not new ones.

- Works with one hand at 360 px wide, with no sideways scrolling. Buttons are at least 48 px and text at least 16 px.
- Every button has a picture and a word. Tap to pick, tap to place. Dragging is never needed.
- Things save by themselves. Back never loses anything. Deleting asks first.
- It has something to show while loading, when it's empty, when it's broken (with Try again), and when it's turned off.
- **No signal:** what they made stays on the phone, with a Try again button.
- Checking for new stuff only happens while the screen is showing. `close()` stops everything.
- Names, messages and titles can have anything in them. Show them as text, never as HTML.
- Pictures from a phone are huge. Shrink them to 1600 px at most and send a JPEG. The limit is 5 MB.

**Reactions:** 👍 ❤️ 😂 😮 😢 🎉

---
# Step 1: Chat

**Inside a glowing red phone booth.** `id: "chat"`

**First screen:** the family chat on top, then one row for each other person who isn't paused, with their picture, name, last message, and a dot if it's new. A private chat that isn't started yet still shows. Tapping it starts it.

**A chat:** bubbles in each person's color, with their picture. Newest at the bottom. A box to type in and a big send button. The 6 year old can send just an emoji from a row of big ones. Hold or tap a message to react, or to delete it.

| Do | Ask | Get back |
|---|---|---|
| List | `GET /chat` | `chats: [{ id: "family", with: null, lastMessage }, { id: "dm_...", with: "kid2", lastMessage }]`. `lastMessage` is a message or `null`. |
| Start or open a private one | `POST /chat/with/kid2` | `chat`, same shape. Safe to do twice. |
| Newest 50 | `GET /chat/:id/messages` | `messages` (oldest first), `rev` |
| Anything new | `GET /chat/:id/messages?after=<rev>` | Only new **and changed** messages, and a new `rev`. If you already have that `id`, replace it. |
| Older | `GET /chat/:id/messages?before=<oldest message's id>` | Up to 50 older ones |
| Send | `POST /chat/:id/messages` `{ id, text }` | `message`. Up to 1,000 characters. |
| React | `PUT /chat/:id/messages/:messageId/reaction` `{ emoji }`, or `{ emoji: null }` to take it off | `message` |
| Delete | `DELETE /chat/:id/messages/:messageId` | |
| Clear the dot | `POST /chat/:id/read` | Do it when they open the chat, and when something new shows up while it's open |
| Which ones are new | `GET /notices` | `notices: [{ key: "chat:<chat id>", kind: "chat" }]` |

```json
{ "id": "m1", "chatId": "family", "senderId": "kid1", "text": "hi", "createdAt": 1798640580927, "rev": 2, "reactions": { "kid2": "👍" } }
```

- Check for new ones every 4 seconds.
- **Deleting only hides it for you.** Say "This hides it for you. Everybody else can still see it."
- The parent can't see the kids' private chats. The list just won't have them.
- `CANNOT_CHAT` means that person is paused or has chat off. Old messages can still be read.
- If they're scrolled up reading, don't yank them to the bottom. Show "New message" instead.

**Done when:** two phones can talk within about 5 seconds; losing signal while sending shows the message as not sent, and Try again sends it once; a reaction shows up on the other phone; what you typed is still there after going back.

---

# Step 2: Family Board

**A big cork board under a street lamp, with notes and photos pinned on it.** `id: "board"`

**One screen:** posts, newest first, with who, when, words, picture and reactions. A big "Pin something" button: write something, add a photo, or pick one of your drawings.

| Do | Ask | Get back |
|---|---|---|
| Look | `GET /board?rev=<last rev>` | `changed: false`, or `changed: true, posts, rev` with the newest 30 |
| Older | `GET /board?before=<oldest post's createdAt>` | More `posts` |
| Words, or a drawing | `POST /board` `{ id, text, drawingId? }` | `post` |
| Photo | send `POST /board?id=&text=` with the picture | `post` |
| React | `PUT /board/:id/reaction` `{ emoji }` or `{ emoji: null }` | `post` |
| Delete | `DELETE /board/:id` | Your own, or any if you're the parent. Gone for everybody. |
| Picture | link `/board/:id/picture` | |
| Clear the dot | `POST /board/read` | When they open the board |

```json
{ "id": "b1", "accountId": "kid1", "text": "hi", "hasPicture": true, "pictureGone": false, "drawingId": null,
  "reactions": [{ "accountId": "kid2", "emoji": "👍" }], "createdAt": 1798640602134 }
```

- **Reactions are a list here.** In Chat they're not.
- `pictureGone: true` means the drawing was deleted or unshared. Show an empty frame.
- Up to 1,000 characters. A photo or drawing doesn't need words.
- **Pinning a drawing shares it with the family.** Say so before it's pinned.
- To pick a drawing, use `GET /drawings`. Leave that choice out if `street.features.drawings` is off.
- Check every 8 seconds.

**Done when:** a photo from a phone's camera shows up on another phone within 10 seconds; a deleted post goes away on both; a full board scrolls smoothly.

---

# Step 3: Drawing

**An art stand with paint everywhere.** `id: "drawings"`

**First screen:** your drawings as pictures on a string, a big "New drawing" button, and a second tab, "Everybody's", with the ones the family shared.

**Drawing:** the paper fills the screen. Big colors, 3 brush sizes, eraser, fill, undo and redo (at least 20), and start over (asks first). One finger draws. The page must not scroll or zoom while drawing.

| Do | Ask | Get back |
|---|---|---|
| Yours | `GET /drawings` | `drawings` |
| Everybody's | `GET /drawings/shared` | `drawings` |
| Save a new one | send `POST /drawings?id=&title=` with a PNG | `drawing` |
| Save over it | send `PUT /drawings/:id/picture` with a PNG | `drawing` |
| Rename or share | `PATCH /drawings/:id` `{ title?, isShared? }` | `drawing` |
| Delete | `DELETE /drawings/:id` | |
| Picture | link `/drawings/:id/picture` | Add `?v=<updatedAt>` so an old copy doesn't show |

```json
{ "id": "d1", "accountId": "kid1", "title": "Cat", "isShared": false, "createdAt": 1798640602111, "updatedAt": 1798640602111 }
```

- It saves by itself a few seconds after they stop, and when they leave. Keep a copy on the phone after every stroke, so a dead battery doesn't lose it.
- It needs a title, up to 80 characters. Start with something like "Drawing 3", so nobody has to type.
- New drawings are private. Say "private on the site", and nothing stronger. Even the parent can't see them there.
- Unsharing takes it down from rooms and the board.
- Last save wins if it's open on two phones.
- Only offer editing for your own.

**Done when:** drawing keeps up with a fast finger; undo works 20 times; closing the page in the middle doesn't lose it; an unshared drawing never shows on somebody else's phone.

---

# Step 4: My Room

**The inside of your own house.** `id: "rooms"`

**Your room:** the wall and floor, with your stuff, posters and sticky notes. Big buttons: Decorate, Shop, Stickers, Visit.

**Decorate:** tap something you own, then tap where it goes. Tap something in the room to move it, make it bigger or smaller, bring it to the front, or put it away. Change the wall and the color. Hang a poster from a photo or one of your drawings.

**Shop:** everything for sale, the price, and your coins. Buying asks first.

**Stickers:** your sticker book. Pick a page, tap a sticker, tap where it goes. Turn it, resize it, or peel it off.

**Visit:** everybody's houses. You can look around and leave a sticky note, but not move anything.

**My picture:** change your own picture and color.

| Do | Ask | Get back |
|---|---|---|
| Any room | `GET /rooms/<person's id>` | `room`. **For your own, use your own id. `GET /rooms/me` doesn't work.** |
| Save your room | `PUT /rooms/me` `{ color, wallpaper, things }` | `room`. Send all of it every time. |
| Poster from a photo | send `POST /rooms/me/posters?id=&x=&y=&size=` | `poster` |
| Poster from a drawing | `POST /rooms/me/posters` `{ id, drawingId, x, y, size }` | `poster`. This shares the drawing, so say so first. |
| Move a poster | `PATCH /rooms/me/posters/:id` `{ x?, y?, size? }` | `poster` |
| Take one down | `DELETE /rooms/me/posters/:id` | |
| Poster picture | link `/rooms/<person's id>/posters/:id/picture` | |
| Leave a note | `POST /rooms/<person's id>/notes` `{ id, text }` | `note`. Up to 200 characters. |
| Remove a note | `DELETE /rooms/<person's id>/notes/:id` | The room's owner, whoever wrote it, or the parent |
| Clear your dot | `POST /notices/read` `{ "key": "room:<your id>" }` | When you open your own room |
| Shop | `GET /coins/items` | `items` |
| Buy | `POST /coins/items/:id/buy` | `balance`, `item` |
| Item picture | link `/coins/items/:id/picture` | Only when `hasPicture` is true |
| Your coins | `GET /coins/me` | `balance`, `earnedToday`, `mostPerDay` |
| Sticker pages | `GET /drawings/pages` | `pages` |
| Save a page | `PUT /drawings/pages/:id` `{ title, stickers }` | `page` |
| Delete a page | `DELETE /drawings/pages/:id` | |
| Your picture or color | `PATCH /accounts/me` `{ avatar?, color? }` | `account` |

```json
{ "color": "blue", "wallpaper": "wall-sky",
  "things":  [{ "itemId": "dec-rug", "x": 0.5, "y": 0.5, "size": 1, "order": 0 }],
  "posters": [{ "id": "po1", "kind": "image", "drawingId": null, "x": 0.5, "y": 0.5, "size": 1, "createdAt": 1798640602116 }],
  "notes":   [{ "id": "n1", "roomOwnerId": "kid1", "authorId": "kid2", "text": "hey", "createdAt": 1798640580943 }] }
```
```json
{ "id": "wall-space", "name": "Night Galaxy", "kind": "wallpaper", "art": "wall-space", "hasPicture": false, "price": 50, "isForSale": true, "isOwned": false }
```
```json
{ "id": "pg1", "accountId": "kid1", "title": "My page", "stickers": [{ "sticker": "star", "x": 0.5, "y": 0.5, "size": 1, "rotation": 0 }], "createdAt": 0, "updatedAt": 0 }
```

- `x` and `y` go from 0 to 1 across the room or page, so it looks the same on every phone. `size` 1 is normal. A higher `order` is in front.
- **Draw these 15.** `art` says which. Walls: `wall-sky`, `wall-meadow`, `wall-stripes`, `wall-ocean`, `wall-space`, `wall-castle`. Things: `dec-plant`, `dec-poster` (a star poster), `dec-rug`, `dec-lamp` (a paper lantern), `dec-bookshelf`, `dec-telescope`, `dec-lights`, `dec-shelf`, `dec-tv`. If you don't know the `art`, show a plain box with the name.
- **The kids asked for the last three:**
  - `dec-lights`: a string of little lights in different colors that twinkle slowly, not all at once. No fast flashing. They hang across the top of the room nicely, so let them get as wide as the room.
  - `dec-shelf`: a plain wall shelf with an empty top. Other things can sit on it just by being placed there, in front of it.
  - `dec-tv`: a TV that's on, with a simple moving picture you draw. No sound and no real videos.
  - Lights and the TV hold still if the phone is set to reduce motion, and stop in `close()`. They still have to look like lights and a TV when they're still.
- Everybody starts in a `sky` room with `wall-sky`. The other colors are the 8 from the street. `sky` is walls `#0284c7`, roof `#0c4a6e`, neon `#7dd3fc`, pale `#e0f2fe`.
- Everybody starts with 1,000 coins, which is enough for everything built in. They can still run out once the parent adds more. `NOT_ENOUGH_COINS`: show how many more they need, and "Play games to earn coins".
- Most in a room: 60 things and 12 posters. Most on a sticker page: 100.
- **Stickers:** star, heart, rainbow, sun, moon, flower, puppy, kitten, butterfly, dinosaur, car, pizza. Save those words.
- **Stickers go by the Drawing switch.** If `street.features.drawings` is off, leave out the Stickers button and drawing posters.
- Sticker pages are private. There's no way to visit them.

**Done when:** the 6 year old can put a plant in their room without help; it's the same on another phone; buying takes the coins once even with a double tap; a visitor can't change anything.

---

# Step 5: Journal

**A treehouse with a lantern.** `id: "journals"`

**First screen:** a stack of pages, newest first, with the date, the mood face and the first few words. A big "New page" button.

**A page:** pick a mood face, then write. That's it.

| Do | Ask | Get back |
|---|---|---|
| List | `GET /journals` | `entries` (20 at most), `pinResetAt` |
| Older | `GET /journals?before=<oldest createdAt>` | More `entries` |
| Save | `PUT /journals/:id` `{ text, mood, basedOn }` | `entry` |
| Delete | `DELETE /journals/:id` | |

```json
{ "id": "j1", "text": "today", "mood": "😀", "createdAt": 1798640580946, "updatedAt": 1798640580946 }
```

- `basedOn` is `null` for a new page. After that, it's the `updatedAt` from the last save.
- It saves by itself a couple seconds after they stop writing, one save at a time.
- `CHANGED_ELSEWHERE`: they wrote on this page on another phone. Show both and let them pick, or keep both as two pages.
- Up to 20,000 characters.
- An entry with `cannotOpen: true` shows as a stuck page. Don't let them write over it.
- Say **"Only you can open this on the site."** Don't promise more than that.
- If `pinResetAt` is newer than the last time they opened the journal, say "Your PIN was changed on (date)." Keep the last time with `street.keep`.
- Clear everything off the screen in `close()`, so the next person can't see it.
- **For now a page needs words.** With only a mood, keep it on the phone and say "Add a word to save it." Saving just a mood is on the back end list. When that's built, take this out.

**Done when:** it's all there after closing the page in the middle of a sentence; after Switch person, nothing is left, even with Back; writing the same page on two phones never loses either one.

---

# Step 6: Games lobby and Connect Four

**A game table in the park, with string lights.** `id: "games"`

**Lobby:** "Your turn" games first and glowing, then ones you're waiting on, then finished ones. A big "New game" button: pick the game, then who.

- **Against family:** pick people. It goes back and forth between phones.
- **Against the computer:** easy or medium.
- **On this phone:** type or pick names and pass it around.

**A game:** the board, whose turn it is, and a way to end it (asks first).

| Do | Ask | Get back |
|---|---|---|
| List | `GET /games` | `games`, already in the right order |
| Start with family | `POST /games` `{ id, kind, mode: "online", opponents: ["kid2"] }` | `game` |
| Start with computer | `POST /games` `{ id, kind, mode: "bot", bots: 1, level: "easy" }` | `game`. `level` is `easy` or `medium`. |
| Start on this phone | `POST /games` `{ id, kind, mode: "local", names: ["A", "B"] }` | `game` |
| Anything new | `GET /games/:id?after=<moveCount>` | `changed: false`, or `changed: true, game` |
| Move | `POST /games/:id/moves` `{ number, move }` | `game` |
| End it | `POST /games/:id/end` | `game` |
| Clear its dot | `POST /notices/read` `{ "key": "game:<id>" }` | When they look at a finished game |

`kind` is `connect4`, `checkers`, `color_cards` or `battleship`. Color Cards takes 2 to 4 players. The rest take 2.

```json
{ "id": "g1", "kind": "connect4", "mode": "online",
  "players": [{ "seat": 0, "accountId": "kid1", "isBot": false, "displayName": "Kid 1" }, { "seat": 1, "accountId": "kid2", "isBot": false, "displayName": "Kid 2" }],
  "moveCount": 0, "status": "playing", "turn": 0, "yourSeat": 0, "view": {}, "legalMoves": [], "winners": null, "coinsEarned": 0 }
```

- **`number` is `moveCount + 1`.** Sending the same move with the same `number` twice is safe.
- **Only allow what's in `legalMoves`.** Send one of those as `move`, exactly as it came. It's empty when it's not your turn.
- `turn`, `yourSeat` and `winners` are seat numbers. More than one winner is a tie.
- The computer's move is already in the answer to yours. Show yours, wait a beat, then show theirs.
- On this phone, `yourSeat` changes to whoever's turn it is.
- `status` is `playing`, `finished`, or `ended` (somebody quit, so no winner and no coins).
- `GAME_MOVED_ON` or `NOT_YOUR_TURN`: get the game again. `PLAYER_NOT_AVAILABLE`: show the message and pick somebody else.
- `coinsEarned` can be 0 if they hit the most for the day. Then say "You've earned all your coins today!"
- Games on this phone don't pay coins.
- Check every 3 seconds while waiting for somebody.

**Connect Four:** `view.board` is 6 rows of 7, top row first. `-1` is empty, otherwise it's the seat. `lastMove` is `{ row, col, seat }`. `winningCells` is the winning line, or `null`. A move is `{ "col": 3 }`. The piece should drop.

**Build the lobby so another game is one more piece:** `{ kind, name, draw(view, game), pick }`.

**Done when:** two phones can finish a game even if one closes in the middle; the computer game works; a double tap moves once; winning feels like a big deal.

---

# Step 7: Checkers and Color Cards

Adds two games to step 6. Give the builder the finished step 6 file.

**Checkers:** `view.board` is 8 rows of 8, top row first. `0` is empty, `1` and `2` are seat 0's piece and king, `-1` and `-2` are seat 1's. Seat 0 starts at the bottom. Flip it for seat 1, so yours are always at the bottom.
- A move is `{ "path": [[5, 0], [4, 1]] }`, each one `[row, column]`. A double jump has more stops.
- Tap a piece, see where it can go, tap there. For a double jump, tap each stop.
- If there's a jump, you have to take it. Glow the pieces that can, so nobody thinks it's broken.
- `lastPath` is the last move. Show it.

**Color Cards:** like the card game with the wild cards. Don't use that name or its look.
- `view.hand` is your cards. `handCounts` is how many everybody has, by seat. `topCard`, `color` (the color right now, which matters after a wild), and `direction` (`1` or `-1`).
- A card is `{ "id": "c38", "kind": "number", "color": "yellow", "value": 7 }`. `kind` is `number`, `skip`, `reverse`, `draw2`, `wild` or `wild4`.
- Moves: `{ "play": "c62" }`, a wild is `{ "play": "c1", "color": "red" }`, `{ "draw": true }`, or `{ "keep": true }` after drawing one you could play.
- Cards need a shape or symbol as well as a color.
- `lastAction` says what just happened, like `{ "by": 0, "type": "draw", "count": 1 }`.
- **On this phone:** cover the cards between turns with "Pass the phone to B", so nobody peeks.

**Done when:** a double jump works by tapping; a wild asks for a color; nobody can see anybody else's cards when passing the phone; 10 or more cards still fit.

---

# Step 8: Battleship

Adds one more game to step 7. Give the builder the finished step 7 file.

**First:** place 5 ships on a 10 by 10 board. `view.phase` is `place`. The one move in `legalMoves` is a random layout that already works, so start with it and add a Shuffle button. They can tap a ship to move or turn it, or just hit Ready.

```json
{ "place": [{ "id": "carrier", "x": 1, "y": 4, "dir": "down", "length": 5 }, "...all 5"] }
```

Ships are in `view.fleet`: carrier 5, battleship 4, cruiser 3, submarine 3, destroyer 2. `dir` is `across` or `down`. `x` and `y` start at 0 in the top left. This is the one place you can send a move that isn't in `legalMoves`.

**Then:** `phase` is `play`. Tap a square, then Fire. A move is `{ "shoot": [x, y] }`.

- `shots` are yours at them. `myShips` and `myBoardShots` are your side. Each shot is `{ x, y, hit, sunkId }`.
- `sunkEnemyShips` are the ones you sank. `enemyShipsRemaining` is how many are left. `lastShot` is the last one.
- Big board for shooting, small one for your own ships. Squares have to be easy to hit on a 360 px phone, so zoom in or pick and then Fire.
- **On this phone:** cover it between turns, like Color Cards.

**Done when:** the 6 year old can start with Shuffle and Ready; a miss tap can be fixed before Fire; your ships never show on the other person's screen.

---

# Step 9: Music

**A record shop with neon in the window.** `id: "music"`

**First screen:** all the songs, your favorites, your playlists, and shuffle.

**Player:** a small bar that stays at the bottom, and a big one with a spinning record. Play, pause, next, back, shuffle, repeat, and a line you can tap to skip ahead.

| Do | Ask | Get back |
|---|---|---|
| Songs | `GET /music/songs` | `songs: [{ id, title, artist, ownerId, isFavorite }]` |
| Play | link `/music/songs/:id/audio` | In an `<audio>`. Skipping ahead works. |
| Favorite | `PUT /music/songs/:id/favorite` `{ isFavorite }` | |
| Playlists | `GET /music/playlists` | `playlists: [{ id, name, songIds }]` |
| Save a playlist | `PUT /music/playlists/:id` `{ name, songIds }` | `playlist`. Up to 200 songs. |
| Delete a playlist | `DELETE /music/playlists/:id` | |

- **The music keeps playing when they leave the building.** This is the one that doesn't stop in `close()`. Put the player in `PLACE.player`, with `stop()`. The street keeps it going, and calls `stop()` on Switch person, Log out, and when an arcade game starts.
- A phone only plays sound after a tap.
- Use the phone's own controls too (`navigator.mediaSession`), so it works from the lock screen.
- `ownerId` is `null` for family songs. Otherwise it's that person's own song. Kids only get theirs and the family's. The parent gets all of them.
- No songs yet: "Ask your grown-up to add some songs."
- If one won't play, say so and go to the next. If three in a row won't, stop.
- If Music gets turned off, it stops.

**Done when:** it keeps playing while walking around the street; skipping ahead works on an iPhone; the next song plays with the screen locked; making a playlist never needs dragging.

---

# Step 10: Arcade

**The purple arcade: dark inside, with glowing cabinets.** `id: "arcade"`

**Before building:** the parent tries one Super Nintendo and one Game Boy Advance game in the EmulatorJS demo on each kid's phone. If they run badly, stop here.

**Shelf:** games as cabinets with their covers. Recently played first, then favorites, then the rest.

**Playing:** full screen with touch buttons. A small menu: save spots 1 to 3, load, mute, exit.

| Do | Ask | Get back |
|---|---|---|
| Shelf | `GET /arcade/games` | `games: [{ id, title, console, hasCover, isFavorite, lastPlayedAt }]`. `console` is `snes` or `gba`. |
| Cover | link `/arcade/games/:id/cover` | Only when `hasCover` is true. If not, draw one with the title. |
| The game | link `/arcade/games/:id/file` | |
| Favorite | `PUT /arcade/games/:id/favorite` `{ isFavorite }` | |
| Started playing | `POST /arcade/games/:id/played` | |
| Saves | `GET /saves/:gameId` | `saves: [{ id, kind, number, core, createdAt }]`, newest first |
| Get a save | link `/saves/:gameId/:saveId/file` | |
| Save | send `POST /saves/:gameId/:kind?id=&basedOn=&core=` | `save` |

**The emulator** is EmulatorJS 4.2.3, with the `snes9x` and `mgba` cores. Claude puts its files on the site at `/emulator/`. Nothing loads from anybody else's site.
- It runs in its own `<iframe>`, so leaving the game really stops it.
- Its settings are `EJS_player`, `EJS_core`, `EJS_gameUrl`, `EJS_pathtodata`, `EJS_startOnLoaded` and `EJS_onGameStart`.
- For saves, use `EJS_emulator.gameManager`: `getSaveFile()` is the game's own save, and `getState()` and `loadState()` are for snapshots.
- For testing alone, use a fake game that counts up, so saving and loading can be tried. **Never put a real game in the file.**

**Saving:**
- `kind` is `battery` (the game's own save), `auto` (a snapshot), or `slot1`, `slot2`, `slot3`.
- `basedOn` is the newest `number` you know for that kind, or `0` if there isn't one. `core` is the emulator and its version, like `snes9x-4.2.3`.
- Send `battery` when it changes. Send `auto` every minute, when the phone locks, and when they leave.
- When they start: load the newest `battery`, then offer "Keep going" from the newest `auto`.
- **Only load a snapshot if its `core` matches.** `battery` always works.
- `SAVE_CONFLICT` comes with `newest`. They played on another phone. Ask "Use this phone's or the other one's?" with the times. Never pick for them.
- If saving fails, keep it on the phone and send it later. Saving still works after Arcade is turned off, so nothing's lost.

**Buttons:** SNES needs the pad, A B X Y, L R, Start and Select. GBA needs the pad, A B, L R, Start and Select. Big, sideways and upright. A game controller works too.

**Done when:** save on one phone and keep going on another; locking the phone loses a minute at most; the 6 year old can start, play and exit alone; exiting really stops the sound.

---

# Step 11: Something broke, and Parent stuff

Two buttons at the bottom of the street. Two files.

## Something broke, for everybody. `id: "broken"`

Pick which building, and say what happened. Typing is optional, so the 6 year old can just pick one. Under that, the ones you sent, and if they're fixed.

| Do | Ask | Get back |
|---|---|---|
| Send | `POST /broken` `{ id, text, screen }` | `report`. `text` can be empty, up to 500. |
| Yours | `GET /broken/mine` | `reports: [{ id, reporterId, text, screen, isFixed, fixedAt, createdAt }]` |
| Clear a "fixed" dot | `POST /notices/read` `{ "key": "fixed:<id>" }` | One for each, when they look |

## Parent stuff, only for the parent. `id: "parent"`

**People**

| Do | Ask |
|---|---|
| Add a kid | `POST /accounts/admin/people` `{ displayName, avatar, color, pin }` |
| Change | `PATCH /accounts/admin/people/:id` `{ displayName?, avatar?, color? }` |
| New PIN | `POST /accounts/admin/people/:id/reset-pin` `{ newPin }`. Logs them out everywhere. |
| Stop the waiting after too many wrong tries | `POST /accounts/admin/people/:id/unlock` |
| Pause or bring back | `POST /accounts/admin/people/:id/active` `{ isActive }` |
| Remove | `DELETE /accounts/admin/people/:id`. Only somebody who's never logged in. `PERSON_IN_USE` means pause them instead. |

Five people at most, counting paused ones. PINs are 4 digits, sent as text, so `"0042"` works.

**What's on:** a row for each kid and a switch for each building. `GET /switches` gives `people: [{ id, features }]`. `PUT /switches/:id/:feature` `{ isOn }`. It's off right away, even in the middle of a game.

**Songs:** send `POST /music/songs?id=&title=&artist=&ownerId=&fileName=` with the file. Leave `ownerId` empty for a family song. `.mp3` or `.m4a`, 15 MB at most. Several at a time, one after another, each with its own progress. `PATCH /music/songs/:id` `{ title?, artist? }`, `DELETE /music/songs/:id`.

**Arcade games:** send `POST /arcade/games?id=&title=&console=&fileName=` with the file. `.sfc` or `.smc` is `snes`, `.gba` is `gba`, 40 MB at most. Cover: send `PUT /arcade/games/:id/cover`. `PATCH /arcade/games/:id` `{ title?, isHidden?, hiddenFrom? }`, where `hiddenFrom` is a list of kids. `DELETE /arcade/games/:id`; `GAME_HAS_SAVES` means hide it instead. For the parent, each game also has `isHidden`, `hiddenFrom` and `sizeBytes`.

**Shop:** send `POST /coins/items?id=&name=&kind=&price=` with a picture. `kind` is `wallpaper` or `decoration`, `price` is 0 to 1000. `PATCH /coins/items/:id` `{ name?, price?, isForSale? }`. Things can't be deleted, only taken out of the shop.

**Broken stuff:** `GET /broken` gives `reports`, not fixed first. `PATCH /broken/:id` `{ isFixed }`, `DELETE /broken/:id`. Marking it fixed tells the kid.

**Space:** `GET /files/usage` gives `totalBytes`, `quotaBytes` (8 GB) and `byKind`. A simple bar.

- `QUOTA_EXCEEDED` means it's full. `UPLOAD_FAILED` means try again.
- The one who fixes this is one tired parent on a phone. Make it plain and quick.

**Done when:** the parent can add a kid, change a PIN, turn off Arcade for one kid, and add a song from a phone; a kid never sees Parent stuff; losing signal halfway through 10 songs only needs the missing ones sent again.

---

# Step 12: First day setup

What shows when `GET /accounts/profiles` comes back empty. `id: "setup"`

1. Type the setup code.
2. Make yourself: name, picture, color, 4 digit PIN, twice.
3. Add the kids the same way, up to 4. They can be added later too.
4. Look it over, then Done. Everything's sent at once.

`POST /accounts/setup` `{ setupCode, people: [{ role: "admin", displayName, avatar, color, pin }, { role: "kid", ... }] }`

`BAD_SETUP_CODE`: go back to the code and keep everything else. `SETUP_DONE`: go to the street.

**The parent forgot their PIN:** on the parent's PIN screen only, "Forgot it?" opens a box for the recovery code and a new PIN. `POST /accounts/recover` `{ recoveryCode, newPin }`. `BAD_RECOVERY_CODE` and `CODE_ALREADY_USED` show their message.

**Pictures:** fox, owl, panda, lion, dragon, unicorn, rocket, star, cat, bear, frog. **Colors:** blue, red, yellow, green, teal, purple, pink, orange.

**Put it on the phone's home screen:** after logging in the first time, show how once, for iPhone and Android. Claude makes the icon and the rest.

**Done when:** a brand new site can go from nothing to everybody's houses on one phone in a few minutes, and a wrong code doesn't lose anything typed.

---

# Step 13: Backup

In Parent stuff, on a computer with Chrome or Edge. On a phone, just say "Do this on a computer." `id: "backup"`

**Save a backup:** pick a folder. It gets everything and shows how far along it is.

1. `GET /backup/parts` gives `parts: [{ name, isPrivate }]`, already in the right order for saving. Keep that list in the folder too.
2. For every part except `accounts`, `GET /backup/parts/:name?after=<next>` until `next` is `null`. Save each answer as it is. Private ones have `sealed` instead of `rows`.
3. `GET /backup/files?cursor=<nextCursor>` until `nextCursor` is `null`. Get each one from `/backup/files/:id`. If it's already in the folder with the right size, skip it.
4. Do `accounts` last.
5. Write a file that says it's finished, and when. Without that, it's not a good backup.

**Put a backup into a new site:** pick the folder, then:

1. `POST /backup/people` `{ setupCode, rows }`, then log in as the parent. `SETUP_DONE` is fine if it's starting over.
2. Every file: send `POST /backup/files?record=<its record as JSON>`.
3. Then every other part, in the **opposite order from saving**. Send each saved page to `POST /backup/parts/:name` as `{ rows }` or `{ sealed }`, 20 rows at most.
4. Show anything in `skipped`.

- Warn that drawings, photos and saves in the folder can be opened by anybody who has it.
- Remind them that the new site needs the same `PIN_SECRET` and `PRIVATE_SECRET`.

**Done when:** a backup put into an empty test site gives back the same people, chats, drawings and songs; stopping halfway and starting again works.

---

# Step 14: Going online

Claude does this one, and only when the parent says so.

**Ready now, with nothing online:** the pages and the back end run as one site, and `wrangler.jsonc` has the Cloudflare setup. `workers_dev` and `preview_urls` are both `false`, so the site has no address even if somebody deploys it.

**Has to be true first**

1. Real games run well on each kid's phone, and the real arcade is built.
2. The kids have tried the practice copy on their phones (`README.md`).
3. The repo is private. No real names, PINs, songs, photos or games go in before that, and they never go in the repo.

**Then, in this order**

1. **The parent** makes the Cloudflare account, turns on R2, and makes an empty Worker named `family-site`.
2. **The parent** types four secrets into that Worker: `PIN_SECRET`, `PRIVATE_SECRET`, `SETUP_CODE`, `RECOVERY_CODE`. The first two go in a password manager. If `PRIVATE_SECRET` is lost, every journal is gone.
3. **The parent** adds the plain setting `FAMILY_TIME_ZONE`, so coins start over at midnight at home. Without it, midnight is UTC.
4. Connect the repo with `main` as the only branch that builds. The deploy command is `npm run deploy`. It puts up the site, then sets up the database.
5. Merge to `main` with the site still switched off. Check that the database and file storage were made.
6. Change `workers_dev` to `true` and merge again. **This is the moment it's online.**
7. Run First day right away, so nobody else can.
8. Try everything once on a real iPhone and a real Android.
9. Make a backup, and try putting it into an empty copy.

Not tried yet, because it needs the real account: steps 4 and 5.

**Finished when:** all three kids can log in on their own phones, talk, draw, play a game against each other, and nobody had to ask how.

---

# From trying it on a phone

Not fixed yet. Written up in `FINISH-SPEC.md`, along with everything else that's left.

- **My Room:** once a decoration is in the room, press and hold it, slide it anywhere, and let go to leave it there. No tapping where it goes.
- **My Room:** pulling down on a decoration refreshes the whole page. Dragging must never do that. Check the other buildings for it too.

---

# On the back end list

Written up in `DECISIONS.md`, not built. The screens work without them.

| What | Then change |
|---|---|
| Say who ended a game | Step 6: show "ended by Kid 1" |
| Parent can remove a family chat message for everybody | Step 1: a second choice, for the parent, in the family chat |
| Mood with no words | Step 5: take out "Add a word to save it" |

# Left out on purpose

These were in the first plan. Say so if you want one back.

- **Three color themes.** The night street is the look.
- **A family code for new phones.** The PINs are enough.

---

# The starting page

Copy this, rename it, and build inside it.

```html
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Building test</title>
<style>
  :root { --night:#0e172a; --card:#0f172a; --line:rgba(255,255,255,.16); --text:#f8fafc; --soft:#cbd5e1; --gold:#facc15; --red:#ef4444; --blue:#1d4ed8; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--night); color:var(--text); font:16px system-ui,sans-serif; }
  button { font:600 16px system-ui,sans-serif; min-height:48px; min-width:48px; border-radius:14px; border:1px solid var(--line); background:var(--card); color:var(--text); padding:10px 14px; }
  #bar { display:flex; align-items:center; gap:10px; padding:10px; }
  #place { max-width:520px; margin:0 auto; }
</style>
</head>
<body>
<div id="bar"><button id="back">⬅️ Back</button><b id="title"></b></div>
<div id="place"></div>

<!-- PRETEND: only for testing. The real street replaces all of this. -->
<script>
  const pretend = { offline: false, answers: {} };   // answers["GET /chat"] = (body, path) => ({ status: 200, body: { ok: true } })
  const street = {
    me: { id: "kid1", role: "kid", displayName: "Kid 1", avatar: "rocket", color: "green" },
    people: [
      { id: "admin", role: "admin", displayName: "Admin", avatar: "fox", color: "blue", isActive: true },
      { id: "kid1", role: "kid", displayName: "Kid 1", avatar: "rocket", color: "green", isActive: true },
      { id: "kid2", role: "kid", displayName: "Kid 2", avatar: "cat", color: "purple", isActive: true },
      { id: "kid3", role: "kid", displayName: "Kid 3", avatar: "star", color: "orange", isActive: true },
    ],
    features: { chat: true, board: true, games: true, arcade: true, music: true, drawings: true, rooms: true, journals: true },
    // Ask the server. Gives { status, body }. Throws if there's no internet.
    async ask(method, path, body) {
      await new Promise((r) => setTimeout(r, 200));
      if (pretend.offline) throw new Error("NO_INTERNET");
      const names = Object.keys(pretend.answers).sort((a, b) => b.length - a.length);
      const name = names.find((n) => new RegExp("^" + n.replace(/:[a-zA-Z]+/g, "[^/?]+") + "(\\?.*)?$").test(method + " " + path));
      if (!name) return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Nothing pretend for " + method + " " + path } };
      return structuredClone(await pretend.answers[name](body, path));
    },
    // Send a picture, song, game or save as a Blob. Same answer as ask.
    send(method, path, blob) { return this.ask(method, path, blob); },
    // An address you can put in <img src> or <audio src>.
    link(path) { return pretend.links?.[path] ?? "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='80' height='80'><rect width='80' height='80' fill='teal'/></svg>"; },
    newId() { return crypto.randomUUID(); },
    face(name) { return { fox:"🦊", owl:"🦉", panda:"🐼", lion:"🦁", dragon:"🐲", unicorn:"🦄", rocket:"🚀", star:"⭐", cat:"🐱", bear:"🐻", frog:"🐸" }[name] ?? "🏠"; },
    // Kept on this phone, separately for each person.
    keep(name, value) { localStorage.setItem(this.me.id + ":" + name, JSON.stringify(value)); },
    kept(name) { return JSON.parse(localStorage.getItem(this.me.id + ":" + name) ?? "null"); },
    // Going one screen deeper. onBack runs when they go back, with either Back button.
    deeper(onBack) { backs.push(onBack); history.pushState({}, ""); },
    back() { history.back(); },
    title(text) { document.getElementById("title").textContent = text; },
  };
  const backs = [];
  addEventListener("popstate", () => { const go = backs.pop(); if (go) go(); });
  document.getElementById("back").onclick = () => { if (backs.length) street.back(); else alert("Back to the street"); };
  addEventListener("load", () => { street.title(PLACE.title); PLACE.open(document.getElementById("place"), street); });
</script>

<!-- THE BUILDING: this is the part that goes on the street. -->
<script id="building">
  const PLACE = {
    id: "example",
    title: "Example",
    open(box, street) { box.textContent = "Hi " + street.me.displayName; },
    close() { /* stop every timer, sound and listener */ },
  };
</script>
</body>
</html>
```
