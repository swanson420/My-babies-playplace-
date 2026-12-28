# 4. Notices

Folder: `src/notices/`. Addresses: `/notices/`. Tables: `migrations/0004_notices.sql`.

The dots that say something is new, or it's your turn.

## How it works

- A notice is one row for one person and one `key`. If the row is there, the dot is on. Reading it deletes the row. There's no "read" column and no history.
- The same key again keeps one row and updates its time.
- A notice only points at something. It never holds the message, the post, or anything private.
- If the feature is off for that person, the notice is kept but not shown. Turn it back on and the dot is there.
- `feature: null` is always shown.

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

## What it must give other modules

Use these exact names. Later modules are already written around them.

```
FROM NOTICES, '../notices/index.js'. Settings type: NoticesEnv.
- planNotice(env, { to, kind, feature, key }).statements lights a dot. `to`
  is a list of account IDs. `kind` is 'chat' | 'turn' | 'game_over' | 'board'
  | 'note' | 'broken' | 'fixed'. `feature` is a Feature, or null. `key` says
  what it's about, like 'chat:<id>'. The same key twice is still one dot.
- planReadNotice(env, accountId, key).statements puts out one person's dot.
- planForgetNotice(env, key).statements puts it out for everyone.
- All three go in your batch. Don't send a person a notice about something
  they did themselves.
```

## Addresses

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /notices` | user | | `ok`, `notices` (`key`, `kind`, `feature`, `createdAt`, newest first, 50 at most), `dots` (how many for each feature, and `other` for none) |
| `POST /notices/read` | user | `key` or `feature` | `ok` |

Errors: `INVALID_NOTICE` 400.

## Watch out

- Phones ask for `GET /notices` every few seconds. It must never write, and it needs an index on the person.
- Reading a notice that's already gone is fine. Answer `ok`.
- `planNotice` with an empty `to` gives no statements.
- A person can only read or clear their own.

## Tests

- The same key twice is one dot.
- One person clearing theirs leaves everyone else's.
- Turning a feature off hides its dots, and turning it on brings them back.
- If the batch it's in fails, no dot appears.
