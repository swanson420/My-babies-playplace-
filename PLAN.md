# Family Site Plan

A small, free, private-use website for one family: one admin (the parent) and three kids, roughly ages 6 to 11.
**The easiest option for a kid on a phone wins every argument.**

This repo is public for now. Never put real names, photos, PINs, passwords, keys, music, or ROMs in it. Use "Admin", "Kid 1", "Kid 2", "Kid 3". Real names are typed into the live site and stay in its database.

## 1. Two parts, one address

| Part | Repo | What it holds |
|---|---|---|
| **Family Hub** | this one | Login, rooms, message board, chat, music, journals, admin |
| **Game Room** | a second repo | Arcade (SNES and Game Boy Advance) and family games |

To the kids it's one site: one address, one login, one home-screen icon. The Game Room lives under `/games/`. The Hub passes those pages through to it with a Cloudflare service binding, which is free. The Game Room has no public address of its own.

They stay separate repos with separate deploys, so a broken Game Room leaves the Hub working. If the Hub is down, both are.

**Why not two addresses:** on iPhones, a home-screen app that opens a different address shows browser bars on top. That would shrink the arcade screen and complicate login.

## 2. What's in

**Hub**
- Tap your avatar, enter a 4-digit PIN, stay logged in on that device
- "Switch person" button for shared phones
- A dot on the bottom bar when there's a new message or it's your turn
- A room for each kid: own color, wallpaper, posters, sticky notes, simple decorating
- Drawing pad and sticker book
- Family message board, chat, emoji reactions
- Music: own library (about 100 songs each) plus a family library
- Private journals (optional for the youngest)
- Coins from games, spent on room items
- "Something broke" button that sends the admin a note
- Admin page: names, colors, PIN resets, songs, broken-thing notes, storage meter, backup download

**Game Room**
- Arcade: SNES and Game Boy Advance, with online saves for each kid
- Family games: Connect Four, Uno-style, Checkers, Battleship
- Play the computer, pass one phone around, or take turns from different phones

**Later, only if asked for:** Memory, Go Fish, Chess, Phase 10-style, Clue-style, room pet, scrapbook, chores and calendar, learning without AI.

**Out:** video chat, streaming, YouTube, Spotify, 3D games, N64 and PS1, emulator play across devices, Chutes and Ladders.

## 3. Ease-of-use rules

Every front-end batch must pass these.

1. Works one-handed on a phone 360 px wide, with no sideways scrolling.
2. Tap targets are at least 48 px. Main buttons are bigger.
3. Every button has an icon and a short word. The youngest can use it without reading much.
4. Anything is at most three taps from the home screen.
5. Tap to pick, tap to place. Dragging is never required.
6. Everything saves by itself. No Save buttons, except emulator snapshots.
7. Back never loses work. Deleting asks first.
8. Errors use plain words and offer one button to fix or retry.
9. The same bottom bar is always in the same place: Room, Family, Music, Games. It hides during arcade play.
10. Text is at least 16 px, readable on every color theme, and motion respects the phone's reduced-motion setting.

## 4. Technical decisions

Builder AIs must follow these and must not swap tools.

- **Hosting:** Cloudflare Workers Free, one Worker per part, each serving its own pages and API. The Hub forwards `/games/*` to the Game Room. The Game Room Worker must be deployed before the Hub can link to it.
- **Code:** TypeScript (strict), Hono for the API, Vitest for tests. React and Vite arrive with the front end in Batch 6.
- **Database:** one D1 database used by both parts. Only the Hub repo changes its tables.
- **Files:** one private R2 bucket for songs, ROMs, covers, drawings, and saves. Files are only served through the API after a login check. Songs must support range requests or seeking breaks on iPhones.
- **Updates:** the page checks for changes every few seconds while visible and stops when hidden. No WebSockets.
- **Deploys:** Cloudflare builds from GitHub when `main` changes. Wrangler can't be relied on in Termux because its runtime has no Android build. Run it only with `npx` in Cloudflare's build, never as a project dependency. Don't use the Cloudflare Vite plugin, which has the same problem.
- **Build rule: only `main` builds.** Work happens on branches, and pushing a branch builds nothing. Finished work is merged into `main` in one push, which makes one build. Back-end batches can wait on their branches and go to `main` together. On GitHub, `.github/workflows/check.yml` enforces this; don't change its triggers. On Cloudflare, set the production branch to `main` and turn off Preview Builds in both projects.
- **Checks:** GitHub Actions runs `npm run check` (types, tests, build) only when `main` changes or when started by hand. It also fails if a ROM, save, song, or `.env` file is in the repo. `.gitignore` blocks them too.
- **Progress file:** each repo has a `PROGRESS.md`. Every batch updates it with what exists, the tables, and known problems, so the next AI doesn't guess or rebuild.
- **Back-end tests** run without Cloudflare tools: a small stand-in for D1 using Node's built-in `node:sqlite`, and an in-memory stand-in for R2, both in test folders only. The reviewer also runs each batch on Cloudflare's real local runtime.
- **Pictures** are shrunk on the phone before uploading.

### Free limits to respect

Checked against Cloudflare's docs in December 2026.

| Thing | Free amount | Our rule |
|---|---|---|
| Requests | 100,000 a day | Check for changes no faster than every 3 seconds |
| Work per request | 10 ms CPU | No slow password hashing or image processing on the server |
| Database size | 500 MB | Text and small data only |
| Database use | 5 million rows read and 100,000 written a day | Index anything checked repeatedly, and never write just because a page checked for changes |
| One website file | 25 MB | Check the emulator files fit in Batch 7 |
| File storage | 10 GB a month | **App refuses uploads past 8 GB. Going over is billed.** |
| One upload | 100 MB | Limits: song 15 MB, ROM 40 MB, picture 5 MB |

### Security

Keep it simple until the privacy step in Batch 10. Until then it's just avatar and PIN, with nothing extra to set up or type.

- PINs: salted HMAC-SHA-256 using a secret stored in Cloudflare. Slow hashing would break the CPU limit.
- Five wrong PINs locks that account **on that device** for 5 minutes, so kids can't lock each other out.
- Forgotten admin PIN: set a new setup code in Cloudflare and use it once.
- Login uses a random token in a secure, HTTP-only cookie. Only its hash is stored.
- The server checks who is asking on every request. Hiding a button is not security.
- Hidden game information (cards, ships) is never sent to the other player's phone.
- The first admin PIN is created using a one-time setup code stored as a Cloudflare secret.
- Journals are encrypted with a server secret. No admin screen shows them and entries survive a PIN reset. The kid is told whenever their PIN is reset. Whoever controls the server could technically get in, so don't promise the kids otherwise.
- **Keep a copy of the journal secret in a password manager.** Cloudflare won't show it again, and without it every journal is lost for good.

### Backups

- The database can be rewound 7 days on the free plan. Uploaded files can't.
- The admin page has a "Download backup" button for the database and game saves. Journals stay encrypted in it. Use it about monthly and before big changes.
- Keep your own copies of songs and ROMs.

### Family game rules module

Each game is plain code with no screen or network parts:

```ts
init(seed, players, options)     // starting state; the seed controls all randomness
legalMoves(state, player)        // empty when it isn't their turn
apply(state, player, move)       // new state; rejects illegal moves
viewFor(state, player)           // only what this player may see
isOver(state)                    // null, or the result
botMove(view, moves, level, seed)// sees only the view, so it can't cheat
```

The server stores the seed, the moves, **and the current state**. Games resume from the saved state, so fixing a rule later can't break a game in progress. In tests, the same seed and moves must always give the same game. Any player can end an abandoned game, with a confirmation.

## 5. Arcade details

- **Player:** a pinned stable release of EmulatorJS, served from our own site. SNES uses `snes9x`; GBA uses `mgba`. It runs on its own full page, separate from the React app, so leaving a game clears it completely. Don't upgrade it casually: snapshots may not load in a different version.
- **Files:** `.sfc`, `.smc`, `.gba`, uploaded by the admin with a name, a cover, and which kids can see it. ROMs live only in private storage.
- **Touch, sideways:** D-pad left, action buttons right, L and R in the top corners.
- **Touch, upright:** game on top, controls below.
- **Buttons:** SNES has A, B, X, Y, L, R. GBA has A, B, L, R. Both have Start and Select. Sliding between buttons and diagonals must work.
- **Per kid:** button size and see-through level.
- **Keyboard or Bluetooth controller:** works automatically and hides the touch buttons.
- **Saves:** in-game saves upload when they change, on exit, and when the phone switches away or locks, because phones can close a page without warning. An automatic snapshot is also taken about once a minute while playing. There are three more snapshot slots per game, and the last five in-game saves are kept in case one goes bad. If a phone has a newer save that hasn't uploaded, never overwrite it silently.
- **Exit:** away from the game buttons, and it saves first.
- **iPhones:** add the site to the home screen to lose the address bar. Sound starts after the first tap.

## 6. Build order

### The rule: back end first, then a thin front end

1. **Finish the entire back end before any real screens.** Never build both in the same batch.
2. **The back end does all the thinking:** permissions, game rules, coins, limits, saving. It must be fully usable and tested with no screens at all.
3. **The front end stays thin.** It shows what the server sends and sends back what was tapped. It never decides who may do something, who won, or how many coins are earned. The emulator, sound, and drawing do run on the phone, because they have to.
4. **`API.md` is the handoff.** Every back-end batch documents each route: who may call it, what goes in, what comes out, and its errors. Front-end builders work only from that.
5. During front-end batches the back end is frozen. If a screen needs something missing, stop and make a separate back-end fix first.

Each batch is finished and reviewed before the next one starts.

### Back end

| Batch | Build | Done when |
|---|---|---|
| **1. Accounts** | Project setup, database, first admin setup, avatar list, PIN login, lockout, logout, switch person, admin controls (names, colors, PIN resets, unlock) | Four accounts work, wrong PINs lock only that device, logins last, kids are refused on every admin route |
| **2. Files and arcade** | Private storage, upload limits, 8 GB stop, game library, who sees what, favorites, recently played, saves and snapshots. Create the Game Room repo and link it at `/games/` | Logged-out people get no files, kids can't upload, kids never see each other's saves, a newer save is never silently replaced |
| **3. Rooms and family** | Room settings, sticky notes, drawings, stickers, message board, reactions, chat, unread dots, coins, room items, "Something broke" notes | Private chats reach only their members, and coins come only from the server and never twice for one game |
| **4. Family games** | Lobby, saved turns, computer players, and rules for Connect Four, Checkers, Uno-style, Battleship | Bots finish full games of all four, illegal moves are refused, hidden cards and ships never appear in another player's data |
| **5. Music and journals** | Songs, playlists, favorites, family library, seeking, encrypted journals, backup and restore | Seeking works, another kid and the admin are both refused journals, a backup restores into an empty database and matches |

**Back-end finish line:** put it online once and run every route against the real host. Fix what breaks before starting screens.

**Emulator check, any time before Batch 7:** try one SNES and one GBA game in the EmulatorJS online demo on each kid's phone. If they run badly, change the arcade plan before building its screens.

### Front end

Every front-end batch must pass section 3.

| Batch | Build | Done when |
|---|---|---|
| **6. Look and login** | Three themes, bottom bar, shared buttons, setup, avatar and PIN screens, home, switch person, admin screens, home-screen install | Everyone can log in and get around on a phone without help |
| **7. Arcade** | Game shelf, admin upload, emulator page, touch layouts, button settings, controller, keyboard, saves | Save on one phone and continue on another; locking the phone mid-game loses at most a minute; the youngest can start, play, and exit alone |
| **8. Rooms and family** | Rooms, decorating, sticky notes, drawing pad, sticker book, message board, chat, "Something broke" button | Drawing is smooth, undo works, and a post shows on another phone within 10 seconds |
| **9. Family games** | Lobby and screens for all four games | Two phones can finish a game even if one closes halfway |
| **10. Music and journals** | Music player, playlists, journals, backup button, privacy step | Music plays while moving around the Hub, and seeking works on iPhone |

**First family tryout: after Batch 8.** Fix what confuses them before going on.

**Privacy step, before anyone uses journals:** make both repos private and add a one-time family code for new devices. Then check that Cloudflare still deploys and GitHub checks still run. Private repos have a monthly limit on free check minutes.

No hosting account is needed until the back-end finish line. Cloudflare is the recommended host and the code is written for it.

## 7. Instructions to paste into a builder AI

```
You are building ONE batch of a family website. Read PLAN.md first and follow it.
Batch to build: [NUMBER].

Rules:
- Follow the rule in section 6: back end first, thin front end after, never both.
- Build only this batch. Don't add features, tools, or packages the plan doesn't call for.
- Follow the technical decisions in section 4. For front-end batches, also follow the ease-of-use rules in section 3.
- No real names, secrets, songs, or ROMs in any file.
- Never delete or weaken an existing test. Add tests for the batch's "Done when".
- Don't edit a database migration that already exists. Add a new one.
- Give me complete files with their paths, never "rest stays the same".
  If you can, put them in one zip with paths starting at the repo root.
- End with: files changed, any Cloudflare settings I must make,
  and what you did NOT test.

- Update PROGRESS.md. For back-end batches, also update API.md.
- For front-end batches, use only the routes in API.md. If one is missing, stop and tell me.
- Do not change .github/workflows/check.yml.

I'm attaching PLAN.md, PROGRESS.md, API.md, and the current code. If something is missing or unclear, ask before coding.
```

## 8. Termux routine

**Once:**
```bash
pkg update && pkg install git gh unzip
termux-setup-storage
gh auth login
gh repo clone swanson420/My-babies-playplace-
cd My-babies-playplace-
git config user.name "admin"
git config user.email "YOUR_GITHUB_NOREPLY_EMAIL"
```
The no-reply address is on GitHub under Settings > Emails. It keeps your real email out of public history.

**Each batch** (example: Batch 1):

1. Upload the builder AI's zip to the reviewer and ask: **"Review Batch 1 against PLAN.md."** Send any fix prompt back to the builder.
2. Save the zip as `Download/batch1.zip` and put it on a branch. This builds nothing:

```bash
cd ~/My-babies-playplace-
git switch main && git pull
git switch -c batch-1
unzip -l ~/storage/downloads/batch1.zip
unzip -o ~/storage/downloads/batch1.zip
git add -A && git status
```
3. Look at the list. Stop if you see a ROM, a song, or anything you don't recognize. Otherwise:

```bash
git commit -m "Batch 1"
git push -u origin batch-1
```
4. Start the next batch from the one that just passed, so nothing is missing:

```bash
git switch batch-1
git switch -c batch-2
```
5. When it's time to go online, merge the latest passed batch. **This is the only push that builds:**

```bash
git switch main && git pull
git merge batch-5
git push
```

**If the live site breaks:** in Cloudflare, open the Worker's Deployments and roll back to the last good one. Database changes don't roll back with it, so ask the reviewer first if the batch added a migration.
