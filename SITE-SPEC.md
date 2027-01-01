# The whole site

**These 12 buildings are built.** What's left is in `FINISH-SPEC.md`, and where the two disagree, that one is right.

This file is everything the builder gets. There is nothing else to look at, so if something isn't in here, ask instead of guessing.

A private website for one family is already running behind the scenes, and its home screen (a street of buildings) is done. You are making the inside of every building.

## The parts

| Building | File | Parts |
|---|---|---|
| 1. Chat | `chat.html` | 1 Chat list and talking · 2 The rest of Chat |
| 2. Family Board | `board.html` | 3 The board · 4 Photos, drawings and reactions |
| 3. Drawing | `drawings.html` | 5 The paper · 6 Your drawings |
| 4. My Room | `rooms.html` | 7 The room and decorating · 8 Posters, visiting and notes · 9 Shop, coins and your picture · 10 Sticker book |
| 5. Journal | `journals.html` | 11 Pages and writing · 12 When things go wrong |
| 6. Games | `games.html` | 13 Lobby and starting a game · 14 Connect Four and finishing · 15 Checkers · 16 Color Cards · 17 Battleship: placing · 18 Battleship: shooting |
| 7. Music | `music.html` | 19 Songs and the player · 20 Playlists, and playing everywhere |
| 8. Something broke | `broken.html` | 21 Telling the parent |
| 9. Parent stuff | `parent.html` | 22 People and what's on · 23 Songs, games and the shop · 24 Broken stuff and space |
| 10. First day | `setup.html` | 25 Setup and a forgotten PIN |
| 11. Backup | `backup.html` | 26 Saving one · 27 Putting one back |
| 12. Arcade | `arcade.html` | 28 The shelf · 29 Playing and saving |

## How this goes

- Go in order, 1 to 29, one part at a time. Pick GOGGLES and a LENS for each part where they're blank.
- A part is finished when its "Done when" is true. Then go to the next one.
- Each building is one HTML file. Parts add to that building's file and keep what already works.
- Give back the whole file every time, never just the changes. A real `.html` file to download is best.
- At the end of a building, say what works, what you didn't try, and anything you had to guess. That building can go to Claude while you start the next one.
- In a new chat, you'll get this file plus the building's HTML so far.
- **The loop is finished** when all 12 files are done. Going online isn't part of this.

---

# The map

How the pieces fit. Everything here was checked on the real server.

## The layers

| Layer | Does | Who makes it |
|---|---|---|
| Server | Keeps everything, decides what's allowed, counts coins | Done |
| Street | Login, who's here, what's turned on, talking to the server, the back button | Claude |
| Building | One place: its screens, its timers, what's typed but not sent | You |

- A building only talks to `street`. Never to the server directly, and never to another building. Only Backup's files and Arcade's save files use `fetch(street.link(path))`, because they don't come back as JSON.
- Logging in is the street's job. A building only opens for somebody who's already logged in. The exceptions are First day, and putting a backup back.
- When two buildings need the same thing, like a drawing on the board, each one asks the server for it.

## Who owns what

| Thing | Who can see it | Who can change it | Who can remove it |
|---|---|---|---|
| Family chat message | Everybody with Chat on | Nobody | Anybody, but only from their own view |
| Private chat | Only the two people in it. The parent can't see the kids' ones. | Nobody | Same as above |
| Board post | Everybody with Board on | Nobody | Whoever wrote it, or the parent |
| Reaction | Everybody who sees the message or post | Whoever put it there | Same |
| Drawing | Only whoever drew it, until it's shared | Whoever drew it | Whoever drew it |
| Room: things, wall, color, posters | Everybody with My Room on | Whoever's room it is | Same |
| Sticky note | Everybody who can see the room | Nobody | The room's owner, whoever wrote it, or the parent |
| Coins and bought things | Only them | Only the server | Nobody |
| Sticker page | Only whoever made it | Same | Same |
| Your picture and color | Everybody | You, or the parent | |
| Journal page | Only whoever wrote it. Not the parent. | Same | Same |
| Family game | Only the people in it | Whoever's turn it is | Nobody. Anybody in it can end it. |
| Family song | Everybody with Music on | The parent | The parent |
| One person's own song | Them and the parent | The parent | The parent |
| Favorites, playlists, arcade saves | Only them | Only them | Favorites and playlists: them. Saves stay. |
| Arcade game | Everybody it isn't hidden from | The parent | The parent, unless it has saves |
| "Something broke" note | Whoever sent it, and the parent | The parent marks it fixed | The parent |
| Names, PINs, switches | Names: everybody. Switches: your own, and the parent. PINs: nobody. | The parent | |

**On the phone:** only things that haven't reached the server yet, like half-typed words, unsent messages and unsaved drawings. Clear them once the server says yes. The server's copy wins for everything else.

`street.keep` already keeps each person's stuff apart, but not each building's. Start every name with the building's id: `chat:draft:family`, `drawings:copy:d1`.

## Where buildings touch

```
Drawing ──pin it──────▶ Family Board
Drawing ──hang it─────▶ My Room (poster)
Drawing switch ───────▶ My Room (stickers and drawing posters)
Shop ──bought things──▶ My Room (decorating)
My Room ──new picture─▶ the street, then every building
Games ──coins──────────▶ Shop
Arcade ──starting one──▶ Music stops
Parent stuff ──switch──▶ a building closes, even in the middle
Parent stuff ──songs, games, shop things──▶ Music, Arcade, Shop
First day ──everybody's made──▶ the street
Backup ◀──▶ everything
```

| When this happens | This happens too |
|---|---|
| A drawing is pinned or hung | It becomes shared, so it shows in "Everybody's" |
| A drawing is unshared | Posters of it are gone for good. Board posts stay, with `pictureGone: true`. |
| It's shared again | The board picture comes back. The poster doesn't. |
| A drawing is deleted | Posters are gone, and the board shows an empty frame for good |
| Somebody else's shared drawing | You can look at it, but pinning or hanging it gives 403 `NOT_YOUR_DRAWING` |
| A family game ends | Winner gets 15 coins and everybody else 10, up to 100 a day. The server does it. |
| Somebody quits a game | It's `ended`: no winner and no coins |
| Games is off for somebody | Nobody can start a game with them: `PLAYER_NOT_AVAILABLE` |
| The parent changes a PIN | That person is logged out everywhere, and their journal says when it was changed |
| My Room is off for somebody | They can't go in any room or the shop. Others can still visit theirs. |

**One catch on the board:** "anything new?" does **not** notice when a pinned drawing is unshared, deleted or redrawn. It says `changed: false`. So leave `rev` off when the board opens and when they come back to the page. If a picture won't load, show the empty frame.

## Sending something again

The same `id` never saves twice, but **the first version is the one that's kept**. Sending `one`, then `two` with the same `id`, still gives back `one`.

- Not sure it went through: send the exact same thing with the same `id`.
- Words changed after a failed try: use a new `id`.
- Drawings: hold on to exactly what was sent. When the first `POST` works, compare. If they drew more since, `PUT` the newer picture right after.
- Buying: just send it again. `ALREADY_OWNED` means the first one worked.
- Deleting: `NOT_FOUND` the second time means it's already gone. Treat it as done.
- Games: the same `number` and the same move is safe. The same `number` with a different move gives `GAME_MOVED_ON`.
- Journal pages and arcade saves use `basedOn` instead, so two phones can't wipe each other out. Their parts explain it.
- **Something that saves by itself has to stop before it's deleted.** A journal page deleted while a save is still on its way comes back.

## When something goes wrong

| What comes back | Where | What to do |
|---|---|---|
| `ask` or `send` throws | Anywhere | No internet. Keep it on the phone, show Try again. |
| 500 or 502 | Anywhere | Same as no internet |
| 401 `NOT_LOGGED_IN`, 403 `ACCOUNT_OFF` | Anywhere | Stop. The street takes over. |
| 403 `FEATURE_OFF` | Anywhere | Keep what they made, then `street.leave("closed")` |
| 404 `NOT_FOUND` | Anywhere | It's gone. Take it off the screen and carry on. |
| 400 `INVALID_...` | Sending | Show the `message` and leave their words in the box. Trying again won't help. |
| 409 `CANNOT_CHAT` | Private chat | Can still be read. Hide the text box and show the `message`. |
| 403 `NOT_YOUR_DRAWING` | Board, posters | Show the `message` |
| 413 `FILE_TOO_LARGE`, 400 `INVALID_FILE_TYPE` | Photos, drawings | Ask for a different picture |
| 409 `TOO_MANY` | Room | Show the `message`. Nothing was added. |
| 403 `NOT_YOUR_ITEM` | Saving a room | Load the room again |
| 409 `NOT_ENOUGH_COINS`, `NOT_FOR_SALE` | Shop | Show it, and load the shop again |
| 409 `CHANGED_ELSEWHERE` | Journal | Show both and let them pick |
| 409 `NOT_YOUR_TURN`, `GAME_MOVED_ON`, `GAME_OVER`, 400 `ILLEGAL_MOVE` | Games | Put the piece back and load the game again |
| 409 `PLAYER_NOT_AVAILABLE` | Starting a game | Show the `message` and pick somebody else |
| 409 `SAVE_CONFLICT` | Arcade | Ask which one to use |
| 403 `ADMIN_ONLY` | Parent stuff | `street.leave()` |
| `QUOTA_EXCEEDED` | Adding files | It's full. Say so, and show what's using the space. |

## Every screen goes through these

```
opening ─▶ loading ─▶ showing ─▶ (checking for new stuff) ─▶ close()
              ├─▶ empty
              ├─▶ broken ─▶ Try again ─▶ loading
              └─▶ closed right now ─▶ street
```

- `open()` can run many times. Start fresh each time.
- `close()` stops every timer, sound and listener, and empties the box. An answer that comes back after `close()` is ignored.
- Checking pauses while the page is hidden, and checks right away when they come back.

| Screen | Checks |
|---|---|
| Inside a chat, and the chat list | Every 4 seconds |
| Family Board | Every 8 seconds |
| A family game, while it's somebody else's turn | Every 3 seconds |
| The games list | Every 8 seconds |
| Everything else | Only when opened |

## Build order

```
 1 ─▶ 2                  Chat
 3 ─▶ 4                  Family Board   (4 picks from drawings)
 5 ─▶ 6                  Drawing        (6 makes the real ones)
 7 ─▶ 8, 9, 10           My Room        (8 picks from drawings, 9 sells what 7 places)
11 ─▶ 12                 Journal
13 ─▶ 14 ─▶ 15, 16, 17   Games          (14 makes the game screen the others use)
              17 ─▶ 18
19 ─▶ 20                 Music
21                       Something broke
22, 23, 24               Parent stuff
25                       First day
26 ─▶ 27                 Backup         (27 reads what 26 saves)
28 ─▶ 29                 Arcade         (last, because phones might not run it well)
```

No building needs another one to be finished. When it uses something from somewhere else, like picking a drawing, use pretend ones.

---

# For every builder

## Who it's for

One parent and three kids, ages 6, 8 and 11, on phones. The 6 year old can't read much. The 11 year old can't think it's a baby site.

**Fun comes first.** The street is a neighborhood at night with neon signs. Each building should feel like walking inside that place, not like a form or an app menu. Draw with CSS and SVG.

## What to make

**One HTML file that works by itself** for each building. Start from the page at the bottom of this file. No libraries, no internet.

- Put the whole building in the `building` script, as `PLACE`. Its CSS goes in there too, added inside `box`, with every rule starting with `#place-<id>` so it can't change the street.
- Put pretend answers in the pretend script, shaped exactly like the ones shown for your building. Make them remember changes while the page is open.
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
| `street.start` | Which screen to open. Only First day and Backup use it. |
| `street.face("fox")` | The emoji for somebody's picture |
| `street.keep(name, value)`, `street.kept(name)` | Keeping something on this phone for this person. `keep` gives `false` if the phone is full. `null` clears it. |
| `street.deeper(onBack)`, `street.back()` | Every screen deeper than the first one, so the phone's back button works |
| `street.title(text)` | The name at the top |
| `street.leave()`, `street.leave("closed")` | Going all the way back to the street |
| `street.meChanged(account)` | Telling the street about a new picture or color |

## How the server talks

- It worked: `{ "ok": true, ... }`. It didn't: `{ "ok": false, "code": "NOT_FOUND", "message": "..." }`. Decide by `code`. Show the `message`; it's already written for kids.
- Times are milliseconds.
- **You make the `id` when you create something.** If it fails, send the same thing again with the **same `id`**, and it won't be saved twice.
- `FEATURE_OFF`: keep what they typed or drew on the phone, then `street.leave("closed")`. It says "That's closed right now" and goes back to the street.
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

## Colors

The street is dark navy (`#050914` at the top to `#19243d` at the bottom) with neon outlines. Signs are near-black (`#090d1a`) with neon letters. Lit windows are pale yellow (`#fef08a`).

| Building | Neon | Walls |
|---|---|---|
| Chat | `#f87171` | `#7f1d1d` |
| Family Board | `#facc15` | `#78350f` |
| Drawing | `#fb923c` | `#431407` |
| Journal | `#fbbf24` | `#78350f` |
| Games | `#4ade80` | `#064e3b` |
| Arcade | `#c084fc`, `#f472b6` | `#1e1b4b` |
| Music | `#2dd4bf` | `#134e4a` |
| Something broke, Parent stuff, First day, Backup | `#facc15` | `#0f172a` |
| My Room | The person's own color | The person's own color |

| Person's color | Walls | Roof | Neon | Pale |
|---|---|---|---|---|
| `blue` | `#2563eb` | `#1e3a8a` | `#38bdf8` | `#dbeafe` |
| `green` | `#16a34a` | `#14532d` | `#4ade80` | `#dcfce7` |
| `purple` | `#7c3aed` | `#4c1d95` | `#c084fc` | `#f3e8ff` |
| `orange` | `#ea580c` | `#7c2d12` | `#fb923c` | `#ffedd5` |
| `pink` | `#db2777` | `#831843` | `#f472b6` | `#fce7f3` |
| `red` | `#dc2626` | `#7f1d1d` | `#f87171` | `#fee2e2` |
| `teal` | `#0d9488` | `#134e4a` | `#2dd4bf` | `#ccfbf1` |
| `yellow` | `#ca8a04` | `#713f12` | `#facc15` | `#fef9c3` |
| `sky` (rooms only) | `#0284c7` | `#0c4a6e` | `#7dd3fc` | `#e0f2fe` |

**Pictures people can pick:** `fox`, `owl`, `panda`, `lion`, `dragon`, `unicorn`, `rocket`, `star`, `cat`, `bear`, `frog`. `street.face("fox")` gives the emoji. People's ids are things like `kid_4ca0dc89...`, so never work anything out from an id. Use `role` and `displayName`.

---

# Building 1: Chat

**Inside a glowing red phone booth.** `id: "chat"`

**First screen:** the family chat on top, then one row for each other person (Part 1 says exactly who), with their picture, name, last message, and a dot if it's new. A private chat that isn't started yet still shows. Tapping it starts it.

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

**The whole building is done when:** two phones can talk within about 5 seconds; losing signal while sending shows the message as not sent, and Try again sends it once; a reaction shows up on the other phone; what you typed is still there after going back.

**More from the real server:**

- The dots come from `GET /notices`. The family chat is `chat:family`, and a private one is `chat:dm_...`.
- An empty message, or one over 1,000 characters, gives 400 `INVALID_MESSAGE`.
- `CANNOT_CHAT` is a 409. It can come from starting a private chat as well as from sending.

## Part 1: Chat list and talking

GOGGLES: UI & Spatial Interaction Engineering
LENS: Boundary & State Validation

**Build:** the first screen, opening a chat, starting a private one, bubbles, the text box, the big emoji row, sending, checking every 4 seconds, and the dots.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | `GET /chat`, `POST /chat/with/:person`, messages (newest and `after`), send, read, `/notices` | One place in the code that sends messages and one that puts them in the list by `id`. Part 2 builds on both. |

**Done when:** you can open every chat, send words or one emoji, and see a pretend answer show up by itself. What you typed is still there after going back.

**Put later, not here:** reactions, hiding, older messages, the "New message" button, and Try again are Part 2.

### What tapping does

| They tap | What happens |
|---|---|
| Family chat | Opens it |
| Somebody with a chat already | Opens it with the chat's `id` from the list. Don't use `POST /chat/with` here: it's refused if they're paused, and the old messages wouldn't open. |
| Somebody without one yet | `POST /chat/with/:person`, then opens it. A second tap while it's opening does nothing. |
| Send | The bubble shows right away as sending, then sent. The box empties. A second tap sends nothing. |
| A big emoji | Sends just that emoji. Words already in the box stay there. |
| Back | Chat goes to the list. The list goes to the street. |

### Who's on the list

| Who | On the list? | Can they write? |
|---|---|---|
| Family chat | Always first | Yes |
| Somebody not paused | Yes, even with no messages yet | Yes, unless the server says `CANNOT_CHAT` |
| Paused, and there's an old chat | Yes, marked as away | No. Read only. |
| Paused, and no chat | No | |
| Themselves | No | |
| Two kids' private chat, when it's the parent looking | No, and nothing hints that it exists | |

- Show only what `GET /chat` and `street.people` give. The parent does see their own private chats.
- Nothing tells you ahead of time that somebody has Chat turned off. You find out from `CANNOT_CHAT`.

### Edges to hold

| Edge | What should happen |
|---|---|
| 360 px wide | No sideways scrolling, in the list or a chat |
| One long word with no spaces, or a long web address | Wraps inside the bubble |
| A long name | Shortened with "..." in the list, never pushing the dot off |
| Phone keyboard open | The text box and Send stay above it, and the newest message still shows |
| Notch and bottom bar | Nothing hides under them |
| A long message in the box | The box grows to about 4 lines, then scrolls inside |
| Only spaces | Send does nothing |
| 1,000 characters | Stop there. An emoji like 😂 counts as one: `[...text].length`. |
| New lines | Kept |
| `<b>hi</b>` | Shows exactly like that |
| No messages yet | Something inviting, with the emoji row ready |
| 50 messages | Opens at the newest one |

### Coming and going

- An answer for a chat they already left must not show up in the one they're in now.
- One check at a time. If the last one hasn't come back, skip a turn.
- Words in the box are kept for each chat separately.
- If sending fails, the bubble says "not sent" and stays on the phone. The button to try again comes in Part 2.

### Pretend people to include

The usual four, plus one paused person with an old chat and one paused person without. The Test button can also switch who you are between Kid 1 and the parent, so you can see that the parent's list doesn't have the kids' chat.

## Part 2: The rest of Chat

GOGGLES:
LENS:

**Build:** reactions, hiding a message, loading older ones, "New message" when scrolled up, "not sent" with Try again, someone you can't chat with, and Chat turned off.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 1 | reaction, delete, `before` | Chat finished |

**Easy to miss:**
- One reaction each. A new one replaces the old one, and tapping yours again takes it off.
- Keep your place when older messages load above. Fewer than 50 means there aren't any more.
- Unsent messages are still there after closing the page, each in its own chat, in order.
- If they fix the words before trying again, it needs a new `id`.
- "Hide" asks first. The list shows the message before it after that, or nothing.
- When Chat closes, the box and unsent messages stay on the phone.

**Done when:** a message sent with no internet stays on the screen as not sent, and Try again sends it once with the same `id`.

---

# Building 2: Family Board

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

**The whole building is done when:** a photo from a phone's camera shows up on another phone within 10 seconds; a deleted post goes away on both; a full board scrolls smoothly.

**More from the real server:**

- The words of a photo post go in the address, so use `encodeURIComponent`. The photo itself is the whole body.
- Reacting raises the board's `rev`, so other phones see it on their next check.
- Deleting somebody else's post gives 404 `NOT_FOUND`, so only show Delete when they can use it.

## Part 3: The board

GOGGLES:
LENS:

**Build:** the cork board, the posts, "Pin something" with words, older posts, checking every 8 seconds, and clearing the dot.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | `GET /board` (`rev` and `before`), `POST /board` with words, read | The post card, with room for a picture and reactions |

**Easy to miss:**
- Notes can overlap a bit, but every one has to be readable and tappable.
- A 1,000 character note is cut short on the board and opens to show all of it.
- If new posts show up while they're scrolled down, don't move what they're reading.
- Older ones come from the oldest post's `createdAt`. Don't show one twice.

**Done when:** a new note gets pinned at the top, an empty board looks inviting, and a full one scrolls smoothly.

## Part 4: Photos, drawings and reactions

GOGGLES:
LENS:

**Build:** pinning a photo (shrunk first), pinning a drawing (saying it gets shared), pictures up close, reactions, deleting, an empty frame, no signal, and the Board turned off.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 3, and pretend drawings | photo `POST`, `drawingId`, picture link, reaction, delete, `GET /drawings` | Family Board finished |

**Easy to miss:**
- Tall, wide and tiny pictures all have to fit.
- They can back out of picking a photo with nothing posted.
- Your reaction is the one with your `accountId`. Tapping it again takes it off.
- Delete says "This takes it down for everybody."
- With no drawings yet, say so. With Drawing off, the choice isn't there at all.

**Done when:** a photo from the phone's camera gets pinned the right way up, and a failed post can be tried again without showing up twice.

---

# Building 3: Drawing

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

**The whole building is done when:** drawing keeps up with a fast finger; undo works 20 times; closing the page in the middle doesn't lose it; an unshared drawing never shows on somebody else's phone.

**More from the real server:**

- The title goes in the address when saving a new one, so use `encodeURIComponent`.
- Only the first save is `POST`. Every save after that is `PUT` to the same drawing.
- Keep the copy on the phone small enough to fit. `street.keep` holds only a few MB.

## Part 5: The paper

GOGGLES:
LENS:

**Build:** the drawing screen only: colors, 3 brushes, eraser, fill, undo, redo, start over, and a copy kept on the phone after every stroke.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | Nothing. This part never talks to the server. | The paper can load a picture, hand over a PNG, and say when it changed |

**Easy to miss:**
- Same drawing, same shape on every phone: use one fixed size inside and scale it to fit.
- A second finger or a palm shouldn't draw a line across the page.
- Turning the phone sideways keeps the drawing.
- Fill has to stop at lines, even soft edged ones, and not freeze the phone.
- "Start over" can be undone.

**Done when:** it keeps up with a fast finger, undo works 20 times, the page never scrolls or zooms while drawing, and closing it in the middle loses nothing.

## Part 6: Your drawings

GOGGLES:
LENS:

**Build:** the string of drawings, "Everybody's", saving by itself, renaming, sharing, deleting, editing an old one, no signal, and Drawing turned off.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 5 | every drawings request except pages | Drawing finished. The board and posters can use real drawings. |

**Easy to miss:**
- Don't save an empty page.
- One save at a time. If they draw during one, save again after.
- Delete stops the saving first.
- Your own shared ones are in "Everybody's" too.
- Sharing off says it comes down from rooms and the board.
- If the phone is full, say so and keep the drawing on the screen.

**Done when:** a new drawing shows up on the string without pressing save, and only shared ones are in "Everybody's".

---

# Building 4: My Room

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
- Everybody starts in a `sky` room with `wall-sky`. A room can be `sky` or any of the 8 people's colors, so the color picker shows 9. `sky` is only for rooms, never for a person's own color.
- Everybody starts with 1,000 coins, which is enough for everything built in. They can still run out once the parent adds more. `NOT_ENOUGH_COINS`: show how many more they need, and "Play games to earn coins".
- Most in a room: 60 things and 12 posters. Most on a sticker page: 100.
- **Stickers:** star, heart, rainbow, sun, moon, flower, puppy, kitten, butterfly, dinosaur, car, pizza. Save those words.
- **Stickers go by the Drawing switch.** If `street.features.drawings` is off, leave out the Stickers button and drawing posters.
- Sticker pages are private. There's no way to visit them.

**The whole building is done when:** the 6 year old can put a plant in their room without help; it's the same on another phone; buying takes the coins once even with a double tap; a visitor can't change anything.

**More from the real server:**

- Buying something they already own gives 409 `ALREADY_OWNED` and takes no coins. After a double tap, treat it as bought.
- Free things already say `isOwned: true`. Prices are 0, 25, 50, 100 and 250.
- The same thing can be in the room more than once.
- **The phone holds the edges, not the server.** It takes any `size` above 0, and even an `x` or `y` past the edge. Keep each whole thing inside the room when it's placed, moved or made bigger, and pick a smallest and biggest that look right. If a saved one is already past the edge, show it at the edge so it can still be tapped.

## Part 7: The room and decorating

GOGGLES:
LENS:

**Build:** your room, all 15 pieces of art, placing, moving, resizing, bringing to the front and putting away, the wall, the color, and saving.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | `GET /rooms/:me`, `PUT /rooms/me`, `GET /coins/items` for what they own | A room that can be shown with or without decorating. Part 8 visits with it. |

**Easy to miss:**
- The whole thing stays inside the room, not just its middle.
- Something small behind something big still has to be reachable.
- Changes save a moment after they stop. The last one wins.
- At 60 things, say the room is full before they try.
- A room full of twinkling lights and TVs can't make the phone slow.
- A color or `art` you don't know shows something plain, never a blank room.

**Done when:** a 6 year old can put a plant in the room without help, and it's still there after closing and opening.

## Part 8: Posters, visiting and notes

GOGGLES:
LENS:

**Build:** posters from a photo or a drawing, everybody's houses, looking around, leaving and removing sticky notes, and clearing your dot.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 7, and pretend drawings | posters, notes, other people's rooms, `GET /drawings`, `POST /notices/read` | A finished room and visiting |

**Easy to miss:**
- When visiting, there's no Decorate, Shop or Stickers. Show whose house it is.
- Paused people's houses don't show up in Visit.
- At 12 posters, say so before they pick a picture.
- Notes are up to 200 characters. Lots of notes can't cover the whole room.
- A visitor only gets a remove button on their own notes. The parent gets one on all of them.

**Done when:** a visitor can leave a note but has nothing to move or change.

## Part 9: Shop, coins and your picture

GOGGLES:
LENS:

**Build:** the shop, your coins, buying, not having enough, and changing your own picture and color.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 7, so new things can be placed | `GET /coins/me`, buy, item picture, `PATCH /accounts/me` | A finished shop. `street.meChanged` gets called. |

**Easy to miss:**
- Things marked `isForSale: false` that they own still work in the room. They just aren't in the shop.
- An item with a picture (`hasPicture`) uses it. The 15 built-in ones use the drawn `art`.
- Not enough coins isn't an error. Show how many more.
- After changing their picture or color, call `street.meChanged(account)`.

**Done when:** buying asks first and takes the coins once, even with a double tap, and the new thing is ready to place.

## Part 10: Sticker book

GOGGLES:
LENS:

**Build:** pages, placing stickers, turning, resizing, peeling off, saving by itself, and My Room turned off. Leave stickers out when Drawing is off.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 7 for the button, and `street.features.drawings` | pages: list, save, delete | My Room finished |

**Easy to miss:**
- A page needs a title, up to 80 characters. Start with "Page 1".
- 100 stickers is the most. Say so before they tap.
- Turning is by buttons, a bit at a time. No two finger twisting needed.
- Stickers stay on the page, even turned or made bigger.

**Done when:** a page looks the same after closing and opening, and a 6 year old can add a sticker without reading.

---

# Building 5: Journal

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
- **For now a page needs words.** With only a mood, keep it on the phone and say "Add a word to save it."

**The whole building is done when:** it's all there after closing the page in the middle of a sentence; after Switch person, nothing is left, even with Back; writing the same page on two phones never loses either one.

## Part 11: Pages and writing

GOGGLES:
LENS:

**Build:** the stack of pages, older ones, a new page, the mood faces, writing, saving by itself, and deleting.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | List, `before`, save, delete | Everything goes through one place that saves, so Part 12 can add to it |

**Easy to miss:**
- `basedOn` is `null` the first time, then the `updatedAt` from the last answer. Never the phone's own clock.
- One save at a time. If they write during one, save again after it comes back.
- **Delete stops the saving first**, and waits for one already on its way. Otherwise the page comes back.
- Only spaces counts as no words.
- A page with no words and no mood isn't kept.
- No mood is fine. It's `null`.
- Show how many letters are left only when it gets close to 20,000.

**Done when:** writing and closing in the middle of a sentence loses nothing, and a deleted page stays gone.

## Part 12: When things go wrong

GOGGLES:
LENS:

**Build:** the same page on two phones, stuck pages, "Your PIN was changed", no signal, Journal turned off, and leaving nothing behind.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 11 | `CHANGED_ELSEWHERE`, `pinResetAt`, `cannotOpen` | Journal finished |

**Easy to miss:**
- `CHANGED_ELSEWHERE` also happens when the page was deleted on the other phone. Then there's only one side to show: keep it as a new page with a new `id`, or let it go.
- To see the other phone's version, load the list again.
- The first time they ever open the journal, there's no last time yet, so don't show the PIN message.
- `close()` empties the box. Words that didn't save stay on the phone under this person only.
- Nothing from a page goes in the page title or the address.

**Done when:** the same page changed on two phones never loses either one, and after Switch person nothing is left to see.

---

# Building 6: Games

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

**The whole building is done when:** two phones can finish a game even if one closes in the middle; the computer game works; a double tap moves once; winning feels like a big deal.

**More from the real server:**

- Winning pays 15 and everybody else gets 10. It's in `coinsEarned` when the game is `finished`.
- The most coins in a day is 100. Quitting pays nothing.
- When it's over, `turn` is `null` and `legalMoves` is empty.
- In a computer game, `moveCount` goes up for the computer's moves too, so always use the newest one.
- Computer players are called "Bot", or "Bot 1" to "Bot 3" in Color Cards. `bots` can be 1 to 3 there.
- On one phone, the first name is seat 0. Names are up to 32 characters.
- The list has every game still going and the newest 20 finished ones.
- A `game:<id>` dot with `kind: "game_over"` means a family game finished.

## Part 13: Lobby and starting a game

GOGGLES:
LENS:

**Build:** the list, New game, picking the game, picking who, names for one phone, and ending a game.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | List, start, end, `/notices` | A list of games where adding one is one more piece: `{ kind, name, draw(view, game), pick }` |

**Easy to miss:**
- Picking goes: which game, then family, computer or this phone, then who or how hard.
- A double tap on Start makes one game. Keep the same `id` if it has to be sent again.
- Leave out paused people. If somebody has Games off, you only find out from `PLAYER_NOT_AVAILABLE`.
- Games not built yet don't show.
- Ending asks first and says nobody gets coins.
- No games yet should make you want to start one.

**Done when:** every kind of game can be started and found again in the list, with "Your turn" first.

## Part 14: Connect Four and finishing

GOGGLES:
LENS:

**Build:** the game screen every game uses (whose turn, checking, waiting, sending a move, winning, tying, quitting, coins), and Connect Four.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 13 | Moves, `?after=`, `/notices/read` | A game screen that only needs a board drawn for each new game |

**Easy to miss:**
- Tap a column to see where it lands, then it drops. A full column isn't in `legalMoves`, so it can't be picked.
- Lock the board from the tap until the answer comes back.
- If sending fails, take the piece back and offer Try again with the same `number` and move.
- They leave in the middle and come back: show the board as it is now, without replaying it.
- If the other person quit, say it ended. The server doesn't say who.
- Losing should still feel okay for a 6 year old.
- Red and yellow aren't enough for everybody. Give the pieces a shape too.

**Done when:** a whole game can be played each way, a double tap moves once, and winning feels like a big deal.

# Checkers and Color Cards

Still in `games.html`.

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

## Part 15: Checkers

GOGGLES:
LENS:

**Build:** the board, picking a piece, moving, jumps, double jumps, and kings.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 14 | The same as Part 14 | Checkers finished |

**Easy to miss:**
- Flipping for seat 1 is only how it looks. The `path` you send isn't flipped.
- Two paths can start the same way. Keep showing the choices until only one is left.
- A tap on another one of your pieces changes the pick.
- Squares are about 42 px at 360 px wide, so let taps near a piece count.
- Kings need a crown, not just a color.

**Done when:** a double jump works by tapping, and it's clear when a jump has to be taken.

## Part 16: Color Cards

GOGGLES:
LENS:

**Build:** your hand, the pile, playing, drawing, keeping, wilds, what just happened, and passing the phone.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 14 | The same as Part 14 | Color Cards finished |

**Easy to miss:**
- A wild is in `legalMoves` four times, once for each color. Show it once, then ask for the color.
- After drawing a card they can play, `drawnCardId` says which one. They can play it or keep it.
- 2, 3 or 4 players all have to fit, with names and how many cards are left.
- In a 4 player computer game, three turns can happen in one answer. Only the last one is in `lastAction`, so show the new pile and card counts and don't make up the rest.
- On this phone, nothing about the next hand shows until they tap "I'm ready". That includes going back and opening it again.

**Done when:** a wild asks for a color, 10 or more cards still fit, and nobody sees somebody else's cards.

# Battleship

Still in `games.html`.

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

## Part 17: Battleship: placing

GOGGLES:
LENS:

**Build:** the board with a layout already on it, Shuffle, moving, turning, Ready, and waiting for the other person.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 14 | The same as Part 14 | A board that can be drawn big or small, used in Part 18 |

**Easy to miss:**
- Shuffle is made on the phone. The server gives one layout and doesn't make another.
- Ships can touch, but not overlap or stick out. The server says `ILLEGAL_MOVE` if they do.
- Send all 5, each with its `length`.
- Turning a ship near the edge moves it in so it fits.
- Seat 0 places first, then seat 1. The other one waits.
- The layout isn't on the server until Ready. Keep it on the phone.

**Done when:** the 6 year old can start with Shuffle and Ready, and a bad layout can't be sent.

## Part 18: Battleship: shooting

GOGGLES:
LENS:

**Build:** the big board, Fire, hits, misses, sinking, your own small board, and passing the phone.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 17 | The same as Part 14 | Games finished |

**Easy to miss:**
- One shot each, even after a hit.
- Against the computer, the answer has its shot too. Show yours, wait a beat, then show theirs.
- Squares already shot can't be picked.
- Hit and miss need different shapes, not only colors.
- On this phone, cover both boards between turns.
- Your ships never show on the other person's turn, even for a moment.

**Done when:** a wrong tap can be fixed before Fire, and a whole game can be played each way.

---

# Building 7: Music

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

**The whole building is done when:** it keeps playing while walking around the street; skipping ahead works on an iPhone; the next song plays with the screen locked; making a playlist never needs dragging.

## Part 19: Songs and the player

GOGGLES:
LENS:

**Build:** the song list, favorites, the small and big player, play, pause, next, back, skipping ahead, shuffle and repeat.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | Songs, audio, favorite | `PLACE.player`, which works without the screen |

**Easy to miss:**
- For testing, make the sound on the phone. No real songs in the file.
- Shuffle plays every song once before any again.
- `artist` can be empty. Long titles are cut short.
- A song that's gone or won't load gets skipped, and three in a row stops.
- Loading looks different from playing.

**Done when:** you can play, skip ahead and shuffle, and a broken song doesn't stop everything.

## Part 20: Playlists, and playing everywhere

GOGGLES:
LENS:

**Build:** playlists, the small player on every screen, lock screen buttons, and stopping when it should.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 19 | Playlists | Music finished. The street uses `PLACE.player`. |

**Easy to miss:**
- Songs are added, taken out and moved up or down with buttons.
- Send the whole playlist every time. It can be empty.
- If a song in it is gone, saving gives `NOT_FOUND`. Load the songs again, take it out, and save again.
- The small player can't cover the last song in the list.
- `close()` empties the screen but leaves the music. `player.stop()` stops everything and forgets what was playing.
- In the test page, `street.leave()` should leave it playing, with a way to call `stop()`.

**Done when:** it keeps playing after leaving, `stop()` really stops it, and the next song starts with the screen locked.

---

# Building 8: Something broke

**A repair truck with its lights blinking.** `id: "broken"`. For everybody.

Pick which building, and say what happened. Typing is optional, so the 6 year old can just pick one. Under that, the ones you sent, and if they're fixed.

| Do | Ask | Get back |
|---|---|---|
| Send | `POST /broken` `{ id, text, screen }` | `report`. `text` can be empty, up to 500. |
| Yours | `GET /broken/mine` | `reports: [{ id, reporterId, text, screen, isFixed, fixedAt, createdAt }]` |
| Clear a "fixed" dot | `POST /notices/read` `{ "key": "fixed:<id>" }` | One for each, when they look |

## Part 21: Telling the parent

GOGGLES:
LENS:

**Build:** picking what broke, saying what happened, sending, the ones you sent, and which are fixed.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | Send, yours, `/notices/read` | Something broke finished |

**Easy to miss:**
- `screen` is the building's id, like `chat`, or `other`.
- This is where somebody goes when things are already going wrong, so it has to work when other buildings don't.
- Also works for the 6 year old: tap a building, tap Send.
- No signal keeps it on the phone, with Try again.
- The parent can use it too.

**Done when:** it can be sent with two taps, and a fixed one looks happy.

---

# Building 9: Parent stuff

**A little office with a desk lamp.** `id: "parent"`. Only for the parent.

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

**The whole building is done when:** the parent can add a kid, change a PIN, turn off Arcade for one kid, and add a song from a phone; a kid never sees Parent stuff; losing signal halfway through 10 songs only needs the missing ones sent again.

## Part 22: People and what's on

GOGGLES:
LENS:

**Build:** the first screen with everything on it, adding a kid, changing one, a new PIN, unlocking, pausing, removing, and the switches.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | `/accounts/admin/people`, `/switches`, `GET /accounts/profiles` | The first screen, with room for the rest |

**Easy to miss:**
- If `street.me.role` isn't `admin`, show nothing and leave. The server checks too.
- At 5 people, say it's full instead of showing Add.
- Pausing says they'll be logged out and can come back anytime.
- A PIN is typed twice, and never shown again after it's saved.
- The parent isn't in the switches list. Theirs are always on.
- A switch flips back if saving it didn't work.
- Changing the parent's own picture calls `street.meChanged(account)`.

**Done when:** adding a kid, changing a PIN and turning off one building for one kid each take under a minute on a phone.

## Part 23: Songs, games and the shop

GOGGLES:
LENS:

**Build:** adding, changing and removing songs, arcade games and covers, hiding games, and shop things.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 22 | Music, arcade and coins, as the parent | One uploader that all three use |

**Easy to miss:**
- Everything in the address gets `encodeURIComponent`, file names too.
- Fill in the title from the file name. They can change it.
- Files go one at a time, each with its own `id`. Try again only sends the ones that didn't make it.
- `street.send` can't say how far along it is, so show waiting, sending, done or didn't work for each file.
- Too big or the wrong kind is caught before sending.
- Keep the page open message while it's sending.
- Hiding a game: from everybody (`isHidden`), or some kids (`hiddenFrom`).

**Done when:** 10 songs can be added at once, and losing signal halfway only needs the missing ones sent again.

## Part 24: Broken stuff and space

GOGGLES:
LENS:

**Build:** the list of what broke, marking it fixed, deleting, and how full it is.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 22 | `/broken`, `/files/usage` | Parent stuff finished, with a button for Backup |

**Easy to miss:**
- Show who, which building, when and what they said. Empty words are normal.
- Somebody who was removed still needs some name.
- `byKind` has `song`, `game`, `image` and `save`, in bytes. Show MB or GB.
- Backup opens with `street.leave()` for now. Claude connects it.

**Done when:** one glance shows what's broken and how full it is.

---

# Building 10: First day

**An empty street with the lights off, and one lamp coming on for each person.**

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

**The whole building is done when:** a brand new site can go from nothing to everybody's houses on one phone in a few minutes, and a wrong code doesn't lose anything typed.

**More from the real server:**

- Setup answers with `accounts` but doesn't log anybody in. After Done, `street.leave()` goes to the houses, and the parent logs in there.
- A PIN that isn't 4 digits gives 400 `INVALID_PIN`.
- The recovery code works once. It only changes the parent's PIN.

## Part 25: Setup and a forgotten PIN

GOGGLES:
LENS:

**Build:** the four steps, the forgotten PIN screen, and showing how to put it on the home screen.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | `/accounts/setup`, `/accounts/recover` | First day finished, with a button for "Put a backup in" that Claude connects to Part 27 |

**Easy to miss:**
- Nobody is logged in here. `street.me` is `null` and `street.people` is empty.
- `street.start` says which screen to open: `"setup"`, `"recover"` or `"homescreen"`.
- Never keep codes or PINs on the phone. Names and pictures are fine.
- Back goes one step and keeps everything.
- A lost answer after Done: send it again. `SETUP_DONE` means it worked.
- Two people can have the same picture or color, but say so if it's the same name.

**Done when:** one phone can go from nothing to everybody's houses, and a wrong code loses nothing.

---

# Building 11: Backup

**A moving truck.**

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

**The whole building is done when:** a backup put into an empty test site gives back the same people, chats, drawings and songs; stopping halfway and starting again works.

**More from the real server:**

- `/backup/files` gives `files: [{ id, kind, originalName, contentType, sizeBytes, ... }]` and `nextCursor`. Keep each whole record. It gets sent back exactly like that.
- There are 32 parts, and the list says which are private. Use the list, never your own copy of the names.
- A wrong or damaged part gives 400 `INVALID_BACKUP`. So does a private part when `PRIVATE_SECRET` isn't the same as before.

## Part 26: Saving one

GOGGLES:
LENS:

**Build:** picking a folder, saving every part and file, how far along it is, stopping and starting again, and the finished file.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | `/backup/parts`, `/backup/files` | A folder that Part 27 can read |

**Easy to miss:**
- Files come from `fetch(street.link(path))`, not `street.ask`, because they don't come back as JSON.
- Picking a folder uses `showDirectoryPicker`. If the browser doesn't have it, say "Do this on a computer with Chrome or Edge."
- Take the finished file away first when saving into the same folder again.
- A file counts as done only when its size is right.
- Write down the date, the version, and how many rows and files.
- Try again waits a little longer each time, and never skips one quietly.

**Done when:** stopping halfway and starting again only gets what's missing, and a backup that didn't finish says so.

## Part 27: Putting one back

GOGGLES:
LENS:

**Build:** picking the folder, checking it, the people, logging in, the files, the parts, and what got skipped.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 26 | `/backup/people`, `/accounts/login`, `/backup/files`, `/backup/parts/:name` | Backup finished |

**Easy to miss:**
- Check the finished file before sending anything.
- This starts with nobody logged in (`street.start` is `"restore"`). After the people are in, ask which one is the parent and for their PIN: `POST /accounts/login` `{ accountId, pin, deviceId }`, with `street.newId()` for `deviceId`. It's the PIN from when the backup was made.
- Private pages are sent back as `{ sealed }`, exactly as they were saved.
- Rows go 20 at most at a time.
- If it stops, starting over from the top is safe.
- It only goes into an empty site. It never mixes with one that's being used.
- Finish with `street.leave()`.

**Done when:** a pretend backup goes in, stops halfway, starts again and finishes, and anything skipped is shown.

---

# Building 12: Arcade

**The purple arcade: dark inside, with glowing cabinets.** `id: "arcade"`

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

**The whole building is done when:** save on one phone and keep going on another; locking the phone loses a minute at most; the 6 year old can start, play and exit alone; exiting really stops the sound.

**More from the real server:**

- A save answers with `save: { id, kind, number, core, createdAt }`. That `number` is the next `basedOn`.
- `SAVE_CONFLICT` is a 409, and `newest` has the same shape.

## Part 28: The shelf

GOGGLES:
LENS:

**Build:** the cabinets, covers, recently played, favorites, and nothing there yet.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | Shelf, cover, favorite | A cabinet that opens a game |

**Easy to miss:**
- A game is only in one spot, even if it's a favorite and recently played.
- Kids never see hidden ones, and nothing hints at them. The parent does, marked hidden.
- No games yet: "Ask your grown-up to add some games."
- Long titles still fit on the cabinet.

**Done when:** the 6 year old can find and open a game by its picture.

## Part 29: Playing and saving

GOGGLES:
LENS:

**Build:** the screen with the game in it, touch buttons, the menu, saving, loading, two phones, and leaving. With the fake game.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 28 | Played, saves | Arcade finished. Claude puts the real emulator in and tries it on phones. |

**Easy to miss:**
- Put everything about the emulator behind one small piece with start, pause, get save, load save, mute and stop. The fake game fills it now, and the real one fills it later.
- Holding two buttons at once has to work, and sliding between them.
- A finger sliding off lets go of the button. So does leaving the page.
- `basedOn` is kept for each kind separately.
- Get a save's file with `fetch(street.link(path))`, not `street.ask`, because it isn't JSON.
- When they leave, finish or keep the last save before the frame goes away.
- One save at a time for each kind.
- Loading a save spot asks first, because it goes back in time. An empty one can't be loaded.
- Starting a game stops the music. Claude connects that, so leave a spot for it.

**Done when:** the fake game keeps going on "another phone", two phones never wipe each other out, and exiting stops it for real.

---

# The starting page

Copy this for each new building, and build inside it.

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
    start: null,   // First day and Backup only: which screen to open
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
    keep(name, value) {
      const key = (this.me?.id ?? "nobody") + ":" + name;
      try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); return true; }
      catch { return false; } // the phone is full
    },
    kept(name) { return JSON.parse(localStorage.getItem((this.me?.id ?? "nobody") + ":" + name) ?? "null"); },
    // Going one screen deeper. onBack runs when they go back, with either Back button.
    deeper(onBack) { backs.push(onBack); history.pushState({}, ""); },
    back() { history.back(); },
    title(text) { document.getElementById("title").textContent = text; },
    // All the way back to the street.
    leave(why) {
      backs.length = 0;
      PLACE.close();
      document.getElementById("place").textContent = why === "closed" ? "That's closed right now" : "(back on the street)";
    },
    // After PATCH /accounts/me works.
    meChanged(account) { Object.assign(this.me, account); Object.assign(this.people.find((p) => p.id === account.id), account); },
  };
  const backs = [];
  addEventListener("popstate", () => { const go = backs.pop(); if (go) go(); });
  document.getElementById("back").onclick = () => { if (backs.length) street.back(); else street.leave(); };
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
