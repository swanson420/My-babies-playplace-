# 3. Feature switches

Folder: `src/switches/`. Addresses: `/switches/`. Tables: `migrations/0003_switches.sql`.

The parent turns features on and off for each kid. Most later modules ask this one before doing anything.

## How it works

- Everything starts on, including for a kid added later.
- Only save a row when something is turned off or back on. No row means on.
- Turning a feature off never deletes anything in it.
- The parent's own features can't be turned off.
- There is no switch for coins, notices, "Something broke", or backup.

## What it must give other modules

Use these exact names. Later modules are already written around them.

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
| `GET /switches/me` | user | | `ok`, `features` |
| `GET /switches` | admin | | `ok`, `people`: each kid's `id` and `features` |
| `PUT /switches/:accountId/:feature` | admin | `isOn` | `ok`, `features` |

Errors: `FEATURE_OFF` 403, `UNKNOWN_FEATURE` 400, `INVALID_SWITCH` 400 when `isOn` isn't true or false, `CANNOT_SWITCH_ADMIN` 400, `NOT_FOUND` 404.

## Watch out

- Check the person first, then the feature. Someone turned off gets `ACCOUNT_OFF`, never `FEATURE_OFF`.
- `requireFeature` runs on nearly every request, so keep it to one small lookup after login.

## Tests

- A new kid has everything on.
- Turning Chat off for Kid 1 changes nothing for Kid 2.
- It works again when turned back on.
- A kid can't change a switch, not even their own.
- `whoHasFeature` leaves out people who are turned off.
