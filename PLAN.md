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

Every step must pass these.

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
- **Code:** TypeScript (strict), React, Vite, Hono for the API, Vitest for tests.
- **Database:** one D1 database used by both parts. Only the Hub repo changes its tables.
- **Files:** one private R2 bucket for songs, ROMs, covers, drawings, and saves. Files are only served through the API after a login check. Songs must support range requests or seeking breaks on iPhones.
- **Updates:** the page checks for changes every few seconds while visible and stops when hidden. No WebSockets.
- **Deploys:** Cloudflare builds from GitHub when `main` changes. Wrangler can't be relied on in Termux because its runtime has no Android build. Run it only with `npx` in Cloudflare's build, never as a project dependency. Don't use the Cloudflare Vite plugin, which has the same problem.
- **Only `main` deploys.** Turn off Cloudflare preview builds. Otherwise an unreviewed branch could change the live database.
- **Checks:** GitHub Actions runs `npm run check` (types, tests, build) on every push. It also fails if a ROM, save, song, or `.env` file is in the repo. `.gitignore` blocks them too.
- **Progress file:** each repo has a `PROGRESS.md`. Every step updates it with what exists, the API routes, the tables, and known problems, so the next AI doesn't guess or rebuild.
- **Pictures** are shrunk on the phone before uploading.

### Free limits to respect

Checked against Cloudflare's docs in December 2026.

| Thing | Free amount | Our rule |
|---|---|---|
| Requests | 100,000 a day | Check for changes no faster than every 3 seconds |
| Work per request | 10 ms CPU | No slow password hashing or image processing on the server |
| Database size | 500 MB | Text and small data only |
| Database use | 5 million rows read and 100,000 written a day | Index anything checked repeatedly, and never write just because a page checked for changes |
| One website file | 25 MB | Check the emulator files fit in A2 |
| File storage | 10 GB a month | **App refuses uploads past 8 GB. Going over is billed.** |
| One upload | 100 MB | Limits: song 15 MB, ROM 40 MB, picture 5 MB |

### Security

- PINs: salted HMAC-SHA-256 using a secret stored in Cloudflare. Slow hashing would break the CPU limit.
- **Family code:** each new device enters a longer code once, before any names or avatars appear. After that it's just avatar and PIN. Without it, a stranger who finds the address could keep guessing, since there are only 10,000 possible PINs. The admin can change the code or remove a device.
- Five wrong PINs locks that account **on that device** for 5 minutes, so kids can't lock each other out. Wrong family codes are limited too.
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

## 6. Build steps

One step is one AI chat and one branch. Finish and check it before starting the next.

### Stage A: Foundations
| Step | Build | Done when |
|---|---|---|
| **A1** | Empty Hub app, checks, `PROGRESS.md`, Cloudflare deploy | A hello page opens on a phone, pushing to `main` updates it, and pushing another branch doesn't |
| **A2** | Game Room repo with an arcade test page: pick a file from the phone and play it. Nothing uploaded. Opens through the Hub at `/games/` | One SNES and one GBA game run smoothly with sound on each kid's phone, from the home-screen icon |
| **A3** | Look and feel: three themes, bottom bar, shared buttons, home-screen install | A sample page passes section 3 in every theme |
| **A4** | Database tables, admin setup, family code, avatar and PIN login, lockout, switch person | Four accounts work, no names show before the family code, wrong PINs lock only that device, closing the browser keeps you logged in |

**A2 is the go or no-go test.** If games run badly on a phone, change the arcade plan before building the rest of it.

### Stage B: Arcade
| Step | Build | Done when |
|---|---|---|
| **B1** | Game Room uses the Hub login | Tapping Games and Home never asks for a PIN, and logging out ends both |
| **B2** | Admin upload, private storage, storage meter and 8 GB stop | A logged-out person can't open a file and a kid can't upload |
| **B3** | Kids' shelf: covers, favorites, recently played | Each kid sees only allowed games |
| **B4** | Online saves and snapshots | Save on one phone, continue on another; locking the phone mid-game loses at most a minute; kids never share saves |
| **B5** | Touch layout, settings, controller, keyboard | The youngest can start, play, and exit without help |

### Stage C: Hub basics
| Step | Build | Done when |
|---|---|---|
| **C1** | Rooms: greeting, wallpaper, posters, sticky notes | Each room looks different and changes save |
| **C2** | Message board and reactions | A post shows on another phone within 10 seconds |
| **C3** | Admin page and "Something broke" button | Admin can rename, recolor, reset PINs, and read notes |
| **C4** | Backup download | The backup is restored into an empty test database and matches |

**First family tryout: after Stage C.** Fix what confuses them before going on.

### Stage D: Family games
| Step | Build | Done when |
|---|---|---|
| **D1** | Lobby, saved turns, game rules module, Connect Four, computer player | Two phones can finish a game even if one closes halfway |
| **D2** | Checkers | Forced jumps, multi-jumps, and kings are tested |
| **D3** | Uno-style with original name and art | Other players' cards never reach your phone |
| **D4** | Battleship | Ship spots stay hidden until hit |

### Stage E: Fun extras
| Step | Build | Done when |
|---|---|---|
| **E1** | Drawing pad and sticker book | Finger drawing is smooth, undo works, drawings save |
| **E2** | Coins and room items | Coins are only given by the server and can't be earned twice for one game |
| **E3** | Chat | One-to-one and group; kids are told what the admin can see |

### Stage F: Music and journals
| Step | Build | Done when |
|---|---|---|
| **F1** | Song uploads and player with playlists, shuffle, repeat | Music plays while moving around the Hub and seeking works on iPhone |
| **F2** | Make both repos private | Cloudflare still deploys and GitHub checks still run |
| **F3** | Journals | Another kid and the admin are both refused by the server |

**Do F2 before journals.** Private repos have a monthly limit on free GitHub check minutes, so keep the checks quick.

## 7. Instructions to paste into a builder AI

```
You are building ONE step of a family website. Read PLAN.md first and follow it.
Step to build: [STEP ID]

Rules:
- Build only this step. Don't add features, tools, or packages the plan doesn't call for.
- Follow the ease-of-use rules in section 3 and technical decisions in section 4.
- No real names, secrets, songs, or ROMs in any file.
- Never delete or weaken an existing test. Add tests for this step's "Done when".
- Don't edit a database migration that already exists. Add a new one.
- Give me complete files with their paths, never "rest stays the same".
  If you can, put them in one zip with paths starting at the repo root.
- End with: files changed, any Cloudflare settings I must make,
  and what you did NOT test.

- Update PROGRESS.md.

I'm attaching PLAN.md, PROGRESS.md, and the current code. If something is missing or unclear, ask before coding.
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

**Each step** (example: A1, with the AI's files in `Download/a1.zip`):
```bash
cd ~/My-babies-playplace-
git switch main && git pull
git switch -c step-a1
unzip -l ~/storage/downloads/a1.zip
unzip -o ~/storage/downloads/a1.zip
git add -A && git status
git commit -m "Step A1"
git push -u origin step-a1
```
Look at the `git status` list before committing. Stop if you see a ROM, song, or anything you don't recognize.

Then ask the reviewer: **"Review step-a1 against PLAN.md."** The reviewer reads only what changed and replies with bugs, a fix prompt or commands, and a yes or no.

**After a yes and green checks:**
```bash
git switch main && git pull
git merge step-a1
git push
```

**If the live site breaks:** in Cloudflare, open the Worker's Deployments and roll back to the last good one. Database changes don't roll back with it, so ask the reviewer first if the step added a migration.
