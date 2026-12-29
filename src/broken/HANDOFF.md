# Broken

A button that lets the family tell the parent when something on the site isn't working. There is no switch for this module.

## What other modules use

Import only from `../broken/index.js`.

| Name | What it does |
|---|---|
| `handleBrokenRequest(request, env)` | Handles every request under `/broken/`. |
| `BrokenEnv` | Same settings as `NoticesEnv`. Adds no new settings. |
| `brokenBackup` | Backup part for `broken_reports`. |

## Addresses

Bodies and replies are JSON.

| Route | Who | Send | Status | Reply |
|---|---|---|---|---|
| `POST /broken` | user | `id`, `text`, `screen` | 201 (200 on same-person double tap) | `ok`, `report` |
| `GET /broken/mine` | user | | 200 | `ok`, `reports` (newest first) |
| `GET /broken` | admin | | 200 | `ok`, `reports` (not fixed first) |
| `PATCH /broken/:id` | admin | `isFixed` | 200 | `ok`, `report` |
| `DELETE /broken/:id` | admin | | 200 | `ok` |

Each `report` has `id`, `reporterId`, `text`, `screen`, `isFixed`, `fixedAt`, and `createdAt`.

## Errors

Every error reply is `{ ok: false, code, message }`.

| Code | Status | When |
|---|---|---|
| `INVALID_REPORT` | 400 | Invalid `id` (including reserved `mine`, `.`, `..`), `text` over 500 characters or not text, `screen` over 200 characters or not text, or `isFixed` not true/false |
| `INVALID_JSON` | 400 | The body was not a JSON object |
| `INVALID_ID` | 400 | An ID can't be used in a web address |
| `NOT_FOUND` | 404 | No such report, address, or another person's report ID |
| `SERVER_ERROR` | 500 | Something unexpected broke. It is in the server log. |

It can also answer with the login errors in `src/accounts/HANDOFF.md`.

## How it behaves

- `text` may be empty (`""`) and is 500 Unicode characters at most.
- `screen` may be empty (`""`) and is 200 Unicode characters at most.
- Saving a report and lighting the parent's `broken` notice (`feature: null`, key `broken:<id>`) happen in one `env.DB.batch`.
- The parent gets no notice about a report they sent themselves.
- Marking a report fixed lights the reporter's `fixed` notice (`feature: null`, key `fixed:<id>`) unless the reporter is the parent, and clears the parent's `broken:<id>` dot. Marking it fixed twice sends one notice.
- Setting `isFixed` back to `false` clears the `fixed:<id>` dot and does not bring back the parent's dot.
- Deleting a report removes the row and forgets both `broken:<id>` and `fixed:<id>` dots in one batch.
