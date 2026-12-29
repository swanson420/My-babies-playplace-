# Notices

The dots that say something is new, or it's your turn. One row is one dot for one person. Reading it deletes the row, and there's no history.

## What other modules use

Import from `../notices/index.js`. The settings type is `NoticesEnv`, the same settings as Switches.

| Name | What it does |
|---|---|
| `planNotice(env, { to, kind, feature, key }).statements` | Lights a dot for everyone in `to`, a list of account IDs. The same `key` again is still one dot, with the newest kind, feature, and time. |
| `planReadNotice(env, accountId, key).statements` | Puts out one person's dot. |
| `planForgetNotice(env, key).statements` | Puts it out for everyone. |
| `noticesBackup` | For Backup. |

- `kind` is `chat`, `turn`, `game_over`, `board`, `note`, `broken`, or `fixed`.
- `feature` is a `Feature` from Switches, or `null`. A `null` one is always shown.
- `key` says what it's about, like `chat:<id>`. Never put the message or anything private in it.
- Put the statements in your own `env.DB.batch`, so the dot and the thing it's about save together or not at all.
- An empty `to` or a blank `key` gives no statements. D1 refuses an empty batch, so don't send one by itself.
- Don't send a person a notice about something they did themselves. Notices doesn't check that.
- An account ID that doesn't exist makes the whole batch fail.

## Addresses

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /notices` | user | | `ok`, `notices` (`key`, `kind`, `feature`, `createdAt`, newest first, 50 at most), `dots` |
| `POST /notices/read` | user | `key` or `feature`, not both | `ok` |

- `dots` has a number for every feature, plus `other` for `null`. It counts all of them, even past 50.
- Dots for a feature that's off are kept but not shown. They come back when it's turned on.
- People only see and clear their own. Clearing one that's already gone is `ok`.
- Sending a `feature` clears that feature's dots even while it's off. `other` dots are cleared one at a time by `key`.

## Errors

| Code | Status | When |
|---|---|---|
| `INVALID_NOTICE` | 400 | Not exactly one of `key` and `feature`, or it isn't a real one |
| `INVALID_JSON` | 400 | The body isn't a JSON object |
| `NOT_FOUND` | 404 | No such address |

It can also answer with the login errors in `src/accounts/HANDOFF.md`.
