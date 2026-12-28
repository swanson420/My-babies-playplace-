# 9. Drawings and stickers

Folder: `src/drawings/`. Addresses: `/drawings/`. Tables: `migrations/0009_drawings.sql`.
Feature: `'drawings'`. Every address needs it unless this says otherwise.

A drawing pad and a sticker book.

## How it works

**Drawings**
- A drawing is a picture (`image`, `scope: 'personal'`) with a title.
- Only the person who made it can see it until they share it. The parent can't see it before then, either.
- Sharing shows it to the whole family. It can be unshared.
- Saving over a drawing puts in the new picture and deletes the old one.

**Sticker pages**
- A page is a title and a list of stickers: which one, where, how big, and how it's turned. The sticker pictures come with the site, so nothing is uploaded.
- Only the person who made it can see it. 100 stickers at most on a page.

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
| `GET /drawings` | user | | `ok`, `drawings`, their own |
| `GET /drawings/shared` | user | | `ok`, `drawings`, everyone's shared ones |
| `POST /drawings` | user | picture as the body, `?id=&title=` | `ok`, `drawing` |
| `PUT /drawings/:id/picture` | owner | picture as the body | `ok`, `drawing` |
| `PATCH /drawings/:id` | owner | `title?`, `isShared?` | `ok`, `drawing` |
| `DELETE /drawings/:id` | owner | | `ok` |
| `GET /drawings/:id/picture` | owner, or anyone if shared | | the picture |
| `GET /drawings/pages` | user | | `ok`, `pages` |
| `PUT /drawings/pages/:id` | owner | `title`, `stickers` | `ok`, `page`. Makes it if it's new |
| `DELETE /drawings/pages/:id` | owner | | `ok` |

Errors: `INVALID_DRAWING` 400, `INVALID_PAGE` 400, `NOT_FOUND` 404, also for someone else's.

## Watch out

- `pages` and `shared` are words in the address, so an ID can't be either one.
- Replacing a picture is one batch: commit the new file, point the drawing at it, and plan the old one's delete. Then remove the old bytes.
- Set `cache-control: private, no-cache` on pictures. Otherwise an old version shows for an hour, or another kid on the same phone sees a private one.
- Rooms and the board will link to drawings with their own rules for when one is deleted, so deleting a drawing always works. Don't check them.

## Tests

- Nobody but the owner can see an unshared drawing, by any address.
- Saving over a drawing leaves one file and the right storage total.
- A failed upload leaves the old picture alone.
