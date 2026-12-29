import { it } from 'node:test';
import assert from 'node:assert/strict';
import { all, barrier, createFamily, justBeforeSave, PNG, pngHead, sorted } from './kit.js';

it("BOARD 1: deleting somebody's post, posting as them, touching their reaction", async () => {
  const f = await createFamily();
  assert.equal((await f.send('kid1', 'POST /board', { id: 'b1', text: 'mine' })).status, 201);
  assert.equal((await f.send('kid1', 'PUT /board/b1/reaction', { emoji: '🎉' })).status, 200);
  assert.equal((await f.send('kid2', 'DELETE /board/b1')).status, 404);
  assert.equal((await f.send('kid2', 'POST /board', { id: 'b1', text: 'hijack' })).status, 404);
  assert.equal((await f.send('kid2', 'PUT /board/b1/reaction', { emoji: null, accountId: 'kid1' })).status, 200);
  const spoof = await f.send('kid2', 'POST /board', { id: 'b2', text: 'x', accountId: 'kid1' });
  assert.deepEqual([spoof.status, spoof.post.accountId], [201, 'kid2']);
  const b1 = (await f.send('kid1', 'GET /board')).posts.find((p: any) => p.id === 'b1');
  assert.deepEqual([b1.text, b1.accountId, b1.reactions], ['mine', 'kid1', [{ accountId: 'kid1', emoji: '🎉' }]]);
});

it("BOARD 2: reacting as it's deleted, and deleting it twice at once", async () => {
  const f = await createFamily();
  for (const id of ['b1', 'b2']) assert.equal((await f.send('kid1', 'POST /board', { id, text: id })).status, 201);
  assert.equal((await f.send('kid2', 'PUT /board/b1/reaction', { emoji: '👍' })).status, 200);
  const ran = justBeforeSave(f, async () => assert.equal((await f.send('kid1', 'DELETE /board/b1')).status, 200));
  assert.equal((await f.send('kid2', 'PUT /board/b1/reaction', { emoji: '😀' })).status, 404);
  ran();
  const done = barrier(f, 2);
  assert.deepEqual(
    sorted(await Promise.all([f.send('kid1', 'DELETE /board/b2'), f.send('admin', 'DELETE /board/b2')])),
    [200, 404]
  );
  done();
  assert.equal((await all(f, 'SELECT * FROM board_reactions')).length, 0);
  assert.deepEqual((await f.send('kid1', 'GET /board')).posts, []);
});

it('BOARD 3: putting a private drawing on the board, and one photo sent twice', async () => {
  const f = await createFamily();
  assert.equal((await f.fetchAs('kid1', 'POST /drawings?id=d1&title=secret', PNG, pngHead)).status, 201);
  assert.equal((await f.fetchAs('kid1', 'GET /drawings/d1/picture')).status, 200);
  const steal = await f.send('kid2', 'POST /board', { id: 's1', text: 'lol', drawingId: 'd1' });
  assert.deepEqual([steal.status, steal.code], [403, 'NOT_YOUR_DRAWING']);
  assert.equal((await f.fetchAs('kid2', 'GET /drawings/d1/picture')).status, 404);
  assert.deepEqual((await f.send('kid1', 'GET /board')).posts, []);
  const r = await Promise.all([1, 2, 3].map(() => f.fetchAs('kid1', 'POST /board?id=ph&text=hi', PNG, pngHead)));
  assert.deepEqual(sorted(r), [201, 201, 201]);
  assert.equal((await f.send('kid1', 'GET /board')).posts.length, 1);
  assert.equal((await all(f, "SELECT * FROM files WHERE status='committed' AND scope='family'")).length, 1);
});
