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
| 3 | Feature switches | Accounts | |
| 4 | Notices | Accounts | |
| 5 | Something broke | Notices | |
| 6 | Chat | Notices | |
| 7 | Coins and room items | Files, Notices | |
| 8 | Family games | Coins, Notices | |
| 9 | Drawings and stickers | Files | |
| 10 | Rooms | Files, Coins | |
| 11 | Family board | Drawings, Files, Notices | |
| 12 | Arcade library | Files | |
| 13 | Arcade saves | Arcade library, Files | |
| 14 | Music | Files | |
| 15 | Journals | Accounts | |
| 16 | Backup | Everything | |

From #5 on, every module also needs the feature switches. Red teaming happens once every module is done.

## Where things are

- `src/<module>/`: each module's code. Its `HANDOFF.md` says how other modules use it.
- `src/shared/`: what every module uses.
- `migrations/`: database tables.
- `test/`: tests. `npm test` finds them all.
- `PLAN.md`: the original plan.
- `PROJECT_CARD.md`: the facts to give any AI that builds a module.

Later, after the screens: Synapse City, as its own separate project with a door to it from this site.

To add a module, start with `src/accounts/HANDOFF.md`.

This repo is public. No real names, PINs, passwords, keys, songs, or game files.
