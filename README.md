# My-babies-playplace-

A small private website for one family. The back end is being built first, one module at a time. Screens come after.

## Run the checks

Needs Node 22.5 or newer. Works in Termux.

```
npm install
npm run check
npm test
```

## Build order

| # | Module | Needs | Status |
|---|---|---|---|
| 1 | Accounts | | Done, not red teamed yet |
| 2 | Files | Accounts | Done, not red teamed yet |
| 3 | Feature switches | Accounts | Done, not red teamed yet |
| 4 | Notices | Switches | Done, not red teamed yet |
| 5 | Something broke | Notices | Done, not red teamed yet |
| 6 | Chat | Notices | Done, not red teamed yet |
| 7 | Coins and room items | Files | Done, not red teamed yet |
| 8 | Family games | Coins, Notices | Engine, Connect Four, and Battleship done. Checkers and Color Cards to go |
| 9 | Drawings and stickers | Files | Done, not red teamed yet |
| 10 | Rooms | Files, Coins, Notices, Drawings | Done, not red teamed yet |
| 11 | Family board | Drawings, Files, Notices | Done, not red teamed yet |
| 12 | Arcade library | Files | Done, not red teamed yet |
| 13 | Arcade saves | Arcade library, Files | Done, not red teamed yet |
| 14 | Music | Files | Done, not red teamed yet |
| 15 | Journals | Accounts | Done, not red teamed yet |
| 16 | Backup | Everything | |

From #6 on, every module also needs the feature switches, except Backup. Each one has a spec in `specs/`. Red teaming happens once every module is done.

## Where things are

- `src/<module>/`: each module's code. Its `HANDOFF.md` says how other modules use it.
- `src/shared/`: what every module uses.
- `migrations/`: database tables.
- `test/`: tests. `npm test` finds them all.
- `PLAN.md`: the original plan.
- `specs/`: what to build next, one file for each module.
- `PROJECT_CARD.md`: the facts to give any AI that builds a module.

Later, after the screens: Synapse City, as its own separate project with a door to it from this site.

## Building a module

1. Run `npm run pack 03` with the module's number. It makes `pack-03.md`, with the card, the spec, and every file it needs. Give that one file to a fresh chat.
2. Put its files in place, then run `npm run check` and `npm test`.
3. Don't start the next one until both pass. Later modules are built on this one.

This repo is public. No real names, PINs, passwords, keys, songs, or game files.
