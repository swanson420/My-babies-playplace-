# Accounts: handoff

Who is using the site: the parent (one admin) and the kids. Every other module asks Accounts who is calling.

A test (`test/accounts/handoff.test.ts`) checks the tables below against the running code. Change them together.

## Using it from another module

Import only from `../accounts/index.js`. A test fails if a module reaches into another module's other files.

```ts
import { requireAdmin, requireUser } from '../accounts/index.js';
import type { AccountsEnv } from '../accounts/index.js';
import { json, serve } from '../shared/http.js';

export function handleGiftsRequest(request: Request, env: AccountsEnv): Promise<Response> {
  return serve('gifts', request, async () => {
    const who = await requireUser(request, env); // or requireAdmin for parent only
    return json({ ok: true, id: who.id });
  });
}
```

- `requireUser` and `requireAdmin` return `who`, or stop the request with the right reply.
- `identify` gives the answer without stopping: `in`, `paused`, or `out`. Only `in` may do anything.
- `listPeople` returns everyone's `id`, `role`, `displayName`, `avatar`, `color`, and `isActive`, parent first. People who are turned off are included, because old messages still need a name. Don't read the `accounts` table directly.
- A database problem throws and becomes `SERVER_ERROR`. It never looks like "logged out".
- `serve` turns errors into replies, logs unexpected ones, and adds `cache-control: no-store` unless the reply sets its own.
- To tell the person something went wrong, throw `new AppError(status, code, message)`.

`who` looks like this:

| Field | What it is |
|---|---|
| `id` | Never changes. Use it to link anything that belongs to this person. |
| `role` | `admin` or `kid` |
| `isActive` | Always `true` after `requireUser` |
| `displayName` | |
| `avatar` | Any short text. Fall back to a default if it isn't recognized. |
| `color` | Same as `avatar` |
| `lastHereAt` | When their last visit was, in milliseconds. `null` on the first visit. |
| `pinResetAt` | When the parent last gave them a new PIN. `null` if never. Unlike the message at login, this stays. |

## Adding a module

1. Code goes in `src/<module>/`, with an `index.ts` as its only public file.
2. Add one line to `MODULES` in `src/worker.ts`. The module then owns every address under its name.
3. If it needs its own setting or storage, add it to `SiteEnv` in `src/worker.ts` and to `createTestEnv()` in `test/shared/site.ts`.
4. Tables go in the next numbered file in `migrations/`. Never change one that has already been used online.
5. Tests go in `test/<module>/` and end in `.test.ts`. `npm test` finds them.
6. Tests get the whole site's settings from `createTestEnv()`, with every module's tables in place.

### Linking things to people

Anything about a person should point at `accounts(id)`. Which way depends on what it is:

- **Things they made or own**, such as songs, drawings, and messages: leave off `ON DELETE CASCADE`. A person who has these can't be removed by mistake.
- **Things the site keeps about them**, such as notices and settings: use `ON DELETE CASCADE`. These should never block removing someone added by mistake.

Only a kid who has never logged in can be removed. Everyone else can only be turned off.

### Saving together with another module

When one tap changes two modules, both changes must happen or neither. A finished game that pays coins is one example.

- The module being asked offers a function that returns prepared statements and doesn't run them.
- The module asking puts those in the same `env.DB.batch([...])` as its own.
- R2 can't join a batch. Save the file first, then record it in the batch. When deleting, do the batch first, then remove the file.

### Backing up

Every module gives Backup a list called `<module>Backup`, made with `tableBackup` from `../shared/backup.js`. `accountsBackup` is the example to copy. A test fails if a table is missing from every list.

`requireEmptySite(setupCode, env)` is only for Backup. It lets a backup go into a brand new site, where nobody can log in yet. The new site needs the same `PIN_SECRET`, or nobody's PIN will work.

## Settings

| Name | Needed | What it is for |
|---|---|---|
| `DB` | Yes | The D1 database |
| `PIN_SECRET` | Yes | Mixed into every PIN. Changing it makes every PIN stop working. |
| `SETUP_CODE` | Yes | Used once, for setup or for putting a backup into a new site |
| `RECOVERY_CODE` | No | Resets the parent's PIN, once. Set a new one after using it. |

## Routes

Bodies and replies are JSON. A `?` means optional.

| Route | Who | Send | Status | Reply |
|---|---|---|---|---|
| `GET /accounts/profiles` | anyone | | 200 | `ok`, `profiles` |
| `POST /accounts/setup` | anyone | `setupCode`, `people` | 201 | `ok`, `accounts` |
| `POST /accounts/recover` | anyone | `recoveryCode`, `newPin` | 200 | `ok`, `message` |
| `POST /accounts/login` | anyone | `accountId`, `pin`, `deviceId` | 200 | `ok`, `token`, `account`, `welcome`, `pinWasReset`, `message` |
| `POST /accounts/switch` | anyone | `newAccountId`, `pin`, `deviceId` | 200 | `ok`, `token`, `account`, `welcome`, `pinWasReset`, `message` |
| `POST /accounts/logout` | anyone | | 200 | `ok`, `message` |
| `GET /accounts/me` | user | | 200 | `ok`, `me` |
| `PATCH /accounts/me` | user | `avatar?`, `color?` | 200 | `ok`, `account`, `message` |
| `POST /accounts/admin/people` | admin | `displayName`, `avatar`, `color`, `pin`, `id?` | 201 | `ok`, `account` |
| `PATCH /accounts/admin/people/:id` | admin | `displayName?`, `avatar?`, `color?` | 200 | `ok`, `account`, `message` |
| `DELETE /accounts/admin/people/:id` | admin | | 200 | `ok`, `message` |
| `POST /accounts/admin/people/:id/reset-pin` | admin | `newPin` | 200 | `ok`, `message` |
| `POST /accounts/admin/people/:id/unlock` | admin | | 200 | `ok`, `message` |
| `POST /accounts/admin/people/:id/active` | admin | `isActive` | 200 | `ok`, `account`, `message` |
| `POST /accounts/admin/cleanup` | admin | | 200 | `ok`, `sessionsDeleted`, `attemptsDeleted` |

## Errors

Every error reply is `{ ok: false, code, message }`. The message is written for a kid to read. Screens should check `code`, never the message.

| Code | Status | When |
|---|---|---|
| `INVALID_JSON` | 400 | The body was not a JSON object |
| `INVALID_PIN` | 400 | A PIN was not 4 digits, sent as text |
| `INVALID_PROFILE` | 400 | A name, picture, or color was blank, invisible, or over 64 characters |
| `INVALID_ID` | 400 | An ID can't be used in a web address |
| `INVALID_ROLES` | 400 | Setup needs exactly one admin, and everyone else a kid |
| `INVALID_ACTIVE` | 400 | `isActive` was not true or false |
| `MISSING_DEVICE` | 400 | `deviceId` was blank or over 128 characters |
| `NOTHING_TO_CHANGE` | 400 | An edit had nothing in it |
| `CANNOT_DISABLE_ADMIN` | 400 | The parent can't be turned off |
| `NOT_LOGGED_IN` | 401 | No working login was sent |
| `WRONG_PIN` | 401 | On a new phone, also sends `triesLeft` |
| `BAD_SETUP_CODE` | 403 | |
| `BAD_RECOVERY_CODE` | 403 | |
| `ACCOUNT_OFF` | 403 | The parent has turned this person off |
| `ADMIN_ONLY` | 403 | A kid tried something only the parent can do |
| `NOT_FOUND` | 404 | No such person or address |
| `SETUP_DONE` | 409 | |
| `CODE_ALREADY_USED` | 409 | |
| `DUPLICATE_ID` | 409 | |
| `SITE_FULL` | 409 | There are already 5 people |
| `JUST_ADDED` | 409 | The same person was added seconds ago with a different PIN |
| `PERSON_IN_USE` | 409 | This person can only be turned off |
| `TRY_AGAIN` | 409 | The account changed during login. Ask for the PIN again. |
| `LOCKED` | 429 | Only on a new phone. Also sends `lockedSecondsLeft` |
| `SERVER_ERROR` | 500 | Something broke. It is in the server log. |

## How it behaves

- **Logging in:** the reply has a `token`, and also sets a cookie. Either one works. If both are sent and both are good, the token wins.
- **Staying logged in:** a login ends only after a year of not being used.
- **One login per person per phone.** A new one replaces the old one, except a double tap within 30 seconds, where both work.
- **`deviceId`** must be random (`crypto.randomUUID()`), made once per phone, and kept there. Never show it or send it anywhere else, because a phone someone has used before gets unlimited tries.
- **Wrong PINs:** a phone that person has logged in on before never has to wait. New phones share one count per person: 10 wrong tries make new phones wait 5 minutes, and every 10 after that, an hour. Tries are forgotten after a quiet day, or when that person logs in on a new phone.
- **Turning a kid off** locks them out right away and shows them as paused. Turning them back on needs no new login.
- **Resetting a PIN** logs that person out on every phone. Use this for a lost phone.
- **Unlocking** lets new phones try again right away.
- **"Last here"** starts a new visit after 30 minutes away.
- **5 people at most**, counting anyone turned off.
- **Adding the same kid twice** within 30 seconds makes one person.
