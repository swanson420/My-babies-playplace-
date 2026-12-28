import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { identify, listPeople, requireAdmin, requireUser } from '../../src/accounts/index.js';
import { json, serve } from '../../src/shared/http.js';
import worker from '../../src/worker.js';
import type { SiteEnv } from '../../src/worker.js';
import { createTestEnv } from '../shared/site.js';

type Reply = { status: number; code?: string; token: string; headers: Headers; me?: { id: string } };

async function family() {
  const env = await createTestEnv();
  const send = async (method: string, path: string, body?: unknown, headers = {}): Promise<Reply> => {
    const res = await worker.fetch(
      new Request(`https://example.test${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }),
      env
    );
    return { ...((await res.json()) as object), status: res.status, headers: res.headers } as Reply;
  };
  const person = (id: string, role: string, pin: string) => ({ id, role, displayName: id, avatar: 'a', color: 'c', pin });
  await send('POST', '/accounts/setup', {
    setupCode: 'one',
    people: [person('admin', 'admin', '1234'), person('kid1', 'kid', '0042'), person('kid2', 'kid', '1111')],
  });
  const login = async (accountId: string, pin: string, deviceId = accountId) =>
    (await send('POST', '/accounts/login', { accountId, pin, deviceId })).token;
  return { env, send, login };
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const cookie = (token: string) => ({ cookie: `other=1; family_session=${token}` });

/** Runs something with console.error captured, and returns what was logged. */
async function logged(run: () => Promise<unknown>): Promise<string[]> {
  const lines: string[] = [];
  const original = console.error;
  console.error = (line: string) => lines.push(line);
  try {
    await run();
  } finally {
    console.error = original;
  }
  return lines;
}

describe('Who is asking?', () => {
  it('gives the same answer for a header and a cookie: in, paused, or out', async () => {
    const { env, send, login } = await family();
    const admin = bearer(await login('admin', '1234'));
    const kid = await login('kid1', '0042');
    const status = async (headers: object) =>
      (await identify(new Request('https://example.test/', { headers: { ...headers } }), env)).status;

    for (const as of [bearer, cookie]) assert.equal(await status(as(kid)), 'in');
    await send('POST', '/accounts/admin/people/kid1/active', { isActive: false }, admin);
    for (const as of [bearer, cookie]) {
      assert.equal(await status(as(kid)), 'paused');
      const calls = [
        send('GET', '/accounts/me', undefined, as(kid)),
        send('PATCH', '/accounts/me', { color: 'x' }, as(kid)),
        send('POST', '/accounts/admin/cleanup', undefined, as(kid)),
      ];
      for (const reply of await Promise.all(calls)) assert.deepEqual([reply.status, reply.code], [403, 'ACCOUNT_OFF']);
    }
    await send('POST', '/accounts/admin/people/kid1/active', { isActive: true }, admin);
    for (const as of [bearer, cookie]) assert.equal(await status(as(kid)), 'in', 'picks up where they were');

    await send('POST', '/accounts/admin/people/kid1/reset-pin', { newPin: '7777' }, admin);
    for (const as of [bearer, cookie]) assert.equal(await status(as(kid)), 'out');
    assert.equal(await status({}), 'out');
  });

  it('a stale header cannot hide a good cookie, and the header wins when both are good', async () => {
    const { send, login } = await family();
    const [one, two] = [await login('kid1', '0042'), await login('kid2', '1111')];
    const me = async (headers: object) => send('GET', '/accounts/me', undefined, headers);

    const viaCookie = await me({ ...bearer('stale'), ...cookie(two) });
    assert.equal(viaCookie.me?.id, 'kid2');
    assert.match(viaCookie.headers.get('set-cookie') ?? '', new RegExp(two), 'the cookie is still renewed');
    const viaHeader = await me({ ...bearer(one), ...cookie(two) });
    assert.equal(viaHeader.me?.id, 'kid1');
    assert.equal(viaHeader.headers.get('set-cookie'), null, "kid 2's cookie is left alone");
    assert.equal((await me({ authorization: `bearer ${one}` })).status, 200);
  });

  it('logout, login, and switch each clear every login the phone sent', async () => {
    const { send, login } = await family();
    const steps: [string, object | undefined][] = [
      ['/accounts/logout', undefined],
      ['/accounts/login', { accountId: 'admin', pin: '1234', deviceId: 'x' }],
      ['/accounts/switch', { newAccountId: 'admin', pin: '1234', deviceId: 'y' }],
    ];
    for (const [path, body] of steps) {
      const [one, two] = [await login('kid1', '0042', path), await login('kid2', '1111', path)];
      assert.equal((await send('POST', path, body, { ...bearer(one), ...cookie(two) })).status, 200);
      for (const old of [one, two])
        assert.equal((await send('GET', '/accounts/me', undefined, bearer(old))).status, 401, path);
    }
  });

  it('another module can use the check without copying it', async () => {
    const { env, login } = await family();
    const gifts = (request: Request, parentOnly: boolean) =>
      serve('gifts', request, async () => {
        const who = await (parentOnly ? requireAdmin : requireUser)(request, env);
        return json({ ok: true, id: who.id });
      });
    const ask = async (token: string, parentOnly: boolean) =>
      (await gifts(new Request('https://example.test/gifts', { headers: bearer(token) }), parentOnly)).status;
    const [kid, admin] = [await login('kid1', '0042'), await login('admin', '1234')];
    assert.deepEqual([await ask(kid, false), await ask(kid, true), await ask(admin, true)], [200, 403, 200]);
    assert.equal(await ask('nope', false), 401);
  });
});

it('other modules can look up the family, with nothing private in it', async () => {
  const { env, send, login } = await family();
  await send('POST', '/accounts/admin/people/kid2/active', { isActive: false }, bearer(await login('admin', '1234')));
  const people = await listPeople(env);
  assert.deepEqual(people.map((p) => [p.id, p.isActive]), [['admin', true], ['kid1', true], ['kid2', false]]);
  for (const person of people) {
    assert.deepEqual(Object.keys(person).sort(), ['avatar', 'color', 'displayName', 'id', 'isActive', 'role']);
  }
});

describe('Replies and problems', () => {
  it('a broken database is a logged server error, never "logged out", and no secrets are logged', async () => {
    const { env, login } = await family();
    const token = await login('kid1', '0042');
    const broken: SiteEnv = {
      ...env,
      DB: {
        ...env.DB,
        prepare: () => {
          throw new Error('database is down');
        },
      },
    };
    const lines = await logged(async () => {
      const me = await worker.fetch(
        new Request('https://example.test/accounts/me?note=private', { headers: { ...bearer(token), ...cookie('ck') } }),
        broken
      );
      assert.equal(me.status, 500);
      assert.equal(((await me.json()) as Reply).code, 'SERVER_ERROR');
      const body = JSON.stringify({ accountId: 'kid1', pin: '0042', deviceId: 'phone-xyz' });
      const res = await worker.fetch(new Request('https://example.test/accounts/login', { method: 'POST', body }), broken);
      assert.equal(res.status, 500);
    });
    assert.equal(lines.length, 2);
    assert.match(lines[0], /accounts GET \/accounts\/me/);
    assert.match(lines[0], /database is down/);
    for (const secret of [token, '0042', 'phone-xyz', 'note=private', env.PIN_SECRET])
      assert.ok(!lines.join().includes(secret), secret);
  });

  it('a missing PIN_SECRET says so in the log', async () => {
    const { env } = await family();
    const body = JSON.stringify({ accountId: 'kid1', pin: '0042', deviceId: 'd' });
    const lines = await logged(() =>
      worker.fetch(new Request('https://example.test/accounts/login', { method: 'POST', body }), { ...env, PIN_SECRET: '' })
    );
    assert.match(lines.join(), /PIN_SECRET is not set/);
  });

  it('ordinary mistakes are not logged, and no reply may be stored', async () => {
    const { send, login } = await family();
    const token = await login('kid1', '0042');
    const lines = await logged(async () => {
      const replies = [
        await send('GET', '/accounts/me', undefined, bearer(token)),
        await send('GET', '/accounts/me'),
        await send('GET', '/accounts/profiles'),
        await send('POST', '/accounts/login', { accountId: 'kid1', pin: '9999', deviceId: 'd' }),
        await send('GET', '/accounts/nothing'),
        await send('GET', '/nothing'),
        await send('GET', '/constructor'),
        await send('GET', '/accountsx/me'),
      ];
      assert.deepEqual(replies.map((r) => r.status), [200, 401, 200, 401, 404, 404, 404, 404]);
      for (const r of replies) assert.equal(r.headers.get('cache-control'), 'no-store');
    });
    assert.deepEqual(lines, []);
  });

  it('a module can still choose its own caching', async () => {
    const keep = await serve('x', new Request('https://example.test/'), async () =>
      json({}, 200, { 'cache-control': 'public, max-age=60' })
    );
    assert.equal(keep.headers.get('cache-control'), 'public, max-age=60');
  });
});
