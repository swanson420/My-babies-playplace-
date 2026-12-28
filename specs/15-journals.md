# 15. Journals

Folder: `src/journals/`. Addresses: `/journals/`. Tables: `migrations/0015_journals.sql`.
Feature: `'journals'`. Every address needs it unless this says otherwise.

A private journal for each person.

## How it works

- An entry has text (20,000 characters at most) and a mood emoji if they want one. Seal both together before saving, with `seal(secret, label, text)` from `../shared/seal.js`. `unseal` takes the same and opens it. The table only has the ID, whose it is, the sealed part, and the times.
- **Only the person who wrote it can read it.** The parent has their own journal and gets no way into anyone else's.
- The parent can reset a kid's PIN and log in as them. That can't be stopped, so the kid can always see it: every list includes `pinResetAt`.
- Never tell the kids that nobody could ever get in. "Only you can open this on the site" is true.
- Add a setting, `PRIVATE_SECRET`. If it's lost, every journal is lost, so the handoff should say to keep a copy in a password manager.

## What you can use

Besides what is on the project card:

```
FROM SWITCHES, '../switches/index.js'. Settings type: SwitchesEnv.
- Feature is 'chat' | 'board' | 'games' | 'arcade' | 'music' | 'drawings' |
  'rooms' | 'journals'. FEATURES is the list of them.
- requireFeature(request, env, feature) returns who, like requireUser. It
  stops a kid with FEATURE_OFF (403). The parent always passes.
- listFeatures(env, accountId) returns { chat: true, board: false, ... }.
- whoHasFeature(env, feature) returns the IDs of everyone who is active and
  has it on. The parent is always in it.
```

## Addresses

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /journals` | user | `?before=` | `ok`, `entries` (20, newest first), `pinResetAt` |
| `PUT /journals/:id` | owner | `text`, `mood?`, `basedOn` | `ok`, `entry`. Makes it if it's new |
| `DELETE /journals/:id` | owner | | `ok` |

`basedOn` is the `updatedAt` the phone last had, or null for a new entry.

Errors: `INVALID_ENTRY` 400, `CHANGED_ELSEWHERE` 409 when a different phone saved it since, `NOT_FOUND` 404, also for someone else's.

## Watch out

- The label for `seal` is `journal:<accountId>:<entryId>`. An entry moved to another person then won't open.
- If the reply gets lost, the phone sends the same thing again. When the saved text and mood already match, answer `ok` and not `CHANGED_ELSEWHERE`.
- Check `basedOn` inside the `UPDATE ... WHERE`, not before it.
- If one entry won't open, still send the others. Mark that one `cannotOpen: true`, and log only its ID.
- Never put any of the text in a log, an error, or a notice.
- `journalsBackup` is `isPrivate: true`. It's already sealed, but this hides the dates too.
- Add `PRIVATE_SECRET` to `createTestEnv()`.

## Tests

- Look right in the table. The text and mood aren't there.
- The parent and another kid get `NOT_FOUND` for reading, changing, and deleting.
- After a PIN reset, the entries still open and `pinResetAt` is set, even if someone else logged in first.
- Two phones changing the same entry: the second gets `CHANGED_ELSEWHERE`.
