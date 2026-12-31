import { it } from 'node:test';
import assert from 'node:assert/strict';
import { planCredit } from '../../src/coins/index.js';
import { leaveCoins } from '../shared/family.js';
import { all, almostWon, bal, barrier, createFamily, justBeforeSave, move, sorted } from './kit.js';
const buy = (id: string) => `POST /coins/items/${id}/buy`;

it('COINS 1: spending the same coins twice', async () => {
  const f = await createFamily();
  for (const who of ['kid1', 'kid2']) await leaveCoins(f.env, who, 50);
  assert.equal(await bal(f, 'kid1'), 50);
  let done = barrier(f, 2);
  const two = await Promise.all([f.send('kid1', buy('wall-space')), f.send('kid1', buy('dec-bookshelf'))]);
  done();
  assert.deepEqual(sorted(two), [200, 409]);
  assert.equal(two.find((x) => x.status === 409)!.code, 'NOT_ENOUGH_COINS');
  assert.equal(await bal(f, 'kid1'), 0);
  assert.equal((await all(f, "SELECT * FROM owned_items WHERE account_id='kid1'")).length, 1);
  done = barrier(f, 5);
  const same = await Promise.all([1, 2, 3, 4, 5].map(() => f.send('kid2', buy('wall-ocean'))));
  done();
  assert.deepEqual(sorted(same), [200, 409, 409, 409, 409]);
  assert.equal(await bal(f, 'kid2'), 25);
});

it("COINS 2: two wins landing together can't go past 100 a day", async () => {
  const f = await createFamily();
  await almostWon(f, 'a');
  await almostWon(f, 'b');
  await f.env.DB.batch(planCredit(f.env, { accountId: 'kid1', amount: 95, source: 'game:earlier' }).statements);
  assert.equal(await bal(f, 'kid1'), 1095);
  const done = barrier(f, 2);
  const r = await Promise.all(['a', 'b'].map((id) => move(f, 'kid1', id, 7, { col: 0 })));
  done();
  assert.deepEqual(sorted(r), [200, 200]);
  const me = await f.send('kid1', 'GET /coins/me');
  assert.deepEqual([me.earnedToday, me.balance], [100, 1100]);
  assert.equal(await bal(f, 'kid2'), 1020);
});

it("COINS 3: spending somebody else's coins, setting prices, and a price jump mid-buy", async () => {
  const f = await createFamily();
  for (const who of ['kid1', 'kid2']) await leaveCoins(f.env, who, 50);
  assert.equal((await f.send('kid1', buy('dec-lamp'), { accountId: 'kid2', price: 0 })).status, 200);
  assert.deepEqual([await bal(f, 'kid1'), await bal(f, 'kid2')], [25, 50]);
  assert.equal((await f.send('kid1', 'PATCH /coins/items/wall-space', { price: 0 })).status, 403);
  assert.equal((await f.send('kid1', 'POST /coins/me', { balance: 999 })).status, 404);
  const ran = justBeforeSave(f, async () =>
    assert.equal((await f.send('admin', 'PATCH /coins/items/wall-space', { price: 100 })).status, 200)
  );
  const late = await f.send('kid2', buy('wall-space'));
  ran();
  assert.deepEqual([late.status, late.code], [409, 'NOT_ENOUGH_COINS']);
  assert.equal(await bal(f, 'kid2'), 50);
  assert.equal((await all(f, "SELECT * FROM owned_items WHERE account_id='kid2'")).length, 0);
});
