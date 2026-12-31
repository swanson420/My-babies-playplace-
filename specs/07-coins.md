# 7. Coins and room items

Folder: `src/coins/`. Addresses: `/coins/`. Tables: `migrations/0007_coins.sql`.

Kids earn coins from family games and spend them on things for their room. This module has the coins and the shop. Rooms decides where things go.

There's no switch for coins. Buying and the shop need the `'rooms'` feature, because there's nowhere to put things without a room.

## How it works

**Coins**
- Everyone starts with 1,000.
- They can earn up to 100 a day. A payment that goes past that pays what's left.
- Nobody can go below 0, and nothing takes coins except buying.
- Keep a list of every payment and purchase, and add it up for the balance. Don't store the balance too, or the two can disagree.
- Put the 1,000, the 100, and the game payments' daily limit in one small `settings.ts`.
- "A day" starts at midnight for the family. Add an optional setting, `FAMILY_TIME_ZONE`, such as `America/New_York`. Without it, use `UTC`.

**Items**
- An item is a `wallpaper` or a `decoration`, with a name and a price from 0 to 1,000. Price 0 is free and belongs to everybody.
- Built-in items have an `art` name the screens know how to draw. Items the parent adds have a picture instead.
- Put about 12 built-in items in the migration: 3 free wallpapers, 3 free decorations, and 6 more at 25, 50, 100, and 250.
- Once bought, an item is theirs for good. Taking it out of the shop doesn't take it from anyone. Items are never deleted.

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
```

## Addresses

| Route | Who | Send | Reply |
|---|---|---|---|
| `GET /coins/me` | user | | `ok`, `balance`, `earnedToday`, `mostPerDay` |
| `GET /coins/items` | user | | `ok`, `items`, each with `isOwned`. Kids only see what's for sale or theirs |
| `GET /coins/items/:id/picture` | user | | the picture |
| `POST /coins/items/:id/buy` | user | | `ok`, `balance`, `item` |
| `POST /coins/items` | admin | picture as the body, `?id=&name=&kind=&price=` | `ok`, `item` |
| `PATCH /coins/items/:id` | admin | `name?`, `price?`, `isForSale?` | `ok`, `item` |

Errors: `INVALID_ITEM` 400, `NOT_ENOUGH_COINS` 409, `ALREADY_OWNED` 409, `NOT_FOR_SALE` 409, `NOT_FOUND` 404.

## Watch out

- **Buying** has to check the balance and take the coins in the same statement: `INSERT ... SELECT ... WHERE` the balance covers it. Then the second statement gives the item only if the first one worked. Checking first and paying after lets two phones spend the same coins.
- **Paying** is the same idea: one `INSERT OR IGNORE ... SELECT` that works out what's left today, with a unique rule on the person and `source`.
- No address lets anyone add coins.
- No notice for buying something. They were there.

## Tests

- Two purchases at once with coins for one: only one works, and the balance is never below 0.
- The same `source` twice pays once.
- 95 earned today plus 15 pays 5.
- Tomorrow they can earn again, going by the family's time zone.
- An item taken out of the shop still belongs to whoever bought it.
