import { it } from 'node:test';
import assert from 'node:assert/strict';
import { barrier, createFamily, move, newGame, sorted } from './kit.js';
const keys = async (f: any, who: string) => (await f.send(who, 'GET /notices')).notices.map((n: any) => n.key);

it("NOTICES 1: seeing or clearing somebody else's dot", async () => {
  const f = await createFamily();
  await newGame(f, 'g');
  assert.equal((await move(f, 'kid1', 'g', 1, { col: 0 })).status, 200);
  assert.deepEqual(await keys(f, 'kid2'), ['game:g']);
  for (const who of ['kid1', 'kid3', 'admin']) {
    assert.deepEqual(await keys(f, who), []);
    assert.equal((await f.send(who, 'POST /notices/read', { key: 'game:g', accountId: 'kid2' })).status, 200);
    assert.equal((await f.send(who, 'POST /notices/read', { feature: 'games' })).status, 200);
  }
  assert.deepEqual(await keys(f, 'kid2'), ['game:g']);
  assert.equal((await f.send('kid2', 'POST /notices/read', { key: 'game:g' })).status, 200);
  assert.deepEqual(await keys(f, 'kid2'), []);
});

it('NOTICES 2: making, changing or deleting one by hand', async () => {
  const f = await createFamily();
  assert.equal((await f.send('kid1', 'POST /rooms/kid2/notes', { id: 'n', text: 'hi' })).status, 201);
  const before = (await f.send('kid2', 'GET /notices')).notices;
  assert.equal(before[0].key, 'room:kid2');
  for (const who of ['kid1', 'kid3', 'admin'])
    for (const route of [
      'POST /notices',
      'PUT /notices/room:kid2',
      'PATCH /notices/room:kid2',
      'DELETE /notices/room:kid2',
      'DELETE /notices',
    ])
      assert.equal(
        (await f.send(who, route, { to: ['kid2'], key: 'fake', kind: 'chat' })).status,
        404,
        `${who} ${route}`
      );
  assert.deepEqual((await f.send('kid2', 'GET /notices')).notices, before);
});

it("NOTICES 3: clearing twice at once doesn't break the next dot", async () => {
  const f = await createFamily();
  const note = (id: string) => f.send('kid1', 'POST /rooms/kid2/notes', { id, text: 'hi' });
  assert.equal((await note('a')).status, 201);
  assert.equal((await f.send('kid2', 'GET /notices')).dots.rooms, 1);
  const done = barrier(f, 2);
  assert.deepEqual(
    sorted(await Promise.all([1, 2].map(() => f.send('kid2', 'POST /notices/read', { key: 'room:kid2' })))),
    [200, 200]
  );
  done();
  assert.equal((await f.send('kid2', 'GET /notices')).dots.rooms, 0);
  assert.equal((await note('b')).status, 201);
  assert.equal((await f.send('kid2', 'GET /notices')).dots.rooms, 1);
});
