# Chunk 1: Chat, Family Board, Drawing, My Room

This file is everything the builder gets. There is nothing else to look at, so if something isn't in here, ask instead of guessing.

A private website for one family is already running behind the scenes, and its home screen (a street of buildings) is done. You are making the insides of the first four buildings.

## The parts

| Part | Building | What gets built |
|---|---|---|
| 1 | Chat | Chat list, open a chat, talk |
| 2 | Chat | Reactions, hiding a message, older messages, no signal |
| 3 | Family Board | The board, pinning words |
| 4 | Family Board | Photos, drawings, reactions, deleting |
| 5 | Drawing | The paper: colors, brushes, undo |
| 6 | Drawing | Saving, your drawings, sharing |
| 7 | My Room | The room and decorating it |
| 8 | My Room | Posters, visiting, sticky notes |
| 9 | My Room | Shop, coins, your picture |
| 10 | My Room | Sticker book |

## How this goes

- Build only the part you're told to. Then stop and wait.
- Each building is one HTML file. Parts add to that building's file and keep what already works.
- Give back the whole file every time, never just the changes.
- Finish by saying what works, what you didn't try, and anything you had to guess.
- In a new chat, you'll get this file plus the building's HTML so far.

---

# The map

How the pieces fit. Everything here was checked on the real server.

## The layers

| Layer | Does | Who makes it |
|---|---|---|
| Server | Keeps everything, decides what's allowed, counts coins | Done |
| Street | Login, who's here, what's turned on, talking to the server, the back button | Claude |
| Building | One place: its screens, its timers, what's typed but not sent | You |

- A building only talks to `street`. Never to the server directly, and never to another building.
- Logging in is the street's job. A building only opens for somebody who's already logged in.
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
| Your picture and color | Everybody | You | |

**On the phone:** only things that haven't reached the server yet, like half-typed words, unsent messages and unsaved drawings. Clear them once the server says yes. The server's copy wins for everything else.

`street.keep` already keeps each person's stuff apart, but not each building's. Start every name with the building's id: `chat:draft:family`, `drawings:copy:d1`.

## Where buildings touch

```
Drawing ──pin it──────▶ Family Board
Drawing ──hang it─────▶ My Room (poster)
Drawing switch ───────▶ My Room (stickers and drawing posters)
Shop ──bought things──▶ My Room (decorating)
My Room ──new picture─▶ the street, then every building
```

| When this happens | This happens too |
|---|---|
| A drawing is pinned or hung | It becomes shared, so it shows in "Everybody's" |
| A drawing is unshared | Posters of it are gone for good. Board posts stay, with `pictureGone: true`. |
| It's shared again | The board picture comes back. The poster doesn't. |
| A drawing is deleted | Posters are gone, and the board shows an empty frame for good |
| Somebody else's shared drawing | You can look at it, but pinning or hanging it gives 403 `NOT_YOUR_DRAWING` |
| My Room is off for somebody | They can't go in any room or the shop. Others can still visit theirs. |

**One catch on the board:** "anything new?" does **not** notice when a pinned drawing is unshared, deleted or redrawn. It says `changed: false`. So leave `rev` off when the board opens and when they come back to the page. If a picture won't load, show the empty frame.

## Sending something again

The same `id` never saves twice, but **the first version is the one that's kept**. Sending `one`, then `two` with the same `id`, still gives back `one`.

- Not sure it went through: send the exact same thing with the same `id`.
- Words changed after a failed try: use a new `id`.
- Drawings: hold on to exactly what was sent. When the first `POST` works, compare. If they drew more since, `PUT` the newer picture right after.
- Buying: just send it again. `ALREADY_OWNED` means the first one worked.
- Deleting: `NOT_FOUND` the second time means it's already gone. Treat it as done.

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
| Drawing, My Room, Shop, Stickers | Only when opened |

## Build order

```
1 ─▶ 2     Chat
3 ─▶ 4     Family Board (4 picks from drawings)
5 ─▶ 6     Drawing      (6 makes the real ones)
7 ─▶ 8     My Room      (8 picks from drawings)
└─▶ 9      Shop         (sells what 7 places)
10         Stickers
```

The two buildings that pick from drawings use pretend drawings until then. On the real street the picker says there are no drawings yet, so nothing gets stuck waiting.

---

# For every builder

## Who it's for

One parent and three kids, ages 6, 8 and 11, on phones. The 6 year old can't read much. The 11 year old can't think it's a baby site.

**Fun comes first.** The street is a neighborhood at night with neon signs. Each building should feel like walking inside that place, not like a form or an app menu. Draw with CSS and SVG.

## What to make

**One HTML file that works by itself**, for one building. Start from the page at the bottom of this file. No libraries, no internet.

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

**Pictures people can pick:** `fox`, `owl`, `panda`, `lion`, `dragon`, `unicorn`, `rocket`, `star`, `cat`, `bear`, `frog`. `street.face("fox")` gives the emoji.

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

**Done when:** a new note gets pinned at the top, an empty board looks inviting, and a full one scrolls smoothly.

## Part 4: Photos, drawings and reactions

GOGGLES:
LENS:

**Build:** pinning a photo (shrunk first), pinning a drawing (saying it gets shared), pictures up close, reactions, deleting, an empty frame, no signal, and the Board turned off.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 3, and pretend drawings | photo `POST`, `drawingId`, picture link, reaction, delete, `GET /drawings` | Family Board finished |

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

**Done when:** it keeps up with a fast finger, undo works 20 times, the page never scrolls or zooms while drawing, and closing it in the middle loses nothing.

## Part 6: Your drawings

GOGGLES:
LENS:

**Build:** the string of drawings, "Everybody's", saving by itself, renaming, sharing, deleting, editing an old one, no signal, and Drawing turned off.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 5 | every drawings request except pages | Drawing finished. The board and posters can use real drawings. |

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
- **Draw these 12.** `art` says which. Walls: `wall-sky`, `wall-meadow`, `wall-stripes`, `wall-ocean`, `wall-space`, `wall-castle`. Things: `dec-plant`, `dec-poster` (a star poster), `dec-rug`, `dec-lamp` (a paper lantern), `dec-bookshelf`, `dec-telescope`. If you don't know the `art`, show a plain box with the name.
- Everybody starts in a `sky` room with `wall-sky`. The other colors are the 8 in "Colors" above.
- Kids start with 50 coins. `NOT_ENOUGH_COINS`: show how many more they need, and "Play games to earn coins".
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

**Build:** your room, all 12 pieces of art, placing, moving, resizing, bringing to the front and putting away, the wall, the color, and saving.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Nothing | `GET /rooms/:me`, `PUT /rooms/me`, `GET /coins/items` for what they own | A room that can be shown with or without decorating. Part 8 visits with it. |

**Done when:** a 6 year old can put a plant in the room without help, and it's still there after closing and opening.

## Part 8: Posters, visiting and notes

GOGGLES:
LENS:

**Build:** posters from a photo or a drawing, everybody's houses, looking around, leaving and removing sticky notes, and clearing your dot.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 7, and pretend drawings | posters, notes, other people's rooms, `GET /drawings`, `POST /notices/read` | A finished room and visiting |

**Done when:** a visitor can leave a note but has nothing to move or change.

## Part 9: Shop, coins and your picture

GOGGLES:
LENS:

**Build:** the shop, your coins, buying, not having enough, and changing your own picture and color.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 7, so new things can be placed | `GET /coins/me`, buy, item picture, `PATCH /accounts/me` | A finished shop. `street.meChanged` gets called. |

**Done when:** buying asks first and takes the coins once, even with a double tap, and the new thing is ready to place.

## Part 10: Sticker book

GOGGLES:
LENS:

**Build:** pages, placing stickers, turning, resizing, peeling off, saving by itself, and My Room turned off. Leave stickers out when Drawing is off.

| Needs | Talks to | Leaves for later |
|---|---|---|
| Part 7 for the button, and `street.features.drawings` | pages: list, save, delete | My Room finished |

**Done when:** a page looks the same after closing and opening, and a 6 year old can add a sticker without reading.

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
      const key = this.me.id + ":" + name;
      try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); return true; }
      catch { return false; } // the phone is full
    },
    kept(name) { return JSON.parse(localStorage.getItem(this.me.id + ":" + name) ?? "null"); },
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
