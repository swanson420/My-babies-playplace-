import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { getBalance, getEarned, listOwnedItems, planCredit } from '../../src/coins/index.js';
import { createFamily, leaveCoins } from '../shared/family.js';

describe('coins and shop', () => {
  afterEach(() => {
    mock.timers.reset();
  });

  it('starts everyone with 1000 coins and lists built-in items', async () => {
    const { send } = await createFamily();

    const me = await send('kid1', 'GET /coins/me');
    assert.equal(me.status, 200);
    assert.equal(me.ok, true);
    assert.equal(me.balance, 1000);
    assert.equal(me.earnedToday, 0);
    assert.equal(me.mostPerDay, 100);

    const shop = await send('kid1', 'GET /coins/items');
    assert.equal(shop.status, 200);
    assert.equal(shop.items.length, 15);
    assert.equal(shop.items.filter((i: { price: number; isOwned: boolean }) => i.price === 0 && i.isOwned).length, 6);
  });

  it('allows only one of two simultaneous purchases with coins for one', async () => {
    const { env, send } = await createFamily();

    // Kid1 has 50 coins left; both items cost 50.
    await leaveCoins(env, 'kid1', 50);
    const [buyA, buyB] = await Promise.all([
      send('kid1', 'POST /coins/items/wall-space/buy'),
      send('kid1', 'POST /coins/items/dec-bookshelf/buy'),
    ]);

    const statuses = [buyA.status, buyB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const failed = buyA.status === 409 ? buyA : buyB;
    assert.equal(failed.code, 'NOT_ENOUGH_COINS');

    const me = await send('kid1', 'GET /coins/me');
    assert.equal(me.balance, 0);
  });

  it('pays the same source only once', async () => {
    const { env, send } = await createFamily();

    const plan1 = planCredit(env, { accountId: 'kid1', amount: 20, source: 'game:match-1' });
    const plan2 = planCredit(env, { accountId: 'kid1', amount: 20, source: 'game:match-1' });
    await env.DB.batch([...plan1.statements, ...plan2.statements]);

    assert.equal(await getEarned(env, 'kid1', 'game:match-1'), 20);
    assert.equal(await getBalance(env, 'kid1'), 1020);

    const me = await send('kid1', 'GET /coins/me');
    assert.equal(me.balance, 1020);
    assert.equal(me.earnedToday, 20);
  });

  it('caps daily earnings at 100 so 95 plus 15 pays 5', async () => {
    const { env, send } = await createFamily();

    await env.DB.batch(planCredit(env, { accountId: 'kid1', amount: 95, source: 'game:a' }).statements);
    await env.DB.batch(planCredit(env, { accountId: 'kid1', amount: 15, source: 'game:b' }).statements);
    await env.DB.batch(planCredit(env, { accountId: 'kid1', amount: 10, source: 'game:c' }).statements);

    assert.equal(await getEarned(env, 'kid1', 'game:a'), 95);
    assert.equal(await getEarned(env, 'kid1', 'game:b'), 5);
    assert.equal(await getEarned(env, 'kid1', 'game:c'), 0);

    const me = await send('kid1', 'GET /coins/me');
    assert.equal(me.balance, 1100);
    assert.equal(me.earnedToday, 100);
  });

  it('resets the daily cap at midnight in the family time zone', async () => {
    mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const { env, send } = await createFamily();
    env.FAMILY_TIME_ZONE = 'America/New_York';

    // 2026-01-15 04:30:00Z is 2026-01-14 23:30:00 EST (still Jan 14 for the family).
    mock.timers.setTime(new Date('2026-01-15T04:30:00.000Z').getTime());
    await env.DB.batch(planCredit(env, { accountId: 'kid1', amount: 100, source: 'game:day1' }).statements);
    assert.equal((await send('kid1', 'GET /coins/me')).earnedToday, 100);

    // 2026-01-15 05:01:00Z is 2026-01-15 00:01:00 EST (midnight passed -> new day).
    mock.timers.setTime(new Date('2026-01-15T05:01:00.000Z').getTime());
    assert.equal((await send('kid1', 'GET /coins/me')).earnedToday, 0);

    await env.DB.batch(planCredit(env, { accountId: 'kid1', amount: 25, source: 'game:day2' }).statements);
    assert.equal(await getEarned(env, 'kid1', 'game:day2'), 25);
    assert.equal((await send('kid1', 'GET /coins/me')).balance, 1125);
  });

  it('keeps an item owned after the parent takes it out of the shop', async () => {
    const { env, send } = await createFamily();

    const buy = await send('kid1', 'POST /coins/items/wall-ocean/buy');
    assert.equal(buy.status, 200);
    assert.equal(buy.balance, 975);

    const hide = await send('admin', 'PATCH /coins/items/wall-ocean', { isForSale: false });
    assert.equal(hide.status, 200);
    assert.equal(hide.item.isForSale, false);

    // Kid1 still owns it and still sees it.
    const kid1Owned = await listOwnedItems(env, 'kid1');
    assert.equal(kid1Owned.some((i) => i.id === 'wall-ocean'), true);
    const kid1Shop = await send('kid1', 'GET /coins/items');
    assert.equal(kid1Shop.items.some((i: { id: string; isOwned: boolean }) => i.id === 'wall-ocean' && i.isOwned), true);

    // Kid2 cannot see it or buy it.
    const kid2Shop = await send('kid2', 'GET /coins/items');
    assert.equal(kid2Shop.items.some((i: { id: string }) => i.id === 'wall-ocean'), false);
    const kid2Buy = await send('kid2', 'POST /coins/items/wall-ocean/buy');
    assert.equal(kid2Buy.status, 409);
    assert.equal(kid2Buy.code, 'NOT_FOR_SALE');
  });

  it('blocks shop and buying when rooms feature is off, while /coins/me still works', async () => {
    const { send } = await createFamily();

    await send('admin', 'PUT /switches/kid1/rooms', { isOn: false });
    assert.equal((await send('kid1', 'GET /coins/me')).status, 200);

    const shop = await send('kid1', 'GET /coins/items');
    assert.equal(shop.status, 403);
    assert.equal(shop.code, 'FEATURE_OFF');

    const buy = await send('kid1', 'POST /coins/items/wall-ocean/buy');
    assert.equal(buy.status, 403);
    assert.equal(buy.code, 'FEATURE_OFF');
  });

  it('lets the parent add an item with a picture, once, and kids can buy it', async () => {
    const { env, send, fetchAs } = await createFamily();
    const picture = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
    const add = (who: string) =>
      fetchAs(who, 'POST /coins/items?id=dino&name=Dino%20Lamp&kind=decoration&price=40', picture, {
        'content-length': String(picture.length),
      });

    assert.equal((await add('kid1')).status, 403);
    assert.equal((await add('admin')).status, 201);
    const again = (await (await add('admin')).json()) as Record<string, any>;
    assert.deepEqual([again.ok, again.item.hasPicture, again.item.art], [true, true, null]);
    const files = await env.DB.prepare('SELECT COUNT(*) AS n FROM files').first<{ n: number }>();
    assert.equal(files!.n, 1);

    const shown = await fetchAs('kid1', 'GET /coins/items/dino/picture');
    assert.deepEqual(new Uint8Array(await shown.arrayBuffer()), picture);
    assert.equal((await send('kid1', 'POST /coins/items/dino/buy')).balance, 960);
    assert.equal((await send('kid1', 'PATCH /coins/items/dino', { price: 0 })).code, 'ADMIN_ONLY');
    assert.equal((await send('admin', 'PATCH /coins/items/dino', { price: 1001 })).code, 'INVALID_ITEM');

    // Kid 2 can still see the picture in Kid 1's room after it leaves the shop.
    await send('admin', 'PATCH /coins/items/dino', { isForSale: false });
    assert.equal((await fetchAs('kid2', 'GET /coins/items/dino/picture')).status, 200);
  });
});
