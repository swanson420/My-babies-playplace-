# Family Site Plan

A small, free, private-use website for one family: one admin (the parent) and three kids, roughly ages 6 to 11.
**The easiest option for a kid on a phone wins every argument.**

Build order and what is finished are in README.md. Where the two differ, README.md is newer.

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
- **Code:** TypeScript (strict) and Hono for the API. Tests use Node's built-in runner (`node --test`) on the `.ts` files directly, so imports include `.ts` and only erasable TypeScript syntax is allowed. No packages with native parts in the back end, so everything runs in Termux. Pinned: `hono` 5.0.6, `typescript` 6.0.3 (not 7, which is a compiled program), `@types/node` 22.20.8, `@cloudflare/workers-types` 5.20261223.1. React and Vite arrive with the front end in Batch 6.
- **Database:** one D1 database used by both parts. Only the Hub repo changes its tables.
- **Files:** one private R2 bucket for songs, ROMs, covers, drawings, and saves. Files are only served through the API after a login check. Songs must support range requests or seeking breaks on iPhones.
- **Updates:** the page checks for changes every few seconds while visible and stops when hidden. No WebSockets.
- **Deploys:** Cloudflare builds from GitHub when `main` changes. Wrangler can't be relied on in Termux because its runtime has no Android build. Run it only with `npx` in Cloudflare's build, never as a project dependency. Don't use the Cloudflare Vite plugin, which has the same problem.
- **Build rule: only `main` builds.** Work happens on branches, and pushing a branch builds nothing. Finished work is merged into `main` in one push, which makes one build. Back-end batches can wait on their branches and go to `main` together. On GitHub, `.github/workflows/check.yml` enforces this; don't change its triggers. On Cloudflare, set the production branch to `main` and turn off Preview Builds in both projects.
- **Checks:** GitHub Actions runs `npm run check` (types, tests, build) only when `main` changes or when started by hand. It also fails if a ROM, save, song, or `.env` file is in the repo. `.gitignore` blocks them too.
- **Progress file:** each repo has a `PROGRESS.md`. Every seam updates it with what exists, the tables, and known problems, so the next AI doesn't guess or rebuild.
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

Each batch is built as small **seams**, one per builder turn, using the loop in section 7. A batch is finished and verified before the next one starts.

### Back end

| Batch | Build | Done when |
|---|---|---|
| **1. Accounts** | Project setup, database, first admin setup, avatar list, PIN login, lockout, logout, switch person, admin controls (names, colors, PIN resets, unlock) | Four accounts work, wrong PINs lock only that device, logins last, kids are refused on every admin route |
| **2. Files and arcade** | Private storage, upload limits, 8 GB stop, game library, who sees what, favorites, recently played, saves and snapshots. Create the Game Room repo and link it at `/games/` | Logged-out people get no files, kids can't upload, kids never see each other's saves, a newer save is never silently replaced |
| **3. Rooms and family** | Room settings, sticky notes, drawings, stickers, message board, reactions, chat, unread dots, coins, room items, "Something broke" notes | Private chats reach only their members, and coins come only from the server and never twice for one game |
| **4. Family games** | Lobby, saved turns, computer players, and rules for Connect Four, Checkers, Uno-style, Battleship | Bots finish full games of all four, illegal moves are refused, hidden cards and ships never appear in another player's data |
| **5. Music and journals** | Songs, playlists, favorites, family library, seeking, encrypted journals, backup and restore | Seeking works, another kid and the admin are both refused journals, a backup restores into an empty database and matches |

### Back-end seams

Suggested order. SULL may reorder or split seams inside a batch, but not add features. Seams marked **★** go to Claude right away. The rest wait for the end of the batch.

| Batch | Seams |
|---|---|
| **1** | 1.1 Project setup, `npm run check`, blocked-file check, health route, test database · 1.2 Tables, first admin setup, PIN protection · **1.3★** PIN login, lockout, logout, switch person · 1.4 Admin controls |
| **2** | **2.1★** File storage, upload limits, 8 GB stop · 2.2 Game library and who sees what · 2.3 Favorites and recently played · **2.4★** Saves and snapshots · 2.5 Game Room repo and the `/games/` link |
| **3** | 3.1 Rooms and sticky notes · 3.2 Drawings and stickers · 3.3 Message board and reactions · **3.4★** Chat and unread dots · **3.5★** Coins and room items · 3.6 "Something broke" notes |
| **4** | 4.1 Game engine, lobby, saved turns · 4.2 Connect Four and its bot · 4.3 Checkers and its bot · **4.4★** Uno-style and its bot · **4.5★** Battleship and its bot · 4.6 Coins for finished games |
| **5** | 5.1 Songs and seeking · 5.2 Playlists, favorites, family library · **5.3★** Journals · **5.4★** Backup and restore |

SULL splits the front-end batches into seams when the back end is done.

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

## 7. The build loop

| Who | Job here | Gets | Never gets or does |
|---|---|---|---|
| **SULL** | Picks the pair and gives the next direction | The project card below, then only the builder's latest report | Files, ZIPs, this plan. Never builds |
| **Gogglemeister** (Gemini) | Builds the foundation, seams 1.1 and 1.2, in one go | This plan, a defined goal, a supplied pair | Changes the pair or goes past the foundation |
| **COACHEESE** (ChatGPT project) | Builds one seam per turn, starting at 1.3 | This plan, SULL's direction, the current ZIP | Picks its own scope, or builds two seams |
| **Termux** | Runs the checks | The seam ZIP | |
| **Claude** | Outside verifier, scope keeper, fixer | The foundation, ★ seams, and the whole batch at the end | Verifies code it built itself |
| **Admin** | Carries work between them and has the final say | | |

If Claude writes a fix, a different model or a fresh chat checks that fix.

**When sources disagree:** the admin's latest word, then this plan, then the actual code and test results, then `API.md` and `PROGRESS.md`, then any AI's report.

### One seam

1. **SULL** gives GOGGLES, LENS, DISCREPANCY, INSTRUCTIONS, POSSIBLE IMPROVEMENTS, WATCH FOR.
2. **COACHEESE** maps, builds, packages, and reports.
3. **Termux** runs it (section 8). Paste the result to COACHEESE as the ASYNC_SIGNAL. Red means the same seam gets fixed, not a new one.
4. **★ seam?** Claude checks it before moving on.
5. The final report goes back to **SULL**.

"Possible improvements" are not approved work. They go in a Parking Lot list in `PROGRESS.md` unless the admin says yes.

### Gates

| Gate | Passes when | Real check |
|---|---|---|
| Scope | One seam, nothing outside this plan | Claude compares the diff at batch end |
| Size | About 40 KB or less of changes | Size of `DIFF.patch` |
| Evidence | `npm run check` is green | **Termux output**, not the builder's word |
| Back end only | No screens before Batch 6 | Claude at batch end |
| Batch done | Every "Done when" is true | Claude runs it on Cloudflare's local runtime |
| Go online | The admin says yes | The admin merges to `main` |

### Closing a batch

Ask COACHEESE these one at a time, and fix what they turn up:

1. Does the backend actually do what it says it does?
2. Where does the current implementation claim more capability than it actually delivers?
3. What is the single most brittle assumption currently baked into the code?
4. How can we prove the app does what it's supposed to?

Before Batch 6 and at the end of each front-end batch, also ask: **Does the front end match the capabilities the backend provides?**

Then send Claude the full current ZIP: **"Verify Batch 1 against PLAN.md."**

### Project card for SULL

Start SULL after the foundation passes verification.

```
GOAL: A private family website for one admin and three kids, ages 6 to 11,
mostly on phones. Free to run. Easiest option for the kids wins.
RULE: Back end completely first. Thin front end after. Never both.
CURRENT BATCH: 1, Accounts.
SEAMS IN ORDER: 1.1 project setup, checks, health route, test database.
1.2 tables, first admin setup, PIN protection. 1.3 PIN login, lockout,
logout, switch person. 1.4 admin controls.
BATCH DONE WHEN: four accounts work, wrong PINs lock only that device,
logins last, kids are refused on every admin route.
LIMITS: One seam per direction. The builder has the full plan, so do not
redesign the tools or add features. New ideas go under POSSIBLE IMPROVEMENTS.
STATE: The foundation (1.1 and 1.2) is built and verified. Begin with 1.3.
```

### Project file for COACHEESE

Add `PLAN.md` to the ChatGPT project as a file, and add this under the existing COACHEESE instructions:

```
PROJECT RULES (family website)
- PLAN.md is the scope. SULL's direction picks the seam. If they conflict,
  stop and tell me.
- Follow section 4 of PLAN.md. Do not swap tools or add packages.
- Back end only until Batch 6: no React, pages, or styling.
- No real names, secrets, songs, or ROMs in any file.
- Never delete or weaken a test. Never edit an existing database migration.
- Do not change .github/workflows/check.yml.
- Update PROGRESS.md every seam, and API.md whenever a route changes.
- Never say a test passed unless you ran it. Say NOT RUN instead.

ZIP CONTRACT
- Complete changed files only, with paths starting at the repo root.
- _package/DIFF.patch and _package/CHANGED_FILES.txt go in the same ZIP.
- List any deleted files in CHANGED_FILES.txt as "DELETE: path".
- If you can't make a real ZIP, say so. Do not pretend.

REPORT: seam, map, changes, current state, evidence, deviations,
open seams, ZIP name.
```

## 8. Termux routine

**Once** (no login needed):
```bash
pkg update && pkg install git nodejs-lts zip unzip
termux-setup-storage
cd ~
git clone https://github.com/swanson420/My-babies-playplace-.git
cd My-babies-playplace-
git config user.name "admin"
git config user.email "admin@example.invalid"
git switch --no-track -c batch-1 origin/claude/gracious-babbage-l57lao
```

**Each seam** (example: `seam-1.1.zip` in Downloads):
```bash
cd ~/My-babies-playplace-
unzip -o ~/storage/downloads/seam-1.1.zip
cat _package/CHANGED_FILES.txt
npm install
npm run check
```
Delete anything marked `DELETE:` with `git rm path`. If the check is green, keep the seam:
```bash
git add -A && git status --short
git commit -m "Seam 1.1"
```
If the check is red, copy the output to COACHEESE and run the fixed ZIP the same way. To throw the seam away instead, first look at what would be removed with `git status --short` and `git clean -nd`, then run `git restore --staged --worktree . && git clean -fd`.

**Make the current ZIP** for COACHEESE or Claude:
```bash
git archive -o ~/storage/downloads/current.zip HEAD
```

**Next batch:** `git switch -c batch-2` from the batch that just passed.

**Going online.** This needs a GitHub login (`pkg install gh`, then `gh auth login`). **This is the only push that builds:**
```bash
git switch main && git pull
git merge batch-5
git push
```

**If the live site breaks:** in Cloudflare, open the Worker's Deployments and roll back to the last good one. Database changes don't roll back with it, so ask the reviewer first if the batch added a migration.
