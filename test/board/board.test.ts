import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFamily } from '../shared/family.js';

const TINY_PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0,
  0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 240, 31, 0, 5, 0,
  1, 255, 137, 153, 61, 29, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

describe('family board', () => {
  it('refuses posting someone else drawing', async () => {
    const { fetchAs, send } = await createFamily();

    const drawRes = await fetchAs(
      'kid1',
      'POST /drawings?id=d-mine&title=Rocket',
      TINY_PNG,
      { 'content-type': 'image/png', 'content-length': String(TINY_PNG.byteLength) }
    );
    assert.equal(drawRes.status, 201);

    const stolen = await send('kid2', 'POST /board', {
      id: 'post-steal',
      text: 'Look at this',
      drawingId: 'd-mine',
    });
    assert.equal(stolen.status, 403);
    assert.equal(stolen.code, 'NOT_YOUR_DRAWING');
  });

  it('leaves the post and sets pictureGone when its drawing is deleted', async () => {
    const { fetchAs, send } = await createFamily();

    await fetchAs(
      'kid1',
      'POST /drawings?id=d-board&title=Rainbow',
      TINY_PNG,
      { 'content-type': 'image/png', 'content-length': String(TINY_PNG.byteLength) }
    );

    const posted = await send('kid1', 'POST /board', {
      id: 'post-draw',
      text: 'Made a rainbow',
      drawingId: 'd-board',
    });
    assert.equal(posted.status, 201);
    assert.equal(posted.post.hasPicture, true);
    assert.equal(posted.post.pictureGone, false);

    assert.equal((await send('kid1', 'DELETE /drawings/d-board')).status, 200);

    const board = await send('kid2', 'GET /board');
    assert.equal(board.status, 200);
    const found = board.posts.find((p: { id: string }) => p.id === 'post-draw');
    assert.ok(found);
    assert.equal(found.hasPicture, false);
    assert.equal(found.pictureGone, true);
    assert.equal((await fetchAs('kid2', 'GET /board/post-draw/picture')).status, 404);
  });

  it('gives everyone but the writer one dot even after three posts', async () => {
    const { send } = await createFamily();

    for (const id of ['p1', 'p2', 'p3']) {
      const res = await send('kid1', 'POST /board', { id, text: `Update ${id}` });
      assert.equal(res.status, 201);
    }

    const kid1Notices = await send('kid1', 'GET /notices');
    assert.equal(kid1Notices.dots.board, 0);

    for (const viewer of ['admin', 'kid2', 'kid3']) {
      const n = await send(viewer, 'GET /notices');
      assert.equal(n.dots.board, 1);
    }
  });

  it('prevents a kid from deleting another kid post while allowing the parent', async () => {
    const { send } = await createFamily();

    await send('kid1', 'POST /board', { id: 'p-kid1', text: 'My news' });

    const kid2Del = await send('kid2', 'DELETE /board/p-kid1');
    assert.equal(kid2Del.status, 404);

    const adminDel = await send('admin', 'DELETE /board/p-kid1');
    assert.equal(adminDel.status, 200);

    const board = await send('kid1', 'GET /board');
    assert.equal(board.posts.some((p: { id: string }) => p.id === 'p-kid1'), false);
  });

  it('keeps one photo from a double tap, and deletes it with the post', async () => {
    const { env, fetchAs, send } = await createFamily();
    const photo = (id: string) =>
      fetchAs('kid1', `POST /board?id=${id}&text=Two%0Alines`, TINY_PNG, {
        'content-type': 'image/png',
        'content-length': String(TINY_PNG.byteLength),
      });
    const kept = async () =>
      (await env.DB.prepare("SELECT COUNT(*) AS n FROM files WHERE status = 'committed'").first<{ n: number }>())?.n;

    const both = await Promise.all([photo('snap'), photo('snap')]);
    assert.deepEqual(both.map((r) => r.status), [201, 201]);
    assert.equal(await kept(), 1);

    const board = await send('kid2', 'GET /board');
    assert.equal(board.posts.length, 1);
    assert.equal(board.posts[0].text, 'Two\nlines');
    assert.equal(board.posts[0].hasPicture, true);
    assert.equal(board.rev, 1);
    assert.equal((await fetchAs('kid2', 'GET /board/snap/picture')).status, 200);

    assert.equal((await send('kid1', 'DELETE /board/snap')).status, 200);
    assert.equal(await kept(), 0);
    assert.equal((await fetchAs('kid2', 'GET /board/snap/picture')).status, 404);
  });

  it('keeps one reaction per person and only loads posts when something changed', async () => {
    const { send } = await createFamily();
    await send('kid1', 'POST /board', { id: 'p', text: 'We are home \u{1F468}\u200D\u{1F469}\u200D\u{1F467}' });

    assert.equal((await send('kid2', 'PUT /board/p/reaction', { emoji: '\u{1F600}' })).status, 200);
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}';
    const second = await send('kid2', 'PUT /board/p/reaction', { emoji: family });
    assert.deepEqual(second.post.reactions, [{ accountId: 'kid2', emoji: family }]);
    assert.equal((await send('kid2', 'PUT /board/p/reaction', { emoji: 'you stink' })).code, 'INVALID_REACTION');

    const { rev } = await send('kid3', 'GET /board');
    const same = await send('kid3', `GET /board?rev=${rev}`);
    assert.equal(same.changed, false);
    assert.equal(same.posts, undefined);

    const cleared = await send('kid2', 'PUT /board/p/reaction', { emoji: null });
    assert.deepEqual(cleared.post.reactions, []);
    assert.equal((await send('kid3', `GET /board?rev=${rev}`)).changed, true);
  });

  it('refuses an empty post, a taken id, and a kid with the board off', async () => {
    const { send } = await createFamily();
    assert.equal((await send('kid1', 'POST /board', { id: 'e', text: '  ' })).code, 'INVALID_POST');
    assert.equal((await send('kid1', 'POST /board', { id: 'mine', text: 'hi' })).status, 201);
    assert.equal((await send('kid2', 'POST /board', { id: 'mine', text: 'hi' })).status, 404);
    assert.equal((await send('admin', 'PUT /switches/kid3/board', { isOn: false })).status, 200);
    assert.equal((await send('kid3', 'GET /board')).code, 'FEATURE_OFF');
  });
});
