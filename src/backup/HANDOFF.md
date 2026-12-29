# Backup: handoff (`src/backup`)

Exports and restores the entire site in small, safe pieces so the parent's computer can save and rebuild the site within Cloudflare's free-tier limits. Has no database tables and no feature switch — only the parent (`admin`) can use it (except `POST /backup/people` on an empty site).

## Important notes for the parent

* **Do backups on a computer.** Songs and games are all included in the backup, so it can be big.
* **Keep `PIN_SECRET` and `PRIVATE_SECRET` safe.** Restoring into a new site requires the **exact same** `PIN_SECRET` and `PRIVATE_SECRET`. Without them, no PINs work and nothing private opens.
* **Files are NOT sealed.** Unshared drawings and game saves leave the server and sit in the backup as plain files. Do not tell the kids otherwise.
* **Private database tables are sealed.** Tables marked `isPrivate: true` (such as chats, drawings metadata, sticker pages, saves metadata, and journals) are sealed with `PRIVATE_SECRET` and label `backup:<part name>`.

## Public Exports (`src/backup/index.ts`)

* **`BackupEnv`**: Combined env of all site modules (`AccountsEnv`, `FilesEnv`, `SwitchesEnv`, `NoticesEnv`, `BrokenEnv`, `ChatEnv`, `CoinsEnv`, `GamesEnv`, `DrawingsEnv`, `RoomsEnv`, `BoardEnv`, `ArcadeEnv`, `SavesEnv`, `MusicEnv`, `JournalsEnv`).
* **`handleBackupRequest(request, env)`**: Worker route handler mounted under `/backup` in `src/worker.ts`, wrapped in `serve`.

## Order

* **Restore order:** `accounts` (`POST /backup/people`), then all files (`POST /backup/files`), then `switches`, `notices`, `broken`, `chat`, `coins`, `games`, `drawings`, `rooms`, `board`, `arcade`, `saves`, `music`, `journals`.
* **Saving order (`GET /backup/parts`):** Exact opposite, with `accounts` last, so anything linked to is saved after it. The files aren't in that list. Save them right before `accounts`, after every other part.
* **If a restore stops:** start again from the files. People only go in once, so `SETUP_DONE` there is fine. Everything else is safe to send twice.
* **Look at `skipped`.** Those rows didn't go back. Any other problem is an error to try again, never a skipped row.

## Routes

| Route | Who | Send | Status | Reply |
| --- | --- | --- | --- | --- |
| `GET /backup/parts` | admin | | 200 | `ok`, `version: 1`, `parts` (`{ name, isPrivate }[]` in saving order) |
| `GET /backup/parts/:name` | admin | `?after=` | 200 | `ok`, `next`, and `rows` (or `sealed` when `isPrivate`) |
| `GET /backup/files` | admin | `?cursor=` | 200 | `ok`, `files`, `nextCursor` |
| `GET /backup/files/:id` | admin | | 200 | the file |
| `POST /backup/people` | setup code, empty site | `{ setupCode, rows }` | 200 | `ok`. Everybody goes in or nobody does |
| `POST /backup/files` | admin | file body + `?record=<JSON>` | 200 | `ok` (`skipped: true` if `FILE_ALREADY_THERE`) |
| `POST /backup/parts/:name` | admin | `{ rows }` or `{ sealed }` | 200 | `ok`, `restored`, `skipped` |

## Errors

| Code | Status | When |
| --- | --- | --- |
| `INVALID_BACKUP` | 400 | Bad `after`, >20 rows, non-array/non-object rows, missing/invalid `?record=`, a damaged file record, missing `sealed`, changed/damaged sealed data or a different `PRIVATE_SECRET`, or people who are damaged or have no active parent |
| `INVALID_JSON` | 400 | Body was not a JSON object |
| `INVALID_ID` | 400 | Malformed percent-encoding in URL path |
| `NOT_LOGGED_IN` | 401 | No working login was sent |
| `ACCOUNT_OFF` | 403 | Caller account is paused |
| `ADMIN_ONLY` | 403 | Kid called any admin backup route |
| `BAD_SETUP_CODE` | 403 | Wrong `setupCode` on `POST /backup/people` |
| `UNKNOWN_PART` | 404 | Unknown part name, or `accounts` sent to `POST /backup/parts/accounts` |
| `NOT_FOUND` | 404 | Unknown route or empty segment |
| `SETUP_DONE` | 409 | `POST /backup/people` called after the site already has accounts |
| `SERVER_ERROR` | 500 | Unexpected error (logged server-side) |
