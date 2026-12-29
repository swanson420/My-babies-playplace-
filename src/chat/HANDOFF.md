# Chat

One chat for the whole family (`family`) and private chats between any two people. Every address requires the `chat` feature switch (`requireFeature(request, env, 'chat')`).

## What other modules use

Import only from `../chat/index.js`.

| Name | What it does |
|---|---|
| `handleChatRequest(request, env)` | Handles every request under `/chat/`. |
| `ChatEnv` | Same settings as `NoticesEnv`. Adds no new settings. |
| `chatBackup` | Backup parts for `chats`, `chat_messages`, `chat_deletions`, and `chat_reactions`. Every table is `isPrivate: true`. |

## Addresses

Bodies and replies are JSON.

| Route | Who | Send | Status | Reply |
|---|---|---|---|---|
| `GET /chat` | user (`chat`) | | 200 | `ok`, `chats` (`id`, `with`, `lastMessage`) |
| `POST /chat/with/:accountId` | user (`chat`) | | 200 | `ok`, `chat` |
| `GET /chat/:chatId/messages` | in it (`chat`) | `?after=<rev>` or `?before=<ms\|messageId>` | 200 | `ok`, `messages`, `rev` |
| `POST /chat/:chatId/messages` | in it (`chat`) | `id`, `text` | 201 (200 on same-person double tap) | `ok`, `message` |
| `DELETE /chat/:chatId/messages/:messageId` | in it (`chat`) | | 200 | `ok` |
| `PUT /chat/:chatId/messages/:messageId/reaction` | in it (`chat`) | `emoji`, or `null` to remove | 200 | `ok`, `message` |
| `POST /chat/:chatId/read` | in it (`chat`) | | 200 | `ok` |

Each `message` has `id`, `chatId`, `senderId`, `text`, `createdAt`, `rev`, and `reactions` (`Record<accountId, emoji>`).

## Errors

Every error reply is `{ ok: false, code, message }`.

| Code | Status | When |
|---|---|---|
| `INVALID_MESSAGE` | 400 | Invalid `id` (including dot segments `.`, `..`), blank or >1,000 Unicode char `text`, invalid `?after=` / oversized numeric `?before=`, or both `?after=` and `?before=` |
| `INVALID_REACTION` | 400 | `emoji` is not `null` and not a 1–32 Unicode char non-whitespace string |
| `INVALID_JSON` | 400 | The body was not a JSON object |
| `INVALID_ID` | 400 | Malformed percent-encoding in a path segment |
| `FEATURE_OFF` | 403 | Kid does not have `chat` enabled |
| `NOT_FOUND` | 404 | Unknown chat/message/route, private chat the caller (including `admin`) is not in, or message ID belonging to another chat or person |
| `CANNOT_CHAT` | 409 | Private chat with yourself, a paused person, or a person with `chat` turned off |
| `SERVER_ERROR` | 500 | Something unexpected broke. It is in the server log. |

It can also answer with the login errors in `src/accounts/HANDOFF.md`.

## How it behaves

- `admin` has no extra access anywhere in this module and gets `NOT_FOUND` on private chats they are not in.
- Private chat creation uses `UNIQUE (member_a, member_b)` with `ON CONFLICT DO NOTHING` and a deterministic `dm_<sha256>` ID so concurrent opens produce one chat.
- Every new message or changed reaction bumps `chats.rev` by 1 and stamps `chat_messages.rev` in the same `env.DB.batch`. `?after=<rev>` returns every non-deleted message with `m.rev > rev`.
- Deleting a message adds a row to `chat_deletions` for the caller only; everyone else still sees it, and `lastMessage` skips messages the caller deleted.
- Reading messages never writes; only `POST /chat/:chatId/read` clears the `chat:<chatId>` notice dot.
- A new message lights `chat` notice key `chat:<chatId>` (`feature: 'chat'`) for all other active recipients who have `chat` turned on.
- Every table in `chatBackup` is marked `isPrivate: true`.
