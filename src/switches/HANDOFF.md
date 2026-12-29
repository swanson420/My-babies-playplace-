# Feature Switches Module — Handoff (`src/switches`)

Controls which family features each kid account can access. Backed by the `feature_switches` table in D1 (`migrations/0003_switches.sql`).

## Public Exports (`src/switches/index.ts`)

Import only from `src/switches/index.js` — never from internal files.

* **`SwitchesEnv`**: Type alias for `AccountsEnv` (no extra bindings required).
* **`FEATURES`**: Readonly tuple of valid feature keys:
  `['chat', 'board', 'games', 'arcade', 'music', 'drawings', 'rooms', 'journals']`
* **`Feature`**: Union type of valid feature keys (`(typeof FEATURES)[number]`).
* **`FeatureMap`**: `Record<Feature, boolean>`.
* **`requireFeature(request, env, feature)`**: Primary authorization gate for protected routes in other modules. Calls `requireUser(request, env)` first, then checks `feature_switches` for kid accounts. Returns the caller info from `requireUser` on success; throws `AppError` on failure.
* **`listFeatures(env, accountId)`**: Returns the full `FeatureMap` for one account (missing rows default to `true`). Checks `role === 'admin'` via `listPeople(env)` and returns all `true` for admin accounts even if a stray row exists in D1. Delegates the D1 lookup to the internal `readAccountFeatures` helper. Still intended for display—always gate protected routes with `requireFeature`.
* **`whoHasFeature(env, feature)`**: Returns `string[]` of IDs for active accounts that have `feature` turned on (admin is always included, even if a stray row exists in `feature_switches`).
* **`handleSwitchesRequest(request, env)`**: Worker route handler, wrapped in `serve`, mounted under `/switches` in `src/worker.ts`.
* **`switchesBackup`**: Backup descriptor exported from `./backup.js` for the future Backup module.

## HTTP Routes

| Method & Path | Who | Request Body | Success Response |
| --- | --- | --- | --- |
| `GET /switches/me` | Any active user (`requireUser`) | None | `200 { ok: true, features: FeatureMap }` (admin always receives all `true`) |
| `GET /switches` | `admin` (`requireAdmin`) | None | `200 { ok: true, people: Array<{ id: string, features: FeatureMap }> }` (kids only) |
| `PUT /switches/:accountId/:feature` | `admin` (`requireAdmin`) | `{ isOn: boolean }` | `200 { ok: true, features: FeatureMap }` |

## Error Codes

| HTTP | Code | When It Fires |
| --- | --- | --- |
| `403` | `ACCOUNT_OFF` | Caller account is paused (`requireUser` runs before `FEATURE_OFF`) |
| `403` | `ADMIN_ONLY` | Kid calls `GET /switches` or `PUT /switches/:accountId/:feature` |
| `403` | `FEATURE_OFF` | Kid calls `requireFeature` for a feature turned off (`is_on = 0`) |
| `400` | `UNKNOWN_FEATURE` | `:feature` is not in `FEATURES` |
| `400` | `INVALID_JSON` | Request body is missing, `null`, or not an object |
| `400` | `INVALID_SWITCH` | `isOn` is missing or not a boolean |
| `400` | `CANNOT_SWITCH_ADMIN` | Admin attempts to toggle a switch on an `admin` account |
| `400` | `INVALID_ID` | Malformed percent-encoding in URL path segments |
| `404` | `NOT_FOUND` | `:accountId` does not exist, empty path segment (double slash), or unknown route under `/switches` |

## Red-Team & Cross-Module Constraints

1. **Storage-layer enforcement:** `migrations/0003_switches.sql` enforces `CHECK` constraints on both `feature` (only the 8 valid keys) and `is_on` (`0` or `1`), preventing junk feature bloat or invalid integers via backup restores or direct SQL.
2. **Admin immunity invariant:** Both `requireFeature` and `listFeatures` return enabled state for `admin` accounts even if a poisoned `is_on = 0` row exists in `feature_switches`. `whoHasFeature` likewise includes active `admin` accounts.
3. **Auth-check precedence prevents probing:** On `requireFeature`, `requireUser` runs before the switch query so a paused kid gets `403 ACCOUNT_OFF` and cannot probe which features are off. On `PUT /switches/:accountId/:feature`, `requireAdmin` runs before parsing `:accountId`, `:feature`, or the JSON body so kids and unauthenticated callers cannot enumerate accounts or feature names.
4. **Fail-open default / fail-closed errors:** Missing rows in `feature_switches` default to `true` (on). A D1 exception fails closed (`500` via `serve()`).
5. **Query efficiency (no N+1):** `GET /switches` fetches `listPeople(env)` once and loads `feature_switches` in a single query mapped by `account_id`. `GET /switches/me` and `PUT /switches/:accountId/:feature` call the internal `readAccountFeatures` helper directly after role verification instead of re-fetching `listPeople(env)`.
6. **Long-lived connections (TOCTOU):** `requireFeature` checks D1 once per HTTP request. Any future WebSocket or streaming module should re-check `requireFeature` periodically or on message events so a flipped switch terminates active sessions promptly.
7. **Backup restore ordering:** `feature_switches.account_id` has a foreign key `REFERENCES accounts(id) ON DELETE CASCADE`. The Backup module must restore `accountsBackup` before `switchesBackup`, or D1 will abort the restore batch on constraint failure.
8. **Path & payload safety:** `src/worker.ts` uses `Object.hasOwn(MODULES, name)` (prototype-pollution safe). `handleSwitchesRequest` trims leading/trailing slashes, rejects empty path segments (e.g., double slashes) with `404 NOT_FOUND`, uses `safeDecode` on `:accountId` and `:feature`, and reads the body with the shared `readJson`, which refuses anything that isn't an object.

## Test Coverage (`test/switches/switches.test.ts`)

* Core switch behavior: default all-on for new kids and admin, per-kid isolation, toggling off and back on, `whoHasFeature` filtering.
* Authorization & error codes: `ADMIN_ONLY` on `GET /switches` and `PUT`, `ACCOUNT_OFF` precedence over `FEATURE_OFF`, `UNKNOWN_FEATURE`, `INVALID_SWITCH`, `CANNOT_SWITCH_ADMIN`, `NOT_FOUND`.
* Red-team & edge cases: admin immunity with a poisoned `is_on = 0` row in D1, `INVALID_ID` on malformed percent-encoding, `ADMIN_ONLY` precedence on `PUT` with invalid params/body, `null` JSON body returning `400 INVALID_JSON`, and double-slash paths returning `404 NOT_FOUND`.
