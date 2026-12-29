# 16. Backup

Folder: `src/backup/`. Addresses: `/backup/`. Tables: none, it has no tables.

Lets the parent save the whole site to a computer, and put it all back into a brand new one.

There's no switch for this. Only the parent can use it.

## How it works

The server can't build one big file on the free plan. So it hands out small pieces, and the parent's computer puts them together. This module is only the pieces.

**Parts** come from every module's `<module>Backup` list. In one file, put them in the order they go back:

accounts, **then all the files**, switches, notices, broken, chat, coins, games, drawings, rooms, board, arcade, saves, music, journals.

**Saving** goes in the opposite order, with accounts last. That way, if someone adds something halfway through, whatever it links to gets saved after it.

**Private parts** (`isPrivate: true`) leave the server sealed, with the label `backup:<part name>`. Use `seal(secret, label, text)` and `unseal` from `../shared/seal.js`, with `PRIVATE_SECRET` from the Journals settings. The parent can keep the file, but can't read the kids' chats in it.

**Putting it back:**
1. A brand new site has nobody to log in, so people go first, using the setup code.
2. The parent logs in with their usual PIN.
3. Then the files, then every other part in order.

It has to be the same `PIN_SECRET` and `PRIVATE_SECRET` as before. Without them, no PINs work and nothing private opens. Say so in the handoff.

## What you can use

From `../files/index.js`: `listFilesForBackup(env, cursor, limit)`, `getFileResponse(request, env, fileId)`, and `restoreFile(env, record, body)`. From `../accounts/index.js`: `accountsBackup` and `requireEmptySite(setupCode, env)`. The parts themselves are described in `src/shared/backup.ts`.

## Addresses

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /backup/parts` | admin | | `ok`, `version: 1`, `parts` in saving order: `name`, `isPrivate` |
| `GET /backup/parts/:name` | admin | `?after=` | `ok`, `next`, and `rows`, or `sealed` if it's private |
| `GET /backup/files` | admin | `?cursor=` | `ok`, `files`, `nextCursor` |
| `GET /backup/files/:id` | admin | | the file |
| `POST /backup/people` | setup code, empty site | `setupCode`, `rows` | `ok` |
| `POST /backup/files` | admin | file as the body, `?record=` with its record as JSON | `ok` |
| `POST /backup/parts/:name` | admin | `rows` or `sealed` | `ok`, `restored`, `skipped` |

`accounts` only goes back through `POST /backup/people`. Sent to `POST /backup/parts/accounts`, it's `UNKNOWN_PART`.

Errors: `UNKNOWN_PART` 404, `INVALID_BACKUP` 400, plus what Files and Accounts give.

## Watch out

- Read and put back 20 rows at a time. The free database allows about 50 queries in one request, and putting a page back can take two for every row. More than 20 rows in one request is `INVALID_BACKUP`.
- Restoring anything twice has to be safe, so a restore that stops can start again. A file that's already there (`FILE_ALREADY_THERE`) counts as done.
- Put a page back in one batch. If that fails on a constraint, do that page one row at a time, and list the ones that didn't fit in `skipped`. One lost row shouldn't stop everything.
- Only use column names from the part itself, never from the backup file. `planRestore` already does this.
- After the first step, `POST /backup/people` is closed for good.
- **Files aren't sealed.** Drawings nobody shared and game saves are in the backup as plain files. Say so in the handoff, and don't tell the kids otherwise.
- Songs and games are all in the backup, so it can be big. The handoff should say to do it on a computer.

## Tests

- **The big one:** fill a site with something from every module, save all of it, put it into an empty site, and compare every table. Then log in, open a journal, play part of a song, and load a save.
- Text from a private chat isn't readable anywhere in the backup.
- A kid is refused on every address.
- Stopping halfway and starting over gives the same result.
- A changed or damaged sealed part is refused with `INVALID_BACKUP`.
