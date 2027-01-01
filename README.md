# My-babies-playplace-

A small private website for one family. The back end is built, and so are the screens.

## The screens

- `web/index.html` is the login and the street. It opens the buildings.
- `web/buildings/<id>.html` is one file per building: chat, board, drawings, rooms, journals, games, music, arcade, broken (Something broke?), parent (Parent stuff), setup and backup.
- Open `web/index.html` straight from a folder to try it with pretend data. Pretend PINs: 0042 for Kid 1, 1234 for everybody else. Any building file opens by itself too.
- The arcade plays a pretend test game for now. A real emulator still has to be added.

What's left to build is in `FINISH-SPEC.md`.

## The practice copy

The whole site with pretend people, on your own Wi-Fi. Nothing goes online, and it's all erased when you stop it.

```
npm install
npm run try            # only this device
npm run try -- wifi    # phones on the same Wi-Fi too
```

It prints the address to open and the PINs. Works in Termux. Don't put real photos or names in it.

## Going online

It isn't online. `wrangler.jsonc` is the setup, with the on switch off. The order is Step 14 in `BUILD-THE-REST.md`.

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
| 8 | Family games | Coins, Notices | Done, not red teamed yet |
| 9 | Drawings and stickers | Files | Done, not red teamed yet |
| 10 | Rooms | Files, Coins, Notices, Drawings | Done, not red teamed yet |
| 11 | Family board | Drawings, Files, Notices | Done, not red teamed yet |
| 12 | Arcade library | Files | Done, not red teamed yet |
| 13 | Arcade saves | Arcade library, Files | Done, not red teamed yet |
| 14 | Music | Files | Done, not red teamed yet |
| 15 | Journals | Accounts | Done, not red teamed yet |
| 16 | Backup | Everything | Done, not red teamed yet |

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
