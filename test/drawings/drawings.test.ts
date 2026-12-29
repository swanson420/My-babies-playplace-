import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SiteEnv } from '../../src/worker.js';
import { createFamily } from '../shared/family.js';

// Minimal valid 1x1 PNG bytes.
const TINY_PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0,
  0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 240, 31, 0, 5, 0,
  1, 255, 137, 153, 61, 29, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

const TINY_PNG_2 = new Uint8Array(TINY_PNG);

describe('drawings and stickers', () => {
  it('hides unshared drawings from everyone including the parent by every address', async () => {
    const { fetchAs, send } = await createFamily();

    const createRes = await fetchAs(
      'kid1',
      'POST /drawings?id=cat-1&title=My%20Cat',
      TINY_PNG,
      { 'content-type': 'image/png', 'content-length': String(TINY_PNG.byteLength) }
    );
    assert.equal(createRes.status, 201);

    // Owner can see it and gets private, no-cache.
    const ownPic = await fetchAs('kid1', 'GET /drawings/cat-1/picture');
    assert.equal(ownPic.status, 200);
    assert.equal(ownPic.headers.get('cache-control'), 'private, no-cache');

    // Another kid AND the parent get NOT_FOUND on every address.
    for (const viewer of ['kid2', 'admin']) {
      assert.equal((await fetchAs(viewer, 'GET /drawings/cat-1/picture')).status, 404);
      assert.deepEqual((await send(viewer, 'GET /drawings')).drawings, []);
      assert.deepEqual((await send(viewer, 'GET /drawings/shared')).drawings, []);
      assert.equal((await send(viewer, 'PATCH /drawings/cat-1', { title: 'Stolen' })).status, 404);
      assert.equal((await send(viewer, 'DELETE /drawings/cat-1')).status, 404);
      const swapped = await fetchAs(viewer, 'PUT /drawings/cat-1/picture', TINY_PNG_2, {
            'content-type': 'image/png',
            'content-length': String(TINY_PNG_2.byteLength),
          });
      assert.equal(swapped.status, 404);
    }

    // Once shared, everyone can see it.
    const shared = await send('kid1', 'PATCH /drawings/cat-1', { isShared: true });
    assert.equal(shared.status, 200);
    assert.equal(shared.drawing.isShared, true);
    assert.equal((await send('kid2', 'GET /drawings/shared')).drawings.length, 1);
    assert.equal((await fetchAs('admin', 'GET /drawings/cat-1/picture')).status, 200);
  });

  it('replaces a drawing picture leaving one file and the right storage total', async () => {
    const { env, fetchAs } = await createFamily();

    const first = await fetchAs(
      'kid1',
      'POST /drawings?id=sun-1&title=Sun',
      TINY_PNG,
      { 'content-type': 'image/png', 'content-length': String(TINY_PNG.byteLength) }
    );
    assert.equal(first.status, 201);

    const replace = await fetchAs(
      'kid1',
      'PUT /drawings/sun-1/picture',
      TINY_PNG_2,
      { 'content-type': 'image/png', 'content-length': String(TINY_PNG_2.byteLength) }
    );
    assert.equal(replace.status, 200);

    const fileRows = await env.DB.prepare('SELECT id, size_bytes FROM files').all<{
      id: string;
      size_bytes: number;
    }>();
    assert.equal(fileRows.results.length, 1);
    assert.equal(fileRows.results[0].size_bytes, TINY_PNG_2.byteLength);
  });

  it('leaves the old picture intact when a replacement upload fails', async () => {
    const { fetchAs } = await createFamily();

    const first = await fetchAs(
      'kid1',
      'POST /drawings?id=tree-1&title=Tree',
      TINY_PNG,
      { 'content-type': 'image/png', 'content-length': String(TINY_PNG.byteLength) }
    );
    assert.equal(first.status, 201);

    // Send invalid non-image bytes so uploadPendingFile rejects it.
    const badBytes = new TextEncoder().encode('not-a-real-image');
    const failed = await fetchAs(
      'kid1',
      'PUT /drawings/tree-1/picture',
      badBytes,
      { 'content-type': 'image/png', 'content-length': String(badBytes.byteLength) }
    );
    assert.ok(failed.status >= 400);

    // Old picture is still intact and readable.
    const stillThere = await fetchAs('kid1', 'GET /drawings/tree-1/picture');
    assert.equal(stillThere.status, 200);
    const bytes = new Uint8Array(await stillThere.arrayBuffer());
    assert.equal(bytes.byteLength, TINY_PNG.byteLength);
  });

  it('rejects reserved drawing IDs and enforces 100-sticker limit on private pages', async () => {
    const { fetchAs, send } = await createFamily();

    const reserved = await fetchAs(
      'kid1',
      'POST /drawings?id=shared&title=Nope',
      TINY_PNG,
      { 'content-type': 'image/png', 'content-length': String(TINY_PNG.byteLength) }
    );
    assert.equal(reserved.status, 400);

    const tooMany = Array.from({ length: 101 }, (_, i) => ({
      sticker: `star-${i}`,
      x: 10,
      y: 20,
      size: 1,
      rotation: 0,
    }));
    const badPage = await send('kid1', 'PUT /drawings/pages/p1', {
      title: 'Too Full',
      stickers: tooMany,
    });
    assert.equal(badPage.status, 400);
    assert.equal(badPage.code, 'INVALID_PAGE');

    const okPage = await send('kid1', 'PUT /drawings/pages/p1', {
      title: 'Just Right',
      stickers: [{ sticker: 'star', x: 10, y: 20, size: 1, rotation: 0 }],
    });
    assert.equal(okPage.status, 200);
    assert.deepEqual((await send('admin', 'GET /drawings/pages')).pages, []);
  });

  const png = (method: string, last = 1) => {
    const bytes = new Uint8Array(TINY_PNG);
    bytes[bytes.length - 1] = last;
    return [method, bytes, { 'content-length': String(bytes.byteLength) }] as const;
  };

  /** Makes something else happen while the next picture is uploading. */
  const duringNextUpload = (env: SiteEnv, act: () => Promise<unknown>) => {
    const bucket = env.FILES_BUCKET;
    const put = bucket.put;
    bucket.put = async (...args) => {
      bucket.put = put;
      await act();
      return put.apply(bucket, args);
    };
  };

  it('saving over a drawing from two phones at once leaves one file', async () => {
    const { env, fetchAs } = await createFamily();
    await fetchAs('kid1', ...png('POST /drawings?id=a&title=A'));
    duringNextUpload(env, () => fetchAs('kid1', ...png('PUT /drawings/a/picture', 2)));
    assert.equal((await fetchAs('kid1', ...png('PUT /drawings/a/picture', 3))).status, 200);

    const files = await env.DB.prepare('SELECT id FROM files').all<{ id: string }>();
    const drawing = await env.DB.prepare('SELECT file_id FROM drawings').first<{ file_id: string }>();
    assert.deepEqual(files.results.map((f) => f.id), [drawing!.file_id]);
    assert.equal((await fetchAs('kid1', 'GET /drawings/a/picture')).status, 200);
  });

  it('deleting a drawing while another phone saves over it leaves nothing behind', async () => {
    const { env, fetchAs, send } = await createFamily();
    await fetchAs('kid1', ...png('POST /drawings?id=a&title=A'));
    duringNextUpload(env, () => send('kid1', 'DELETE /drawings/a'));
    assert.equal((await fetchAs('kid1', ...png('PUT /drawings/a/picture', 2))).status, 404);

    const files = await env.DB.prepare('SELECT id FROM files').all();
    assert.equal(files.results.length, 0);
  });

  it('a double tap on a new sticker page works, and nobody else can take its ID', async () => {
    const { send } = await createFamily();
    const page = { title: 'Mine', stickers: [] };
    const taps = await Promise.all([1, 2, 3].map(() => send('kid1', 'PUT /drawings/pages/p1', page)));
    assert.deepEqual(taps.map((r) => r.status), [200, 200, 200]);
    assert.equal((await send('kid2', 'PUT /drawings/pages/p1', { ...page, title: 'Not yours' })).code, 'NOT_FOUND');
    assert.equal((await send('kid1', 'GET /drawings/pages')).pages[0].title, 'Mine');
  });

  it('titles can have any emoji', async () => {
    const { send } = await createFamily();
    const title = 'Us 👨\u200d👩\u200d👧 ❤️';
    assert.equal((await send('kid1', 'PUT /drawings/pages/p1', { title, stickers: [] })).page?.title, title);
  });
});
