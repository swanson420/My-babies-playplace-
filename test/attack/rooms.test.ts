import { it } from 'node:test';
import assert from 'node:assert/strict';
import { all, createFamily, justBeforeSave, PNG, pngHead, sorted } from './kit.js';
const room = (color: string, x: number) => ({
  color,
  wallpaper: 'wall-sky',
  things: [{ itemId: 'dec-plant', x, y: x, size: 1, order: 1 }],
});
const hang = (f: any, who: string, id: string) =>
  f.fetchAs(who, `POST /rooms/me/posters?id=${id}&x=1&y=1&size=1`, PNG, pngHead);

it("ROOMS 1: messing with somebody else's room", async () => {
  const f = await createFamily();
  assert.equal((await f.send('kid1', 'PUT /rooms/me', room('mint', 1))).status, 200);
  assert.equal((await hang(f, 'kid1', 'p1')).status, 201);
  assert.equal(
    (await f.send('kid2', 'POST /rooms/kid1/notes', { id: 'n1', text: 'hi', authorId: 'kid3' })).status,
    201
  );
  assert.equal((await f.send('kid1', 'PATCH /rooms/me/posters/p1', { x: 5 })).status, 200);
  assert.equal((await f.send('kid2', 'PATCH /rooms/me/posters/p1', { x: 9 })).status, 404);
  assert.equal((await f.send('kid2', 'DELETE /rooms/me/posters/p1')).status, 404);
  assert.equal((await f.send('kid2', 'PUT /rooms/kid1', room('red', 2))).status, 404);
  assert.equal((await f.send('kid3', 'DELETE /rooms/kid1/notes/n1')).status, 404);
  const r = (await f.send('kid1', 'GET /rooms/kid1')).room;
  assert.deepEqual([r.color, r.posters.length, r.posters[0].x, r.notes[0].authorId], ['mint', 1, 5, 'kid2']);
});

it('ROOMS 2: two layouts at once, and 15 posters at once in a room that holds 12', async () => {
  const f = await createFamily();
  assert.deepEqual(
    sorted(
      await Promise.all([
        f.send('kid1', 'PUT /rooms/me', room('mint', 1)),
        f.send('kid1', 'PUT /rooms/me', room('gold', 2)),
      ])
    ),
    [200, 200]
  );
  const r = (await f.send('kid1', 'GET /rooms/kid1')).room;
  assert.equal(
    `${r.color}${r.things[0].x}` === 'mint1' || `${r.color}${r.things[0].x}` === 'gold2',
    true,
    'mixed up two layouts'
  );
  const p = await Promise.all(Array.from({ length: 15 }, (_, i) => hang(f, 'kid1', `p${i}`)));
  assert.deepEqual(sorted(p), [...Array(12).fill(201), 409, 409, 409]);
  assert.equal((await f.send('kid1', 'GET /rooms/kid1')).room.posters.length, 12);
  assert.equal((await all(f, "SELECT * FROM files WHERE status='committed'")).length, 12);
});

it('ROOMS 3: leaving a note right as Rooms gets switched off', async () => {
  const f = await createFamily();
  assert.equal((await f.send('kid1', 'POST /rooms/kid2/notes', { id: 'ok', text: 'one' })).status, 201);
  const ran = justBeforeSave(f, async () =>
    assert.equal((await f.send('admin', 'PUT /switches/kid1/rooms', { isOn: false })).status, 200)
  );
  assert.equal((await f.send('kid1', 'POST /rooms/kid2/notes', { id: 'mid', text: 'two' })).status, 201);
  ran();
  for (const [route, body] of [
    ['POST /rooms/kid2/notes', { id: 'after', text: 'three' }],
    ['GET /rooms/kid2'],
    ['PUT /rooms/me', room('red', 1)],
    ['POST /coins/items/dec-lamp/buy'],
  ] as Array<[string, unknown?]>) {
    const x = await f.send('kid1', route, body);
    assert.deepEqual([x.status, x.code], [403, 'FEATURE_OFF'], route);
  }
  assert.deepEqual((await f.send('kid2', 'GET /rooms/kid2')).room.notes.map((n: any) => n.id).sort(), ['mid', 'ok']);
});
