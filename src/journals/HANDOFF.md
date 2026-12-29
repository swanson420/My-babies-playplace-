# Journals: handoff (`src/journals`)

Private personal journals sealed with `PRIVATE_SECRET` using `seal`/`unseal` from `../shared/seal.js`. Backed by `migrations/0015_journals.sql`.

**Important:** Keep a copy of `PRIVATE_SECRET` in a password manager. If it is lost, every journal entry is permanently unreadable. Tell kids **"Only you can open this on the site"** (because a parent can reset a PIN and log in as them, which is surfaced via `pinResetAt`).

## Public Exports (`src/journals/index.ts`)

* **`JournalsEnv`**: `SwitchesEnv` plus `PRIVATE_SECRET: string`.
* **`handleJournalsRequest(request, env)`**: Worker handler mounted under `/journals` in `src/worker.ts`, wrapped in `serve`.
* **`journalsBackup`**: `tableBackup` list for `journal_entries` (`isPrivate: true`).

## Settings

| Name | Needed | What it is for |
|---|---|---|
| `PRIVATE_SECRET` | Yes | Seals and opens every journal entry. **Keep a copy in a password manager.** |

## Routes

Every route requires `requireFeature(request, env, 'journals')`.

| Route | Who | Send | Status | Reply |
|---|---|---|---|---|
| `GET /journals` | user | `?before=` | 200 | `ok`, `entries` (up to 20, newest written first; `before` is a `createdAt`), `pinResetAt` |
| `PUT /journals/:id` | owner | `{ text, mood?, basedOn }` | 200 | `ok`, `entry` (creates if new) |
| `DELETE /journals/:id` | owner | | 200 | `ok` |

## Errors

| Code | Status | When |
|---|---|---|
| `INVALID_ENTRY` | 400 | Bad `id`, blank or >20,000-char `text`, invalid `mood`, or invalid `basedOn`/`before` |
| `INVALID_JSON` | 400 | Invalid JSON object |
| `INVALID_ID` | 400 | Malformed percent-encoding in URL path segments |
| `NOT_LOGGED_IN` | 401 | No working login was sent |
| `ACCOUNT_OFF` | 403 | Caller account is paused |
| `FEATURE_OFF` | 403 | Kid called any `/journals` route while `'journals'` is turned off |
| `NOT_FOUND` | 404 | Unknown route, empty segment, or entry owned by someone else (including parent) |
| `CHANGED_ELSEWHERE` | 409 | Another phone updated the entry since `basedOn` |
| `SERVER_ERROR` | 500 | Unexpected error (logged server-side without entry text) |

## How it behaves

* **Sealed storage:** `seal` label is `journal:<accountId>:<entryId>`. Table stores no plaintext `text` or `mood`.
* **No logging of contents:** Failed decrypts mark that entry `cannotOpen: true`, keep returning all other entries, and log only the entry ID.
* **Retry safety:** Sending the same `text` and `mood` again returns `ok` instead of `CHANGED_ELSEWHERE`.
