# 10. Rooms

Folder: `src/rooms/`. Addresses: `/rooms/`. Tables: `migrations/0010_rooms.sql`.
Feature: `'rooms'`. Every address needs it unless this says otherwise.

Everybody gets a room to decorate, the parent too. Anyone in the family can visit.

## How it works

- **The room:** a color, a wallpaper, and decorations with a place, size, and order. Save the whole layout together. 60 decorations at most. The same item can be used more than once.
- **Items** have to be owned or free. Coins says which.
- **Posters:** up to 12, each one either an uploaded picture (`image`) or one of their own drawings. Hanging a drawing shares it, because the family can walk in and see it.
- **Sticky notes:** anyone can leave one in anyone's room, 200 characters at most. The room's owner, whoever wrote it, and the parent can take it down. The owner gets a `note` notice, key `room:<ownerId>`.
- A room that's never been touched still works. Use a default without saving anything.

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

FROM COINS, '../coins/index.js'. Settings type: CoinsEnv.
- planCredit(env, { accountId, amount, source }).statements goes in your
  batch. The same accountId and source never pays twice. It stops at the
  daily limit by itself.
- getEarned(env, accountId, source) returns what was really paid. Call it
  after the batch.
- getBalance(env, accountId).
- listOwnedItems(env, accountId) returns every item they can use, including
  free ones: { id, name, kind, art, hasPicture }. `kind` is 'wallpaper' or
  'decoration'.

FROM DRAWINGS, '../drawings/index.js'. Settings type: DrawingsEnv.
- getDrawing(env, drawingId) returns { id, accountId, title, isShared } or
  null.
- planShareDrawing(env, drawingId).statements makes it visible to the family.
- respondWithDrawing(request, env, drawingId) sends the picture. It doesn't
  check who is asking. You do that first.
```

## Addresses

`:who` is an account ID.

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /rooms/:who` | user | | `ok`, `room`: `color`, `wallpaper`, `things`, `posters`, `notes` |
| `PUT /rooms/me` | user | `color`, `wallpaper`, `things` | `ok`, `room` |
| `POST /rooms/me/posters` | user | picture as the body with `?id=&x=&y=&size=`, or JSON with `id`, `drawingId`, `x`, `y`, `size` | `ok`, `poster` |
| `PATCH /rooms/me/posters/:id` | user | `x?`, `y?`, `size?` | `ok`, `poster` |
| `DELETE /rooms/me/posters/:id` | user | | `ok` |
| `GET /rooms/:who/posters/:id/picture` | user | | the picture |
| `POST /rooms/:who/notes` | user | `id`, `text` | `ok`, `note` |
| `DELETE /rooms/:who/notes/:id` | owner, writer, admin | | `ok` |

Errors: `INVALID_ROOM` 400, `NOT_YOUR_ITEM` 403, `NOT_YOUR_DRAWING` 403, `TOO_MANY` 409, `NOT_FOUND` 404.

## Watch out

- Check every item in a layout with one `listOwnedItems` call, not one call each.
- Never trust a price, name, or owner sent by the phone.
- Keep the layout as one piece of JSON. Items are never deleted, so it needs no links. Posters need their own table, because files and drawings can be deleted.
- A poster's `drawing_id` uses `ON DELETE CASCADE`. Deleting the drawing takes the poster down. This is on purpose.
- Before showing a drawing poster, check it's still shared. If not, leave the poster out.
- If someone has Rooms off, their room can still be visited.

## Tests

- An item they don't own is refused, and the old layout stays.
- Kid 1 can't change Kid 2's room, but can leave a note.
- Kid 3 can't take down Kid 1's note in Kid 2's room.
- Deleting a drawing takes down its poster. Deleting an uploaded poster frees its space.
