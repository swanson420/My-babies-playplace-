import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFamily } from '../shared/family.js';

const FAKE_MP3 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 1, 2, 3, 4]);

async function addSong(fetchAs: Function, id: string, ownerId = '') {
  const query = `id=${id}&title=${id}&artist=Artist&ownerId=${ownerId}&fileName=${id}.mp3`;
  const res = await fetchAs('admin', `POST /music/songs?${query}`, FAKE_MP3, {
    'content-length': String(FAKE_MP3.byteLength),
  });
  assert.equal(res.status, 201);
}

describe('music', () => {
  it('prevents kid1 from listing, playing, favoriting, or playlisting kid2 song', async () => {
    const { fetchAs, send } = await createFamily();
    await addSong(fetchAs, 's-kid2', 'kid2');

    assert.deepEqual((await send('kid1', 'GET /music/songs')).songs, []);
    assert.equal((await fetchAs('kid1', 'GET /music/songs/s-kid2/audio')).status, 404);
    assert.equal((await send('kid1', 'PUT /music/songs/s-kid2/favorite', { isFavorite: true })).status, 404);
    assert.equal((await send('kid1', 'PUT /music/playlists/p1', { name: 'Mix', songIds: ['s-kid2'] })).status, 404);
  });

  it('returns 206 with just the requested byte range', async () => {
    const { fetchAs } = await createFamily();
    await addSong(fetchAs, 's-range');

    const res = await fetchAs('kid1', 'GET /music/songs/s-range/audio', undefined, {
      range: 'bytes=0-2',
    });
    assert.equal(res.status, 206);
    const bytes = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual(bytes, FAKE_MP3.slice(0, 3));
  });

  it('keeps playlist and remaining song order when a song is deleted', async () => {
    const { fetchAs, send } = await createFamily();
    await addSong(fetchAs, 's1');
    await addSong(fetchAs, 's2');
    await addSong(fetchAs, 's3');

    await send('kid1', 'PUT /music/playlists/p-order', { name: 'Favs', songIds: ['s1', 's2', 's3'] });
    assert.equal((await send('admin', 'DELETE /music/songs/s2')).status, 200);

    const lists = await send('kid1', 'GET /music/playlists');
    assert.equal(lists.playlists.length, 1);
    assert.deepEqual(lists.playlists[0].songIds, ['s1', 's3']);
  });

  it('prevents a kid from adding, renaming, or deleting a song', async () => {
    const { fetchAs, send } = await createFamily();
    await addSong(fetchAs, 's-fam');

    const add = await fetchAs('kid1', 'POST /music/songs?id=nope&title=No&fileName=no.mp3', FAKE_MP3, {
      'content-length': String(FAKE_MP3.byteLength),
    });
    assert.equal(add.status, 403);
    assert.equal((await send('kid1', 'PATCH /music/songs/s-fam', { title: 'Hacked' })).status, 403);
    assert.equal((await send('kid1', 'DELETE /music/songs/s-fam')).status, 403);
  });

  it('saves a full playlist in order, even from a double tap, and refuses 201 songs', async () => {
    const { env, fetchAs, send } = await createFamily();
    await addSong(fetchAs, 'a');
    await addSong(fetchAs, 'b');
    const songIds = Array.from({ length: 200 }, (_, i) => (i % 3 ? 'a' : 'b'));

    let ran = 0;
    const batch = env.DB.batch.bind(env.DB);
    env.DB.batch = ((list: never[]) => ((ran += list.length), batch(list))) as typeof env.DB.batch;
    const saved = await send('kid1', 'PUT /music/playlists/big', { name: 'Road trip', songIds });
    assert.equal(saved.status, 200);
    assert.ok(ran < 10, `${ran} statements`);

    const again = { name: 'Two', songIds: ['b', 'a'] };
    const both = await Promise.all([1, 2].map(() => send('kid1', 'PUT /music/playlists/two', again)));
    assert.deepEqual(both.map((r) => r.status), [200, 200]);

    const { playlists } = await send('kid1', 'GET /music/playlists');
    assert.deepEqual(playlists.map((p: any) => p.songIds), [songIds, ['b', 'a']]);
    assert.equal((await send('kid2', 'PUT /music/playlists/two', again)).status, 404);
    assert.equal((await send('kid2', 'DELETE /music/playlists/two')).status, 404);
    assert.equal(
      (await send('kid1', 'PUT /music/playlists/big', { name: 'x', songIds: [...songIds, 'a'] })).code,
      'INVALID_PLAYLIST'
    );
  });
});
