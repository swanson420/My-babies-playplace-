# 5. Something broke

Folder: `src/broken/`. Addresses: `/broken/`. Tables: `migrations/0005_broken.sql`.

A button that tells the parent something on the site isn't working. Just that, not for telling on each other.

There's no switch for this one. Use `requireUser` and `requireAdmin`.

## How it works

- A report has who sent it, what they typed, which screen they were on, and when. Text is 500 characters at most, and may be empty, so a 6-year-old can just tap the button.
- The parent gets a `broken` notice, `feature: null`, key `broken:<id>`.
- When the parent marks it fixed, whoever sent it gets a `fixed` notice, key `fixed:<id>`, and the parent's dot goes out.
- Setting it back to not fixed puts out the `fixed` dot. The parent's dot doesn't come back.
- The parent can send reports too, and gets no notice about their own.

## What you can use

Besides what is on the project card:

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
| `POST /broken` | user | `id`, `text`, `screen` | `ok`, `report` |
| `GET /broken/mine` | user | | `ok`, `reports` |
| `GET /broken` | admin | | `ok`, `reports`, not fixed first |
| `PATCH /broken/:id` | admin | `isFixed` | `ok`, `report` |
| `DELETE /broken/:id` | admin | | `ok` |

Errors: `INVALID_REPORT` 400, `NOT_FOUND` 404.

## Watch out

- The report and the notice save in one batch.
- Deleting a report puts out its dots.
- Marking it fixed twice sends one notice.

## Tests

- A double tap makes one report.
- A kid can't read other people's reports.
- Marking it fixed lights the right kid's dot only.
