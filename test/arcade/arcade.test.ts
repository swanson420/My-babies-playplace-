import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFamily } from '../shared/family.js';

const FAKE_ROM = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
const TINY_PNG = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0,
  0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 240, 31, 0, 5, 0,
  1, 255, 137, 153, 61, 29, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

describe('arcade library', () => {
  it('hides a game from kid1 across list, file, cover, and favorite while kid2 keeps it', async () => {
    const { fetchAs, send } = await createFamily();

    const add = await fetchAs(
      'admin',
      'POST /arcade/games?id=g1&title=Test%20Quest&console=snes&fileName=quest.sfc',
      FAKE_ROM,
      { 'content-length': String(FAKE_ROM.byteLength) }
    );
    assert.equal(add.status, 201);

    const cover = await fetchAs('admin', 'PUT /arcade/games/g1/cover', TINY_PNG, {
      'content-type': 'image/png',
      'content-length': String(TINY_PNG.byteLength),
    });
    assert.equal(cover.status, 200);

    const hide = await send('admin', 'PATCH /arcade/games/g1', { hiddenFrom: ['kid1'] });
    assert.equal(hide.status, 200);

    assert.deepEqual((await send('kid1', 'GET /arcade/games')).games, []);
    assert.equal((await fetchAs('kid1', 'GET /arcade/games/g1/file')).status, 404);
    assert.equal((await fetchAs('kid1', 'GET /arcade/games/g1/cover')).status, 404);
    assert.equal((await send('kid1', 'PUT /arcade/games/g1/favorite', { isFavorite: true })).status, 404);

    assert.equal((await send('kid2', 'GET /arcade/games')).games.length, 1);
    assert.equal((await fetchAs('kid2', 'GET /arcade/games/g1/file')).status, 200);
    assert.equal((await fetchAs('kid2', 'GET /arcade/games/g1/cover')).status, 200);
    assert.equal((await send('kid2', 'PUT /arcade/games/g1/favorite', { isFavorite: true })).status, 200);
  });

  it('removes game file and cover from storage total when deleted', async () => {
    const { env, fetchAs, send } = await createFamily();

    await fetchAs(
      'admin',
      'POST /arcade/games?id=g-del&title=Delete%20Me&console=gba&fileName=demo.gba',
      FAKE_ROM,
      { 'content-length': String(FAKE_ROM.byteLength) }
    );
    await fetchAs('admin', 'PUT /arcade/games/g-del/cover', TINY_PNG, {
      'content-type': 'image/png',
      'content-length': String(TINY_PNG.byteLength),
    });

    const del = await send('admin', 'DELETE /arcade/games/g-del');
    assert.equal(del.status, 200);

    const filesLeft = await env.DB.prepare('SELECT id FROM files').all<{ id: string }>();
    assert.equal(filesLeft.results.length, 0);
  });

  it('refuses a .gba file sent as SNES', async () => {
    const { fetchAs } = await createFamily();

    const bad = await fetchAs(
      'admin',
      'POST /arcade/games?id=g-bad&title=Mismatch&console=snes&fileName=wrong.gba',
      FAKE_ROM,
      { 'content-length': String(FAKE_ROM.byteLength) }
    );
    assert.equal(bad.status, 400);
    const body = (await bad.json()) as { code: string };
    assert.equal(body.code, 'INVALID_GAME');
  });

  it('blocks downloading game file when Arcade feature is off', async () => {
    const { fetchAs, send } = await createFamily();

    await fetchAs(
      'admin',
      'POST /arcade/games?id=g-off&title=Locked&console=snes&fileName=locked.smc',
      FAKE_ROM,
      { 'content-length': String(FAKE_ROM.byteLength) }
    );
    await send('admin', 'PUT /switches/kid1/arcade', { isOn: false });

    const blocked = await fetchAs('kid1', 'GET /arcade/games/g-off/file');
    assert.equal(blocked.status, 403);
    const body = (await blocked.json()) as { code: string };
    assert.equal(body.code, 'FEATURE_OFF');
  });

  it('keeps one cover when two go up at once, and none when the game goes', async () => {
    const { env, fetchAs, send } = await createFamily();
    const cover = () =>
      fetchAs('admin', 'PUT /arcade/games/g/cover', TINY_PNG, { 'content-length': String(TINY_PNG.byteLength) });
    const kept = async () => (await env.DB.prepare('SELECT id FROM files').all()).results.length;
    await fetchAs('admin', 'POST /arcade/games?id=g&title=Game&console=gba&fileName=g.gba', FAKE_ROM, {
      'content-length': String(FAKE_ROM.byteLength),
    });

    assert.deepEqual((await Promise.all([cover(), cover()])).map((r) => r.status), [200, 200]);
    assert.equal(await kept(), 2);
    assert.equal((await cover()).status, 200);
    assert.equal(await kept(), 2);

    const [late, gone] = await Promise.all([cover(), send('admin', 'DELETE /arcade/games/g')]);
    assert.equal(gone.status, 200);
    assert.ok([200, 404].includes(late.status));
    assert.equal(await kept(), 0);
  });

  it('refuses to delete a game with saves, and keeps its files', async () => {
    const { env, fetchAs, send } = await createFamily();
    await fetchAs('admin', 'POST /arcade/games?id=g&title=Game&console=gba&fileName=g.gba', FAKE_ROM, {
      'content-length': String(FAKE_ROM.byteLength),
    });
    // Stands in for the saves module, which comes next.
    await env.DB.prepare('CREATE TABLE test_saves (game_id TEXT NOT NULL REFERENCES arcade_games(id))').run();
    await env.DB.prepare("INSERT INTO test_saves VALUES ('g')").run();

    assert.equal((await send('admin', 'DELETE /arcade/games/g')).code, 'GAME_HAS_SAVES');
    assert.equal((await send('kid1', 'POST /arcade/games/g/played')).status, 200);
    assert.equal((await fetchAs('kid1', 'GET /arcade/games/g/file')).status, 200);

    const hide = await send('admin', 'PATCH /arcade/games/g', { isHidden: true });
    assert.equal(hide.game.title, 'Game');
    assert.equal(hide.game.sizeBytes, FAKE_ROM.byteLength);
    assert.equal((await fetchAs('kid1', 'GET /arcade/games/g/file')).status, 404);
    assert.equal((await fetchAs('admin', 'GET /arcade/games/g/file')).status, 200);
    assert.equal((await send('kid1', 'PATCH /arcade/games/g', { isHidden: false })).code, 'ADMIN_ONLY');
  });
});
