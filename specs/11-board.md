# 11. Family board

Folder: `src/board/`. Addresses: `/board/`. Tables: `migrations/0011_board.sql`.
Feature: `'board'`. Every address needs it unless this says otherwise.

Posts the whole family sees.

## How it works

- A post has text (1,000 characters at most), and can have one photo or one of the poster's own drawings. It needs at least one of the three.
- Posting a drawing shares it.
- **Reactions:** one emoji per person per post. No comments. That's what chat is for.
- Whoever wrote a post can delete it, and so can the parent. It's gone for everyone. This isn't like chat.
- A new post sends everyone else with the board on a `board` notice, key `board`. It's one dot no matter how many posts.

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

FROM NOTICES, '../notices/index.js'. Settings type: NoticesEnv.
- planNotice(env, { to, kind, feature, key }).statements lights a dot. `to`
  is a list of account IDs. `kind` is 'chat' | 'turn' | 'game_over' | 'board'
  | 'note' | 'broken' | 'fixed'. `feature` is a Feature, or null. `key` says
  what it's about, like 'chat:<id>'. The same key twice is still one dot.
- planReadNotice(env, accountId, key).statements puts out one person's dot.
- planForgetNotice(env, key).statements puts it out for everyone.
- All three go in your batch. Don't send a person a notice about something
  they did themselves.

FROM DRAWINGS, '../drawings/index.js'. Settings type: DrawingsEnv.
- getDrawing(env, drawingId) returns { id, accountId, title, isShared } or
  null.
- planShareDrawing(env, drawingId).statements makes it visible to the family.
- respondWithDrawing(request, env, drawingId) sends the picture. It doesn't
  check who is asking. You do that first.
```

## Addresses

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /board` | user | `?rev=` or `?before=` | `ok`, `changed: false`, or `ok`, `changed: true`, `posts` (30, newest first), `rev` |
| `POST /board` | user | photo as the body with `?id=&text=`, or JSON with `id`, `text`, `drawingId?` | `ok`, `post` |
| `DELETE /board/:id` | writer, admin | | `ok` |
| `PUT /board/:id/reaction` | user | `emoji`, or null to remove | `ok`, `post` |
| `GET /board/:id/picture` | user | | the photo or drawing |
| `POST /board/read` | user | | `ok` |

Errors: `INVALID_POST` 400, `INVALID_REACTION` 400, `NOT_YOUR_DRAWING` 403, `NOT_FOUND` 404.

## Watch out

- One number, `rev`, for the whole board. Posting, deleting, and reacting all raise it in the same batch. If the phone's `rev` matches, answer `changed: false` without loading posts.
- `drawing_id` uses `ON DELETE SET NULL`. This is on purpose. A post whose drawing was deleted or unshared stays, and says `pictureGone: true`. So the "needs at least one" check goes in the code, not in the table.
- A photo is saved with `scope: 'family'`, and deleting the post deletes it.

## Tests

- Posting someone else's drawing is refused.
- Deleting the drawing leaves the post, and nothing breaks.
- Everyone but the writer gets one dot, even after three posts.
- A kid can't delete another kid's post. The parent can.
