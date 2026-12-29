import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import worker from '../../src/worker.js';
import type { SiteEnv } from '../../src/worker.js';
import { createFamily } from '../shared/family.js';
import { createTestEnv } from '../shared/site.js';

// Minimal valid 1x1 PNG bytes for image uploads.
const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

// Minimal MP3 header bytes (ID3v2) + padding.
const TINY_MP3 = new Uint8Array([
  0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
]);

const TINY_ROM = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07]);
const TINY_SAVE = new Uint8Array([0x53, 0x41, 0x56, 0x45, 0x31, 0x32, 0x33, 0x34]);

function makeClient(env: SiteEnv) {
  let token: string | null = null;
  const fetchAs = (method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}) => {
    const auth: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    return worker.fetch(new Request(`https://x${path}`, { method, body, headers: { ...auth, ...headers } }), env);
  };
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await fetchAs(method, path, body === undefined ? undefined : JSON.stringify(body));
    return { ...((await res.json()) as object), status: res.status } as Record<string, any>;
  };
  const setToken = (t: string | null) => {
    token = t;
  };
  return { fetchAs, send, setToken };
}

type Family = Awaited<ReturnType<typeof createFamily>>;
type Row = Record<string, any>;

/** Saves everything the way the parent's computer will: the parts, the files, then the people. */
async function saveAll({ send, fetchAs }: Pick<Family, 'send' | 'fetchAs'>) {
  const list = await send('admin', 'GET /backup/parts');
  assert.equal(list.version, 1);
  const pages: Array<{ name: string; body: Row }> = [];
  const files: Array<{ record: Row; bytes: Uint8Array<ArrayBuffer> }> = [];
  for (const part of list.parts) {
    if (part.name === 'accounts') {
      let cursor = '';
      do {
        const page = await send('admin', `GET /backup/files?cursor=${cursor}`);
        for (const record of page.files) {
          const res = await fetchAs('admin', `GET /backup/files/${record.id}`);
          assert.equal(res.status, 200);
          files.push({ record, bytes: new Uint8Array(await res.arrayBuffer()) });
        }
        cursor = page.nextCursor;
      } while (cursor);
    }
    let after: number | null = 0;
    while (after !== null) {
      const { status, ok, next, ...body }: Row = await send('admin', `GET /backup/parts/${part.name}?after=${after}`);
      assert.equal(status, 200);
      assert.deepEqual(Object.keys(body), [part.isPrivate ? 'sealed' : 'rows']);
      pages.push({ name: part.name, body });
      after = next;
    }
  }
  return { pages, files };
}
type Backup = Awaited<ReturnType<typeof saveAll>>;

const sendFile = (site: ReturnType<typeof makeClient>, file: Backup['files'][number]) =>
  site.fetchAs('POST', `/backup/files?record=${encodeURIComponent(JSON.stringify(file.record))}`, file.bytes);

/** Puts it all back. `stopAfter` gives up after that many files and pages, like a closed laptop. */
async function putBack(site: ReturnType<typeof makeClient>, backup: Backup, stopAfter = Infinity) {
  const people = backup.pages.find((p) => p.name === 'accounts')!;
  const first = await site.send('POST', '/backup/people', { setupCode: 'one', ...people.body });
  assert.ok(first.status === 200 || first.code === 'SETUP_DONE');
  await login(site, 'admin', '1234');
  let sent = 0;
  for (const file of backup.files) {
    if (sent++ >= stopAfter) return;
    assert.equal((await sendFile(site, file)).status, 200);
  }
  // The parts go back in the opposite order, but each part's own pages stay in order.
  const names = [...new Set(backup.pages.map((p) => p.name))].reverse().slice(1);
  for (const page of names.flatMap((name) => backup.pages.filter((p) => p.name === name))) {
    if (sent++ >= stopAfter) return;
    const res = await site.send('POST', `/backup/parts/${page.name}`, page.body);
    assert.equal(res.status, 200);
    assert.deepEqual(res.skipped, [], page.name);
  }
}

async function login(site: ReturnType<typeof makeClient>, accountId: string, pin: string) {
  const res = await site.send('POST', '/accounts/login', { accountId, pin, deviceId: `new-${accountId}` });
  assert.equal(res.status, 200);
  site.setToken(res.token);
}

/** Something in every table. */
async function fillSite({ send, fetchAs }: Family) {
  const ok = async (who: string, route: string, body?: unknown) => {
    const res = await send(who, route, body);
    assert.ok(res.status === 200 || res.status === 201, `${route}: ${JSON.stringify(res)}`);
    return res;
  };
  const upload = async (who: string, route: string, bytes: Uint8Array<ArrayBuffer>) => {
    const res = await fetchAs(who, route, bytes, { 'content-length': String(bytes.byteLength) });
    assert.ok(res.status === 200 || res.status === 201, `${route}: ${res.status}`);
  };

  await ok('admin', 'PUT /switches/kid3/rooms', { isOn: false });
  await ok('kid1', 'POST /broken', { id: 'brk1', text: 'Button broke', screen: '/home' });

  const { chat } = await ok('kid1', 'POST /chat/with/kid2');
  for (let i = 0; i < 45; i++) await ok('kid1', `POST /chat/${chat.id}/messages`, { id: `m${i}`, text: `${SECRET} 👨‍👩‍👧 ${i}` });
  await ok('kid2', `PUT /chat/${chat.id}/messages/m1/reaction`, { emoji: '❤️' });
  await ok('kid2', `DELETE /chat/${chat.id}/messages/m2`);

  await upload('admin', 'POST /coins/items?id=lamp&name=Lamp&kind=decoration&price=20', TINY_PNG);
  await ok('kid1', 'POST /coins/items/lamp/buy');

  await ok('kid1', 'POST /games', { id: 'gm1', kind: 'connect4', mode: 'online', opponents: ['kid2'] });
  await ok('kid1', 'POST /games/gm1/moves', { number: 1, move: { col: 0 } });

  await upload('kid1', 'POST /drawings?id=dr1&title=Sun', TINY_PNG);
  await ok('kid1', 'PUT /drawings/pages/pg1', { title: 'Page', stickers: [] });
  await ok('kid1', 'PUT /rooms/me', { color: 'mint', wallpaper: 'wall-sky', things: [] });
  await upload('kid1', 'POST /rooms/me/posters?id=ps1&x=0.5&y=0.5&size=0.2', TINY_PNG);
  await ok('kid1', 'POST /rooms/kid2/notes', { id: 'rn1', text: 'Hi!' });
  await ok('kid1', 'POST /board', { id: 'bp1', text: 'Family board post' });
  await ok('kid2', 'PUT /board/bp1/reaction', { emoji: '❤️' });

  await upload('admin', 'POST /arcade/games?id=arc1&title=Demo&console=gba&fileName=demo.gba', TINY_ROM);
  await ok('admin', 'PATCH /arcade/games/arc1', { hiddenFrom: ['kid3'] });
  await ok('kid1', 'PUT /arcade/games/arc1/favorite', { isFavorite: true });
  await ok('kid1', 'POST /arcade/games/arc1/played');
  await upload('kid1', 'POST /saves/arc1/battery?id=sv1&basedOn=0&core=mgba', TINY_SAVE);

  await upload('admin', 'POST /music/songs?id=sg1&title=Tune&artist=Fam&fileName=tune.mp3', TINY_MP3);
  await ok('kid1', 'PUT /music/songs/sg1/favorite', { isFavorite: true });
  await ok('kid1', 'PUT /music/playlists/pl1', { name: 'Mix', songIds: ['sg1'] });
  await ok('kid1', 'PUT /journals/j1', { text: SECRET, mood: '😀', basedOn: null });
}

/** Every row of every saved table, and the files. Logging in changes the last-seen times, and files get a new place. */
async function everything(env: SiteEnv, backup: Backup) {
  const all: Record<string, Row[]> = {};
  for (const name of [...new Set(backup.pages.map((p) => p.name)), 'files']) {
    const { results } = await env.DB.prepare(`SELECT * FROM ${name}`).all<Row>();
    all[name] = results
      .map(({ last_seen_at, previous_seen_at, r2_key, ...row }) => row)
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  }
  return all;
}

const SECRET = 'SUPER-SECRET-999';

describe('backup module', () => {
  it('saves everything, puts it all into an empty site, and it all still works', async () => {
    const family = await createFamily();
    await fillSite(family);
    const backup = await saveAll(family);
    const before = await everything(family.env, backup);
    for (const [name, rows] of Object.entries(before)) assert.ok(rows.length > 0, `nothing in ${name} to test with`);
    assert.ok(!JSON.stringify(backup.pages).includes(SECRET));
    assert.equal(backup.pages.at(-1)!.name, 'accounts');

    const env = await createTestEnv();
    const site = makeClient(env);
    await putBack(site, backup);
    assert.deepEqual(await everything(env, backup), before);

    await login(site, 'kid1', '1111');
    assert.equal((await site.send('GET', '/journals')).entries[0].text, SECRET);
    const song = await site.fetchAs('GET', '/music/songs/sg1/audio', undefined, { range: 'bytes=5-14' });
    assert.equal(song.status, 206);
    assert.deepEqual(new Uint8Array(await song.arrayBuffer()), TINY_MP3.slice(5, 15));
    const save = await site.fetchAs('GET', '/saves/arc1/sv1/file');
    assert.deepEqual(new Uint8Array(await save.arrayBuffer()), TINY_SAVE);
  });

  it('gives the same result after stopping halfway and starting over', async () => {
    const family = await createFamily();
    await fillSite(family);
    const backup = await saveAll(family);
    const env = await createTestEnv();
    const site = makeClient(env);
    for (const stopAfter of [2, backup.files.length + 9, Infinity, Infinity]) await putBack(site, backup, stopAfter);
    assert.deepEqual(await everything(env, backup), await everything(family.env, backup));
  });

  it('sends a file again when the first try was cut off partway', async () => {
    const family = await createFamily();
    await fillSite(family);
    const backup = await saveAll(family);
    const env = await createTestEnv();
    const site = makeClient(env);
    await putBack(site, backup, 0);

    // The server dying mid-upload leaves the row waiting, with nothing behind it.
    const file = backup.files.find((f) => f.record.kind === 'song')!;
    assert.equal((await sendFile(site, file)).status, 200);
    await env.DB.prepare("UPDATE files SET status = 'pending', committed_at = NULL").run();
    await env.FILES_BUCKET.delete((await env.DB.prepare('SELECT r2_key FROM files').first<{ r2_key: string }>())!.r2_key);

    await putBack(site, backup);
    await login(site, 'kid1', '1111');
    const song = await site.fetchAs('GET', '/music/songs/sg1/audio');
    assert.deepEqual(new Uint8Array(await song.arrayBuffer()), TINY_MP3);
  });

  it('puts people back all together or not at all', async () => {
    const family = await createFamily();
    const { rows } = await family.send('admin', 'GET /backup/parts/accounts');
    const env = await createTestEnv();
    const site = makeClient(env);
    const put = (list: unknown) => site.send('POST', '/backup/people', { setupCode: 'one', rows: list });
    const kidsOnly = rows.filter((r: Row) => r.role === 'kid');
    const broken = rows.map((r: Row) => (r.role === 'admin' ? r : { ...r, pin_hash: null }));
    for (const bad of [[], kidsOnly, broken, 'x', [{ role: { a: 1 } }]]) assert.equal((await put(bad)).code, 'INVALID_BACKUP');
    assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM accounts').first<{ n: number }>())!.n, 0);

    assert.equal((await site.send('POST', '/backup/people', { setupCode: 'no', rows })).code, 'BAD_SETUP_CODE');
    assert.equal((await put(rows)).status, 200);
    assert.equal((await put(rows)).code, 'SETUP_DONE');
  });

  it('skips a row that will not fit, but never when the database just had a problem', async () => {
    const { env, send } = await createFamily();
    const row = (account_id: string) => ({ account_id, feature: 'chat', is_on: 0, updated_at: 1 });
    const name = (await send('admin', 'GET /backup/parts')).parts.find((p: Row) => /switch/.test(p.name)).name;
    const body = { rows: [row('kid1'), row('nobody'), row('kid2')] };
    const res = await send('admin', `POST /backup/parts/${name}`, body);
    assert.equal(res.restored, 2);
    assert.deepEqual(res.skipped.map((s: Row) => s.index), [1]);

    const batch = env.DB.batch;
    env.DB.batch = async () => {
      throw new Error('D1_ERROR: Network connection lost.');
    };
    assert.equal((await send('admin', `POST /backup/parts/${name}`, body)).status, 500);
    env.DB.batch = batch;
    assert.equal((await send('admin', `POST /backup/parts/${name}`, { rows: Array(21).fill(row('kid1')) })).code, 'INVALID_BACKUP');
  });

  it('refuses anything damaged', async () => {
    const family = await createFamily();
    const { send, fetchAs } = family;
    await fillSite(family);
    const backup = await saveAll(family);
    const sealed = backup.pages.find((p) => p.name === 'chat_messages')!.body.sealed as string;
    const flipped = sealed.slice(0, 40) + (sealed[40] === 'A' ? 'B' : 'A') + sealed.slice(41);
    for (const bad of [{ sealed: flipped }, { sealed: '!' }, { sealed: 5 }, { rows: [] }]) {
      assert.equal((await send('admin', 'POST /backup/parts/chat_messages', bad)).code, 'INVALID_BACKUP');
    }
    // A good page put in the wrong place.
    assert.equal((await send('admin', 'POST /backup/parts/journal_entries', { sealed })).code, 'INVALID_BACKUP');

    const { record } = backup.files[0];
    const others = [{ kind: 'toString' }, { createdBy: 'nobody' }, { ownerId: 5 }, { sizeBytes: 'x' }].map((x) => ({ ...record, id: 'new', ...x }));
    for (const bad of ['{', 'null', ...others.map((x) => JSON.stringify(x))]) {
      const res = await fetchAs('admin', `POST /backup/files?record=${encodeURIComponent(bad)}`, TINY_PNG);
      assert.equal(((await res.json()) as Row).code, 'INVALID_BACKUP', bad);
    }
  });

  it('is only for the parent', async () => {
    const { send } = await createFamily();
    for (const [who, status] of [['kid1', 403], [null, 401]] as const) {
      for (const route of ['GET /backup/parts', 'GET /backup/parts/notices', 'GET /backup/files', 'GET /backup/files/f1', 'POST /backup/files', 'POST /backup/parts/notices']) {
        assert.equal((await send(who, route, route.startsWith('POST') ? {} : undefined)).status, status, route);
      }
    }
    assert.equal((await send('admin', 'POST /backup/parts/accounts', { rows: [] })).code, 'UNKNOWN_PART');
    assert.equal((await send('admin', 'GET /backup/parts/sessions')).code, 'UNKNOWN_PART');
  });
});
