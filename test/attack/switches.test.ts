import { it } from 'node:test';
import assert from 'node:assert/strict';
import { almostWon, bal, createFamily, justBeforeSave, move, newGame, sorted } from './kit.js';
const flip = (f: any, who: string, isOn: boolean, kid = 'kid1') => f.send(who, `PUT /switches/${kid}/games`, { isOn });

it('SWITCHES 1: a kid turning their own games back on', async () => {
  const f = await createFamily();
  assert.equal((await flip(f, 'admin', false)).status, 200);
  for (const who of ['kid1', 'kid2']) {
    const r = await flip(f, who, true);
    assert.deepEqual([r.status, r.code], [403, 'ADMIN_ONLY']);
    assert.equal((await f.send(who, 'GET /switches')).status, 403);
  }
  assert.equal((await flip(f, 'admin', false, 'admin')).status, 400);
  assert.equal((await f.send('kid1', 'GET /switches/me')).features.games, false);
  assert.equal((await f.send('kid2', 'GET /switches/me')).features.games, true);
  assert.equal((await f.send('kid1', 'GET /games')).status, 403);
  assert.equal((await f.send('kid2', 'GET /games')).status, 200);
});

it('SWITCHES 2: a move landing right as games go off', async () => {
  const f = await createFamily();
  await newGame(f, 'g');
  const ran = justBeforeSave(f, async () => assert.equal((await flip(f, 'admin', false)).status, 200));
  assert.equal((await move(f, 'kid1', 'g', 1, { col: 0 })).status, 200);
  ran();
  assert.equal((await move(f, 'kid2', 'g', 2, { col: 1 })).status, 200);
  const r = await move(f, 'kid1', 'g', 3, { col: 0 });
  assert.deepEqual([r.status, r.code], [403, 'FEATURE_OFF']);
  assert.equal((await f.send('kid1', 'GET /games/g')).status, 403);
  assert.equal((await f.send('kid2', 'GET /games/g')).game.moveCount, 2);
});

it("SWITCHES 3: replaying a winning tap after it's off, then on again", async () => {
  const f = await createFamily();
  await almostWon(f, 'g');
  assert.equal((await flip(f, 'admin', false)).status, 200);
  const off = await move(f, 'kid1', 'g', 7, { col: 0 });
  assert.deepEqual([off.status, off.code], [403, 'FEATURE_OFF']);
  assert.equal(await bal(f, 'kid1'), 1000);
  assert.deepEqual(sorted(await Promise.all([1, 2, 3].map(() => flip(f, 'admin', true)))), [200, 200, 200]);
  assert.equal((await move(f, 'kid1', 'g', 7, { col: 0 })).status, 200);
  assert.equal(await bal(f, 'kid1'), 1015);
  assert.equal((await flip(f, 'admin', false)).status, 200);
  assert.equal((await move(f, 'kid1', 'g', 7, { col: 0 })).status, 403);
  assert.equal((await flip(f, 'admin', true)).status, 200);
  assert.equal((await move(f, 'kid1', 'g', 7, { col: 0 })).status, 200);
  assert.equal(await bal(f, 'kid1'), 1015);
});
