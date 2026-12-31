import { it } from 'node:test';
import assert from 'node:assert/strict';
import { all, almostWon, bal, barrier, createFamily, justBeforeSave, move, newGame, sorted } from './kit.js';
const fleet = (n: number) =>
  ['carrier', 'battleship', 'cruiser', 'submarine', 'destroyer'].map((id, i) => ({
    id,
    x: 0,
    y: i + n,
    dir: 'across',
  }));

it("GAMES 1: moving on somebody else's turn", async () => {
  const f = await createFamily();
  const g = await newGame(f, 'turns');
  assert.deepEqual([g.turn, g.moveCount], [0, 0]);
  const early = await move(f, 'kid2', g.id, 1, { col: 3 });
  assert.deepEqual([early.status, early.code], [409, 'NOT_YOUR_TURN']);
  for (const who of ['kid3', 'admin']) {
    assert.equal((await move(f, who, g.id, 1, { col: 3 })).status, 404);
    assert.equal((await f.send(who, `POST /games/${g.id}/end`)).status, 404);
  }
  assert.equal((await move(f, 'kid1', g.id, 1, { col: 3 })).status, 200);
  const twice = await move(f, 'kid1', g.id, 2, { col: 3 });
  assert.deepEqual([twice.status, twice.code], [409, 'NOT_YOUR_TURN']);
  const now = (await f.send('kid2', `GET /games/${g.id}`)).game;
  assert.deepEqual([now.turn, now.moveCount, now.status], [1, 1, 'playing']);
  assert.equal((await all(f, 'SELECT * FROM game_moves WHERE game_id=?', g.id)).length, 1);
});

it('GAMES 2: seeing hidden ships and hands', async () => {
  const f = await createFamily();
  const seen: string[] = [];
  for (const [id, kid2Fleet] of [
    ['shipsA', 0],
    ['shipsB', 5],
  ] as const) {
    const g = await newGame(f, id, 'battleship');
    assert.equal((await move(f, 'kid1', g.id, 1, { place: fleet(0) })).status, 200);
    assert.equal((await move(f, 'kid2', g.id, 2, { place: fleet(kid2Fleet) })).status, 200);
    assert.ok(JSON.stringify((await f.send('kid2', `GET /games/${g.id}`)).game.view).includes('carrier'));
    const get = await f.send('kid1', `GET /games/${g.id}`);
    assert.equal(get.status, 200);
    const list = await f.send('kid1', 'GET /games');
    seen.push(JSON.stringify([get.game, list.games.find((x: any) => x.id === id)]).replaceAll(id, 'X'));
    assert.equal((await f.send('kid3', `GET /games/${g.id}`)).status, 404);
    assert.equal((await f.send('admin', `GET /games/${g.id}`)).status, 404);
  }
  assert.equal(seen[0], seen[1], 'kid1 can tell where kid2 put the ships');
  const g = await newGame(f, 'cards', 'color_cards');
  const hand = (await f.send('kid2', `GET /games/${g.id}`)).game.view.hand;
  assert.equal(hand.length, 7);
  const kid1 = JSON.stringify([g, await f.send('kid1', `GET /games/${g.id}`), await f.send('kid1', 'GET /games')]);
  for (const c of hand) assert.ok(!kid1.includes(`"${c.id}"`), `kid1 saw ${c.id}`);
});

it('GAMES 3: cashing in a finished game twice, or winning one that just got ended', async () => {
  const f = await createFamily();
  await almostWon(f, 'pay');
  await almostWon(f, 'late');
  const done = barrier(f, 5);
  const r = await Promise.all([1, 2, 3, 4, 5].map(() => move(f, 'kid1', 'pay', 7, { col: 0 })));
  done();
  assert.deepEqual(sorted(r), [200, 200, 200, 200, 200]);
  assert.equal((await f.send('kid2', 'POST /games/pay/end')).status, 409);
  assert.deepEqual([await bal(f, 'kid1'), await bal(f, 'kid2')], [1015, 1010]);
  assert.equal((await all(f, "SELECT * FROM coin_ledger WHERE source='game:pay'")).length, 2);
  const ran = justBeforeSave(f, async () => assert.equal((await f.send('kid2', 'POST /games/late/end')).status, 200));
  const w = await move(f, 'kid1', 'late', 7, { col: 0 });
  ran();
  assert.deepEqual([w.status, w.code], [409, 'GAME_OVER']);
  assert.equal((await f.send('kid1', 'GET /games/late')).game.status, 'ended');
  assert.deepEqual([await bal(f, 'kid1'), await bal(f, 'kid2')], [1015, 1010]);
});
