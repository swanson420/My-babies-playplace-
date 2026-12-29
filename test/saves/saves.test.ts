import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFamily } from '../shared/family.js';

const FAKE_ROM = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
const SAVE_A = new Uint8Array([10, 20, 30, 40]);
const SAVE_B = new Uint8Array([50, 60, 70, 80]);

async function addGame(fetchAs: Function, id = 'g1') {
  const res = await fetchAs(
    'admin',
    `POST /arcade/games?id=${id}&title=Quest&console=snes&fileName=${id}.sfc`,
    FAKE_ROM,
    { 'content-length': String(FAKE_ROM.byteLength) }
  );
  assert.equal(res.status, 201);
}

describe('arcade saves', () => {
  it('saves and loads exact bytes and hides saves from others including parent', async () => {
    const { fetchAs, send } = await createFamily();
    await addGame(fetchAs, 'g1');

    const saveRes = await fetchAs(
      'kid1',
      'POST /saves/g1/battery?id=s1&basedOn=0&core=snes9x-1.62',
      SAVE_A,
      { 'content-length': String(SAVE_A.byteLength) }
    );
    assert.equal(saveRes.status, 201);

    const loaded = await fetchAs('kid1', 'GET /saves/g1/s1/file');
    assert.equal(loaded.status, 200);
    assert.equal(loaded.headers.get('cache-control'), 'private, no-cache');
    assert.deepEqual(new Uint8Array(await loaded.arrayBuffer()), SAVE_A);

    assert.equal((await fetchAs('kid2', 'GET /saves/g1/s1/file')).status, 404);
    assert.equal((await fetchAs('admin', 'GET /saves/g1/s1/file')).status, 404);
    assert.deepEqual((await send('admin', 'GET /saves/g1')).saves, []);
  });

  it('handles two phones saving from the same basedOn with SAVE_CONFLICT', async () => {
    const { fetchAs } = await createFamily();
    await addGame(fetchAs, 'g2');

    const [a, b] = await Promise.all([
      fetchAs('kid1', 'POST /saves/g2/slot1?id=sa&basedOn=0&core=snes9x-1.62', SAVE_A, {
        'content-length': String(SAVE_A.byteLength),
      }),
      fetchAs('kid1', 'POST /saves/g2/slot1?id=sb&basedOn=0&core=snes9x-1.62', SAVE_B, {
        'content-length': String(SAVE_B.byteLength),
      }),
    ]);

    const statuses = [a.status, b.status].sort((x, y) => x - y);
    assert.deepEqual(statuses, [201, 409]);
    const conflict = a.status === 409 ? await a.json() : await b.json();
    assert.equal((conflict as { code: string; newest: unknown }).code, 'SAVE_CONFLICT');
    assert.ok((conflict as { newest: unknown }).newest);
  });

  it('keeps the last 5 battery saves after 7 saves', async () => {
    const { env, fetchAs, send } = await createFamily();
    await addGame(fetchAs, 'g3');

    for (let i = 1; i <= 7; i++) {
      const res = await fetchAs(
        'kid1',
        `POST /saves/g3/battery?id=b${i}&basedOn=${i - 1}&core=snes9x-1.62`,
        SAVE_A,
        { 'content-length': String(SAVE_A.byteLength) }
      );
      assert.equal(res.status, 201);
    }

    const list = await send('kid1', 'GET /saves/g3');
    assert.equal(list.saves.length, 5);
    const saveFiles = await env.DB.prepare("SELECT id FROM files WHERE kind = 'save'").all<{ id: string }>();
    assert.equal(saveFiles.results.length, 5);
  });

  it('allows saving right after Arcade is turned off while blocking loading', async () => {
    const { fetchAs, send } = await createFamily();
    await addGame(fetchAs, 'g4');

    await send('admin', 'PUT /switches/kid1/arcade', { isOn: false });

    const save = await fetchAs(
      'kid1',
      'POST /saves/g4/auto?id=a1&basedOn=0&core=snes9x-1.62',
      SAVE_A,
      { 'content-length': String(SAVE_A.byteLength) }
    );
    assert.equal(save.status, 201);

    const load = await fetchAs('kid1', 'GET /saves/g4/a1/file');
    assert.equal(load.status, 403);
  });

  it('blocks deleting a game with saves and restores saves when unhidden', async () => {
    const { fetchAs, send } = await createFamily();
    await addGame(fetchAs, 'g5');

    await fetchAs('kid1', 'POST /saves/g5/battery?id=s5&basedOn=0&core=snes9x-1.62', SAVE_A, {
      'content-length': String(SAVE_A.byteLength),
    });

    const del = await send('admin', 'DELETE /arcade/games/g5');
    assert.equal(del.status, 409);
    assert.equal(del.code, 'GAME_HAS_SAVES');

    await send('admin', 'PATCH /arcade/games/g5', { isHidden: true });
    assert.equal((await fetchAs('kid1', 'GET /saves/g5/s5/file')).status, 404);

    await send('admin', 'PATCH /arcade/games/g5', { isHidden: false });
    assert.equal((await fetchAs('kid1', 'GET /saves/g5/s5/file')).status, 200);
  });

  it('a slow upload never wipes out newer saves that finished first', async () => {
    const { env, fetchAs, send } = await createFamily();
    await addGame(fetchAs, 'g6');
    const save = (id: string, basedOn: number, bytes: typeof SAVE_A) =>
      fetchAs('kid1', `POST /saves/g6/slot1?id=${id}&basedOn=${basedOn}&core=snes9x-1.62`, bytes, {
        'content-length': String(bytes.byteLength),
      });

    const put = env.FILES_BUCKET.put.bind(env.FILES_BUCKET);
    env.FILES_BUCKET.put = async (...args) => {
      env.FILES_BUCKET.put = put;
      assert.equal((await save('fast1', 0, SAVE_B)).status, 201);
      assert.equal((await save('fast2', 1, SAVE_B)).status, 201);
      return put(...args);
    };
    const slow = await save('slow', 0, SAVE_A);
    assert.equal(slow.status, 409);
    assert.equal(((await slow.json()) as any).newest.id, 'fast2');

    assert.deepEqual((await send('kid1', 'GET /saves/g6')).saves.map((x: any) => x.id), ['fast2']);
    const left = await env.DB.prepare("SELECT id FROM files WHERE kind = 'save'").all();
    assert.equal(left.results.length, 1);

    // The kid picks theirs, and sending it twice is still one save.
    assert.equal((await save('slow', 2, SAVE_A)).status, 201);
    assert.equal((await save('slow', 2, SAVE_A)).status, 200);
    assert.equal((await send('kid1', 'GET /saves/g6')).saves[0].number, 3);
  });
});
