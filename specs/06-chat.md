# 6. Chat

Folder: `src/chat/`. Addresses: `/chat/`. Tables: `migrations/0006_chat.sql`.
Feature: `'chat'`. Every address needs it unless this says otherwise.

One chat for the whole family, and private chats between any two people.

## How it works

- **Family chat** has the ID `family` and always exists. Create it in the migration. Everyone is in it.
- **Private chats** have exactly two people. There are no other groups. Asking for a chat with someone gives the same one every time, no matter who asks.
- **The parent can't see private chats they aren't in.** Being admin gives nothing extra anywhere in this module.
- **Deleting** a message only removes it from the screen of the person who deleted it. Everyone else still has it. Anyone can delete any message they can see, for themselves.
- **Reactions:** one emoji per person per message. A new one replaces it.
- A message is 1 to 1,000 characters. No editing and no pictures.
- A new message sends the others a `chat` notice, key `chat:<chatId>`.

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
```

## Addresses

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /chat` | user | | `ok`, `chats`: `id`, `with` (an account ID, or null for family), `lastMessage` |
| `POST /chat/with/:accountId` | user | | `ok`, `chat` |
| `GET /chat/:chatId/messages` | in it | `?after=` or `?before=`, with neither for the newest 50 | `ok`, `messages`, `rev` |
| `POST /chat/:chatId/messages` | in it | `id`, `text` | `ok`, `message` |
| `DELETE /chat/:chatId/messages/:messageId` | in it | | `ok` |
| `PUT /chat/:chatId/messages/:messageId/reaction` | in it | `emoji`, or null to remove | `ok`, `message` |
| `POST /chat/:chatId/read` | in it | | `ok` |

Errors: `INVALID_MESSAGE` 400, `INVALID_REACTION` 400, `CANNOT_CHAT` 409 when a private message goes to yourself or to someone who is turned off or has Chat off, `NOT_FOUND` 404. A chat you aren't in is `NOT_FOUND`, so nobody can tell it exists.

## Watch out

- **Finding what's new:** each chat has a number, `rev`. Every message or reaction raises it by one and stamps that message with it, in one batch. `?after=<rev>` returns every message stamped higher, so a reaction on an old message shows up too.
- `?before=` is for scrolling up. Order by when messages were sent, not by `rev`.
- `lastMessage` skips messages this person deleted.
- Reading messages never writes. Only `POST .../read` puts the dot out.
- **Every table in `chatBackup` is `isPrivate: true`.** Otherwise the parent could read private chats in the backup.
- Two people opening a private chat at the same moment must still get one chat.

## Tests

- Kid 1 and Kid 2 chat. Kid 3 and the parent both get `NOT_FOUND` on every address for it.
- Kid 1 deletes a message. Kid 2 still sees it.
- `?after=` finds new messages and new reactions, and nothing else.
- A double tap sends one message and one notice.
- With Chat off, a kid is refused everywhere, and old messages are there when it's back on.
