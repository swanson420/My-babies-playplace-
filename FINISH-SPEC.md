# Finishing the site

The 12 buildings are made and joined. This is everything left: 6 small parts for the builder, then a short list for Claude.

## For the parent

Give the builder this file and the 5 building files it changes: `rooms.html`, `games.html`, `chat.html`, `journals.html` and `arcade.html`. They're in `web/buildings/`.

| Part | File | What changes | Ready? |
|---|---|---|---|
| 30. Move things in My Room | `rooms.html` | Hold it, slide it, let go | Yes |
| 31. Move stickers | `rooms.html` | The same, in the sticker book | Yes |
| 32. Who ended a game | `games.html` | "Ended by Kid 1" | Your yes or no |
| 33. Take down a message | `chat.html` | You can remove one for everybody in the family chat | Your yes or no |
| 34. Just a mood | `journals.html` | Save a journal page with only a mood | Your yes or no |
| 35. Arcade, ready for real games | `arcade.html` | Everything around the game | After real games run well on the kids' phones |

Cross out 32, 33 or 34 if you don't want them. Nothing else needs them. 35 has to be done before going online, because Step 14 waits for the real arcade.

**What waits for what**

```
30 ─▶ 31                                        same file, same code
32, 33, 34 ─▶ Claude's server side ─▶ on the site together
Your phone try ─▶ 35 ─▶ real emulator in the practice copy ─▶ kids' phones ─▶ online
```

**Your phone try:** open the EmulatorJS demo page on each kid's phone, and play one Super Nintendo game and one Game Boy Advance game from that phone. Does it run smoothly, is there sound, and do two buttons work at once?

**Already done, so nobody builds it again:** adding games in Parent stuff. It takes `.sfc`, `.smc`, `.gba`, or a `.zip` with them inside, 40 MB at most for each game. The zip gets opened on the phone. Only the game is sent, so the Arcade, the emulator and the backup never see a zip.

If an older file here says something different, this one is right.

---

# For the builder

## How this goes

- You're changing finished files, not starting over. **Keep everything that already works.**
- Go in order, one part at a time. Pick GOGGLES and a LENS where they're blank. A part is finished when its "Done when" is true. Then go to the next one without stopping.
- Give back the whole file every time, as a real `.html` download.
- At the end, say what works, what you didn't try, and anything you had to guess.
- If something isn't in here or in the building file, ask instead of guessing.

## Still true

- One parent and three kids, ages 6, 8 and 11, on phones. The 6 year old can't read much.
- Each building is one file that works by itself. No libraries, no internet. Everything real is in the `building` script, and its CSS rules start with `#place-<id>`. Pretend answers stay in the pretend script.
- The building talks through `street`, the way the file already does. Don't change what it sends unless the part says so.
- Works at 360 px wide with no sideways scrolling. Buttons are at least 48 px and text at least 16 px. Every button has a picture and a word.
- Things save by themselves. Back never loses anything. No signal: keep it on the phone, show Try again.
- Names and messages are shown as text, never as HTML.
- `close()` stops every timer, sound and listener. Anything that comes back after `close()` is ignored.

**One old rule changes:** it used to say dragging is never needed. In My Room and the sticker book, dragging is now how things move. Everywhere else the old rule stays.

---

> **Where it's at:** Parts 30, 31, 32 and 35 are built, checked and in `web/buildings/`. 32 shows names once the server sends `endedBy`. Parts 33 and 34 are built but not in yet, because they need the server side first (see "For Claude", 2).

# Part 30: Move things in My Room

GOGGLES:
LENS:

**File:** `rooms.html`

**Now:** you tap a thing in the tray, then tap the room where it goes. To move it, you tap it, then tap somewhere else.

**Build:**

1. **Tap a thing in the tray and it shows up in the room right away**, in the middle, picked. If something is already in the middle, put it a little to the side so it can be seen.
2. **Press it, slide it, let go.** It stays under the finger the whole way and stays where it's dropped. It starts moving as soon as the finger does, with no waiting.
3. While it's held, it lifts a little (slightly bigger, with a shadow), so a kid can tell they have it.
4. Posters move the same way.
5. A tap without sliding still picks it, and Smaller, Bigger, Front, Put away, Remove and Done still work.
6. Tapping an empty spot just lets go of what's picked. **Take out tapping the room to place or move things**, and the words that say to do it.

**Easy to miss:**
- **Sliding can never scroll or refresh the page.** The room needs `touch-action: none` while decorating. Only the room, because the trays still have to slide sideways.
- The screen gets drawn again after every change, which drops whatever the finger is holding. While sliding, move only that one thing. Draw again after they let go.
- Keep the spot where the finger first touched. A thing can't jump so its middle is under the finger.
- The **whole thing** stays inside the room, using its real size on the screen. Making it bigger at the edge nudges it back in. Lights can be as wide as the room.
- Letting go after a slide also counts as a tap in the browser. That can't pick or unpick anything.
- One finger moves one thing. A second finger does nothing.
- If the phone interrupts (a call, the page hides, `pointercancel`), leave it where it is and save it.
- Sliding doesn't change what's in front. Only Front does.
- Things save a moment after they let go, never during. Posters send one `PATCH /rooms/me/posters/:id` `{ x, y }` when let go. If that fails, put the poster back and say so. Right now it says nothing.
- At 60 things, tapping the tray says the room is full and adds nothing.
- Nothing moves when you're visiting, or when you aren't decorating.
- It has to stay smooth with 60 things in the room.

**Done when:** a 6 year old can put a plant in the room and slide it to the corner without help; pulling straight down on it doesn't scroll or refresh; it's in the same place after closing and opening; and a visitor can't move it.

# Part 31: Move stickers

GOGGLES:
LENS:

**File:** `rooms.html`

**Build:** the same thing in the sticker book. Tap a sticker in the tray and it shows up on the page. Press it, slide it, let go. Use the same code as Part 30, not a copy.

**Easy to miss:**
- Everything in Part 30's list goes here too.
- A turned or bigger sticker still stays on the page, and turning it can't move it.
- Small stickers need a touch area of at least 48 px, even when the picture is smaller.
- At 100 stickers, say so and add nothing.

**Done when:** a sticker can be slid anywhere on the page, turned and made bigger, and the page looks the same after closing and opening.

---

# Part 32: Who ended a game

GOGGLES:
LENS:

**File:** `games.html`

**Build:** when somebody ends a game early, show "Ended by Kid 1", with their picture, on the finished game and in the list. If it was you, "You ended this game".

**From the server:** every game now has `endedBy`. It's a person's `id`, or `null`.

**Easy to miss:**
- `endedBy` is `null` for games that are still going, games that finished normally, and games ended before this was added. Then show what it shows now.
- The person might be paused. Their name still shows.
- Ending a game still gives nobody coins.
- Say it plainly. It shouldn't feel like telling on somebody.

**Done when:** Kid 1 ends a game, and Kid 2 sees "Ended by Kid 1" the next time it checks.

# Part 33: Take down a message

GOGGLES:
LENS:

**File:** `chat.html`

**Build:** in the **family chat only**, the parent gets a second choice next to "Hide message": "Remove for everybody". It asks first. Everybody else sees what they see now.

| Do | Ask | Get back |
|---|---|---|
| Remove for everybody | `DELETE /chat/family/messages/:messageId?for=everyone` | `{ ok: true }` |
| Finding out one was removed | The usual `GET /chat/family/messages?after=<rev>` | The message comes back as `{ "id": "...", "isRemoved": true }` |

**Easy to miss:**
- **A message with `isRemoved` has nothing else in it.** No sender, no words. Take it off the screen before trying to draw it, and don't leave a blank bubble.
- It can come back for a message this phone never had. Ignore it.
- If somebody is holding that message to react or hide it, close that menu.
- The chat list shows the next newest message instead.
- `NOT_FOUND` means it's already gone. Treat it as done.
- `ADMIN_ONLY` means a kid tried. Never show the button to a kid.
- "Hide message" stays the way it is. It only hides it for the person who tapped it. The two have to sound different, so nobody taps the wrong one.
- Private chats never show it, not even to the parent.

**Done when:** the parent removes a message and it disappears from a kid's open chat without them doing anything, and from the chat list.

# Part 34: Just a mood

GOGGLES:
LENS:

**File:** `journals.html`

**Build:** a page with only a mood saves. Take out "Add a word to save it".

**Easy to miss:**
- No words and no mood still isn't a page. Don't save it, and don't leave an empty one in the list.
- In the list, a mood-only page shows the mood big instead of a blank card.
- Erasing all the words but keeping the mood is a save, not a delete.

**Done when:** the 6 year old can open a new page, tap a mood, go back, and it's there.

---

# Part 35: Arcade, ready for real games

GOGGLES:
LENS:

**File:** `arcade.html`

**Wait for the parent to say real games run well on the phones.** Claude puts the real emulator in afterward. You get everything around it ready, still using the fake game.

**Build:**

1. **The fake game goes in the same shape as the real one.** Replace `createFakeEmulator` with `createMachine(box, game, battery, tell)`. Claude swaps the inside later, and nothing else should need to change.

| Piece | What it does |
|---|---|
| `game` | The game from the shelf: `id`, `title`, `console`. The machine gets the game file by itself, from `/arcade/games/:id/file`. |
| `box` | An empty element. The machine puts its own screen in it. |
| `battery` | A Blob of the game's own save, or `null`. **It goes in before the game starts, never after.** Real games only look for it when they turn on. |
| `tell.ready()` | It's loaded and waiting for a tap |
| `tell.playing()` | It started |
| `tell.batteryChanged()` | The game saved itself. Send `battery`. |
| `tell.broken(message)` | It couldn't start |
| `start()` | Play, or play again after `pause()` |
| `pause()` | Stop the picture and the sound |
| `setButton(name, isDown)`, `releaseAll()` | `UP DOWN LEFT RIGHT A B X Y L R START SELECT` |
| `mute(isMuted)`, `isMuted()` | |
| `await getSave(kind)` | A Blob, or `null` when there's nothing to save yet. `null` is never sent. |
| `await loadSnapshot(blob)` | For `auto` and the three spots, never `battery`. Gives `false` if it didn't work. |
| `stop()` | Gone for good: picture, sound and everything |
| `core` | Like `snes9x-4.2.3` |

2. **Loading.** A real game takes a few seconds. Show the cover and "Warming up…". After that, one big **▶️ Play**. Phones don't allow sound until somebody taps, so the tap has to be there every time. If it breaks, say so with Try again and Exit.
3. **Keep going is asked before playing, not on top of the game.** If there's an `auto` with the same `core`, show two big buttons: **▶️ Keep going** and **⏮️ From the start**.
4. **The buttons.** Upright: the game on top, buttons under it. Sideways: the game in the middle, buttons on both sides. Everything fits with no scrolling. Menu and Exit are away from the thumbs.
5. **The pad is one piece.** A thumb in the corner between up and right presses both.
6. **A game controller works with every button.**

| Controller button | Game button |
|---|---|
| 0 (bottom) | B |
| 1 (right) | A |
| 2 (left) | Y |
| 3 (top) | X |
| 4, 5 | L, R |
| 8, 9 | Select, Start |
| 12, 13, 14, 15, or the left stick | Up, Down, Left, Right |

**Easy to miss:**
- **Don't send `auto` until they've picked Keep going or From the start, and pressed a game button.** Right now, opening a game and leaving saves the title screen over where they were. The server only keeps the newest 2, so doing it twice loses their place.
- Picking a `battery` after "this phone's or the other one's?" means stopping the machine and making a new one with that save.
- A touch and a controller can hold the same button. It lets go when both do. Right now a controller that's plugged in cancels touches.
- Check the controller every frame, not every 100 ms.
- Real snapshots are about 400 KB to 800 KB. Saves kept on the phone must be squeezed first with `CompressionStream("gzip")`, or a few will fill it. Older phones don't have it, so keep those as they are, and remember which way each one was kept. Ones already waiting on a phone still have to load. Send the server the normal, unsqueezed save.
- If the phone is full, say so, and keep the game open until they choose to leave.
- Locking the phone or switching apps pauses the game and saves. Coming back shows ▶️ Play, and it doesn't start by itself.
- Turning the phone can't restart the game or leave a button stuck down.
- Holding a button can't select text, zoom, or open the phone's long-press menu.
- Exit works while it's still warming up.
- Loading a spot that doesn't work says so and keeps playing.
- `street.stopMusic()` is real now. Keep calling it when a game starts.

**Test button:** add slow loading, won't start, a save that changes, and phone full.

**Done when:** the fake game plays upright and sideways with two thumbs; opening and leaving 3 times doesn't lose their place; "another phone" keeps going from the same spot; locking the phone pauses it; and Exit stops everything, even while it's warming up.

---

# For Claude

Done here, not by the builder.

## 1. No refresh when pulling down

In `web/index.html`, turn off pull to refresh inside buildings with `overscroll-behavior`. Drawing and the Arcade buttons already have `touch-action: none`. Check every building that has something to hold or slide.

**Done when:** pulling down hard in My Room, Drawing and Arcade never refreshes, and normal scrolling still works in the rest.

## 2. The server side of Parts 32, 33 and 34

**33 and 34 can't go on the site before this.** Tried on the server as it is now: "Remove for everybody" says it worked, but the kids still see the message. A mood with no words is refused. 32 is safe either way.

Only the ones the parent keeps. The details are in `DECISIONS.md`, A, B and C.

- **32:** save who ended it, send `endedBy`, and give the other players a dot. Needs a new migration, starting at `0017`.
- **33:** `?for=everyone`, the parent only, the family chat only. Phones that already have it get `isRemoved`. Update `specs/06-chat.md`. Needs a migration: the row has to stay so phones can be told, but the words get erased, and the table doesn't allow empty words.
- **34:** accept words, a mood, or both. No migration, because the whole page is sealed as one piece.
- **Backup:** every new column gets added to that module's `backup.ts`, or it's left out without a word. New columns have to allow `null`, because that's what an older backup puts there.

## 3. The real emulator

**Only after the phone try at the top of this file goes well.** If one phone can't do it, Arcade gets turned off for that person and the rest keep it.

**In this order:**

1. Put the emulator in `web/emulator/`, and its rules in `web/_headers`.
2. Teach the practice copy (`tools/try.mjs`) its file types (`.css`, `.json`, `.data`), and to use `web/_headers`. It ignores that file now, so the practice copy wouldn't block other sites the way the real one does.
3. Put it inside `createMachine`, from Part 35.
4. Try it on the kids' phones in the practice copy. The parent adds the two games again each time, because it forgets everything when it stops.
5. Only then is the arcade done, and Step 14 can start.

Tried here with EmulatorJS 4.2.3, both cores, and tiny blank games, on a computer's Chromium. **Not tried:** a real game or a real phone.

| What happened | So |
|---|---|
| Both cores start, take button presses, pause, save and load | The plan works |
| Our game addresses don't end in `.sfc` or `.gba`, and it picks by the ending | Get the file first, and hand it over as a `File`: `.sfc` when `console` is `snes`, `.gba` when it's `gba`. The shelf doesn't say what the file was called, and `.smc` games go in as `.sfc`. |
| A GBA game that reads its save when it turns on missed one loaded after starting | Put the save in `/data/saves/mGBA/` or `/data/saves/Snes9x/` on `saveDatabaseLoaded`, before the game starts |
| Before a GBA game first touches its save, asking for it gives 128 KB of nothing | Never send a `battery` that's blank. Only send one that changed. |
| It keeps its own copy of the save on the phone, by the game's name. The next person to play that name gets it. | Name it with the person's id and the game's `id`, never the title. Two games can have the same title, and titles can be changed. Always start from the server's save, or empty if there isn't one |
| If a core is missing it tries somebody else's site, and on `localhost` it checks there for updates | The frame gets a Content-Security-Policy that only allows our site. Tried, and it blocked them. |
| It also starts, plays and saves over plain `http` at a home Wi-Fi address | The practice copy is good enough for trying it on phones |
| Its own menu opens over the game | Hide it. Ours is the only menu. |
| The npm package has no `emulator.min.js`. It works anyway, after looking for it and missing. | Build the small version, or turn on its plain-files setting |
| Snapshots were 823 KB for SNES and 430 KB for GBA | That's why Part 35 squeezes them |

Button numbers: B 0, Y 1, Select 2, Start 3, Up 4, Down 5, Left 6, Right 7, A 8, X 9, L 10, R 11.

It goes in `web/emulator/` with its license files, and only the two cores we use. It runs in its own frame, and ▶️ Play is **inside** the frame, so iPhones allow the sound.

**Done when:** on each kid's phone, a real game plays with sound, saves, keeps going on another phone, and stops when they leave. Two kids sharing one phone never see each other's saves.

## 4. One last check

- Every tap-through again, on the test copy and on Cloudflare's own local version, plus dragging with a real touch.
- The kids try the practice copy. Fix what they trip on.

## 5. Going online

Step 14 in `BUILD-THE-REST.md`, in that order, and only when the parent says so.

---

# Not in here

- **Synapse City.** It's its own project. When it has an address, this site gets a door to it.
- **More decorations.** The parent can already add them in Parent stuff, with a picture and a price.
