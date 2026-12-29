import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFamily } from '../shared/family.js';

const TINY_PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0,
  0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 240, 31, 0, 5, 0,
  1, 255, 137, 153, 61, 29, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

describe('rooms', () => {
  it('refuses items they do not own and keeps the old layout', async () => {
    const { send } = await createFamily();

    const saveOk = await send('kid1', 'PUT /rooms/me', {
      color: 'mint',
      wallpaper: 'wall-sky',
      things: [{ itemId: 'dec-plant', x: 10, y: 20, size: 1, order: 1 }],
    });
    assert.equal(saveOk.status, 200);

    const saveBad = await send('kid1', 'PUT /rooms/me', {
      color: 'gold',
      wallpaper: 'wall-castle', // costs 250, not owned
      things: [],
    });
    assert.equal(saveBad.status, 403);
    assert.equal(saveBad.code, 'NOT_YOUR_ITEM');

    const room = await send('kid1', 'GET /rooms/kid1');
    assert.equal(room.status, 200);
    assert.equal(room.room.color, 'mint');
    assert.equal(room.room.wallpaper, 'wall-sky');
  });

  it('prevents kid1 from changing kid2 room, but allows leaving a note with a notice', async () => {
    const { send } = await createFamily();

    const note = await send('kid1', 'POST /rooms/kid2/notes', {
      id: 'note-1',
      text: 'Cool room!',
    });
    assert.equal(note.status, 201);

    const kid2Notices = await send('kid2', 'GET /notices');
    assert.equal(kid2Notices.status, 200);
    assert.equal(kid2Notices.notices.some((n: { kind: string; key: string }) => n.kind === 'note' && n.key === 'room:kid2'), true);

    // Kid1 cannot take down kid2's layout via PUT /rooms/kid2 (no such route).
    const nope = await send('kid1', 'PUT /rooms/kid2', {
      color: 'red',
      wallpaper: 'wall-sky',
      things: [],
    });
    assert.equal(nope.status, 404);
  });

  it('prevents kid3 from deleting kid1 note in kid2 room', async () => {
    const { send } = await createFamily();

    await send('kid1', 'POST /rooms/kid2/notes', { id: 'n-keep', text: 'Hello!' });
    const denied = await send('kid3', 'DELETE /rooms/kid2/notes/n-keep');
    assert.equal(denied.status, 404);

    // Room owner (kid2) can take it down.
    const allowed = await send('kid2', 'DELETE /rooms/kid2/notes/n-keep');
    assert.equal(allowed.status, 200);
  });

  it('removes a drawing poster when the drawing is deleted and frees space for uploaded posters', async () => {
    const { env, fetchAs, send } = await createFamily();

    // Drawing poster -> shares drawing -> deleting drawing cascades poster.
    const drawRes = await fetchAs(
      'kid1',
      'POST /drawings?id=d-poster&title=Hero',
      TINY_PNG,
      { 'content-type': 'image/png', 'content-length': String(TINY_PNG.byteLength) }
    );
    assert.equal(drawRes.status, 201);

    const hangDraw = await send('kid1', 'POST /rooms/me/posters', {
      id: 'p-draw',
      drawingId: 'd-poster',
      x: 5,
      y: 10,
      size: 1,
    });
    assert.equal(hangDraw.status, 201);

    // Uploaded poster.
    const hangImg = await fetchAs(
      'kid1',
      'POST /rooms/me/posters?id=p-img&x=15&y=20&size=1',
      TINY_PNG,
      { 'content-type': 'image/png', 'content-length': String(TINY_PNG.byteLength) }
    );
    assert.equal(hangImg.status, 201);

    // Deleting the drawing cascades and takes down p-draw.
    assert.equal((await send('kid1', 'DELETE /drawings/d-poster')).status, 200);
    const afterDrawDel = await send('kid1', 'GET /rooms/kid1');
    assert.equal(afterDrawDel.room.posters.some((p: { id: string }) => p.id === 'p-draw'), false);

    // Deleting the uploaded poster frees its file row.
    assert.equal((await send('kid1', 'DELETE /rooms/me/posters/p-img')).status, 200);
    const filesLeft = await env.DB.prepare('SELECT id FROM files').all<{ id: string }>();
    assert.equal(filesLeft.results.length, 0);
  });

  const size = { 'content-length': String(TINY_PNG.byteLength) };
  const upload = (id: string) => ['POST /rooms/me/posters?id=' + id + '&x=1&y=1&size=1', TINY_PNG, size] as const;

  it('two posters at once with room for one: one goes up, and the other drawing stays private', async () => {
    const { env, fetchAs, send } = await createFamily();
    for (let i = 0; i < 11; i++) assert.equal((await fetchAs('kid1', ...upload(`p${i}`))).status, 201);
    await fetchAs('kid1', 'POST /drawings?id=secret&title=Secret', TINY_PNG, size);

    // The twelfth goes up right as the drawing is being hung.
    const batch = env.DB.batch;
    env.DB.batch = async (statements) => {
      env.DB.batch = batch;
      assert.equal((await fetchAs('kid1', ...upload('p11'))).status, 201);
      return env.DB.batch(statements);
    };
    const late = await send('kid1', 'POST /rooms/me/posters', { id: 'late', drawingId: 'secret', x: 1, y: 1, size: 1 });
    assert.deepEqual([late.status, late.code], [409, 'TOO_MANY']);
    assert.equal((await send('kid1', 'GET /drawings')).drawings[0].isShared, false);
    assert.equal((await send('kid2', 'GET /rooms/kid1')).room.posters.length, 12);
  });

  it('a double tap on an uploaded poster hangs one and keeps one file', async () => {
    const { env, fetchAs } = await createFamily();
    const bucket = env.FILES_BUCKET;
    const put = bucket.put;
    bucket.put = async (...args) => {
      bucket.put = put;
      assert.equal((await fetchAs('kid1', ...upload('same'))).status, 201);
      return put.apply(bucket, args);
    };
    assert.equal((await fetchAs('kid1', ...upload('same'))).status, 201);
    const saved = await env.DB.prepare("SELECT id FROM files WHERE status = 'committed'").all();
    assert.equal(saved.results.length, 1);
  });

  it('sticky notes can have emoji and more than one line', async () => {
    const { send } = await createFamily();
    for (const text of ['Hi!\nLove your room', '👨\u200d👩\u200d👧 was here', '😀'.repeat(200)]) {
      const reply = await send('kid1', 'POST /rooms/kid2/notes', { id: `n${text.length}`, text });
      assert.equal(reply.note?.text, text);
    }
    assert.equal((await send('kid1', 'POST /rooms/kid2/notes', { id: 'x', text: 'a'.repeat(201) })).code, 'INVALID_ROOM');
  });

  it("a room can be visited when its owner has Rooms off, and an unshared drawing isn't in it", async () => {
    const { fetchAs, send } = await createFamily();
    await fetchAs('kid1', 'POST /drawings?id=d&title=D', TINY_PNG, size);
    await send('kid1', 'POST /rooms/me/posters', { id: 'p', drawingId: 'd', x: 1, y: 1, size: 1 });
    await send('admin', 'PUT /switches/kid1/rooms', { isOn: false });
    assert.equal((await send('kid2', 'GET /rooms/kid1')).room.posters.length, 1);
    assert.equal((await fetchAs('kid2', 'GET /rooms/kid1/posters/p/picture')).status, 200);
    assert.equal((await send('kid1', 'GET /rooms/kid2')).code, 'FEATURE_OFF');

    await send('kid1', 'PATCH /drawings/d', { isShared: false });
    assert.equal((await send('kid2', 'GET /rooms/kid1')).room.posters.length, 0);
    assert.equal((await fetchAs('kid2', 'GET /rooms/kid1/posters/p/picture')).status, 404);
  });
});
