import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { it } from 'node:test';
import worker from '../../src/worker.js';
import type { SiteEnv } from '../../src/worker.js';
import { createTestEnv } from '../shared/site.js';

const doc = readFileSync('src/accounts/HANDOFF.md', 'utf8');

/** The rows of the table under a heading, as cells without backticks. */
function table(heading: string): string[][] {
  const section = doc.split(/^## /m).find((part) => part.startsWith(heading)) ?? '';
  return section
    .split('\n')
    .filter((line) => line.startsWith('| `'))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim().replaceAll('`', '')));
}
const list = (cell: string) => cell.split(',').map((s) => s.trim()).filter(Boolean);

type Reply = Record<string, any> & { status: number };
const person = (id: string, role: string, pin: string) => ({ id, role, displayName: id, avatar: 'a', color: 'c', pin });
const people = [person('admin', 'admin', '1234'), person('kid1', 'kid', '0042'), person('kid2', 'kid', '1111')];

async function site(setUp = true) {
  const env = await createTestEnv();
  const send = async (route: string, body?: unknown, token?: string, using = env): Promise<Reply> => {
    const [method, path] = route.split(' ');
    const res = await worker.fetch(
      new Request(`https://example.test${path}`, {
        method,
        headers: token ? { authorization: `Bearer ${token}` } : {},
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      }),
      using
    );
    return { ...((await res.json()) as object), status: res.status };
  };
  if (setUp) assert.equal((await send('POST /accounts/setup', { setupCode: 'one', people })).status, 201);
  const login = async (accountId: string, pin: string): Promise<string> =>
    (await send('POST /accounts/login', { accountId, pin, deviceId: 'd' })).token;
  return { env, send, login };
}

const SAMPLE: Record<string, unknown> = {
  setupCode: 'one', people, recoveryCode: 'two', newPin: '4321', accountId: 'kid1', newAccountId: 'kid1',
  pin: '0042', deviceId: 'd', displayName: 'New', avatar: 'b', color: 'd', id: 'kid9', isActive: false,
};

it('every route in the handoff works as written, for the right people only', async () => {
  const rows = table('Routes');
  const source = readFileSync('src/accounts/router.ts', 'utf8');
  assert.equal(rows.length, source.match(/if \(method === /g)?.length, 'every route is listed');

  for (const [route, who, fields, status, reply] of rows) {
    const { send, login } = await site(!route.endsWith('/setup'));
    const path = route.replace(':id', 'kid2');
    const names = list(fields);
    const body = (keep: string[]) => (names.length ? Object.fromEntries(keep.map((n) => [n.replace('?', ''), SAMPLE[n.replace('?', '')]])) : undefined);

    const nobody = await send(path, body(names));
    if (who !== 'anyone') {
      assert.deepEqual([nobody.status, nobody.code], [401, 'NOT_LOGGED_IN'], route);
      const kid = await send(path, body(names), await login('kid1', '0042'));
      if (who === 'admin') assert.deepEqual([kid.status, kid.code], [403, 'ADMIN_ONLY'], route);
      else assert.equal(kid.status, 200, route);
    }
    const good = who === 'anyone' ? nobody : await send(path, body(names), await login('admin', '1234'));
    assert.equal(good.status, Number(status), route);
    assert.deepEqual(Object.keys(good).filter((k) => k !== 'status').sort(), list(reply).sort(), route);

    // Leaving out a field works only if the handoff marks it optional.
    for (const name of names) {
      const fresh = await site(!route.endsWith('/setup'));
      const token = who === 'anyone' ? undefined : await fresh.login('admin', '1234');
      const res = await fresh.send(path, body(names.filter((n) => n !== name)), token);
      if (name.endsWith('?')) assert.equal(res.status, Number(status), `${route} without ${name}`);
      else assert.ok(res.status >= 400 && res.status < 500, `${route} without ${name}: ${res.status}`);
    }
  }
});

it('every error in the handoff really happens, and none are missing', async () => {
  const { env, send, login } = await site();
  const kid = await login('kid1', '0042');
  const loginAs = (accountId: string, pin: string, deviceId = 'e', using = env) =>
    send('POST /accounts/login', { accountId, pin, deviceId }, undefined, using);
  const setupWith = async (body: object) => (await site(false)).send('POST /accounts/setup', body);
  await send('POST /accounts/recover', { recoveryCode: 'two', newPin: '1234' });
  const parent = await login('admin', '1234');
  const asParent = (route: string, body?: unknown) => send(route, body, parent);

  const midway: SiteEnv = {
    ...env,
    DB: {
      ...env.DB,
      batch: async (statements) => {
        await env.DB.prepare("UPDATE accounts SET auth_version = auth_version + 1 WHERE id = 'kid1'").run();
        return env.DB.batch(statements);
      },
    },
  };
  const broken = { ...env, DB: { ...env.DB, prepare: () => { throw new Error('down'); } } } as SiteEnv;

  const seen = new Map<string, number>();
  const expectCode = (code: string, reply: Reply) => {
    assert.equal(reply.code, code);
    assert.equal(reply.ok, false);
    assert.equal(typeof reply.message, 'string');
    seen.set(code, reply.status);
    return reply;
  };
  const kid1 = 'POST /accounts/admin/people/kid1';
  const newKid = person('x2', 'kid', '1111');

  expectCode('INVALID_JSON', await send('POST /accounts/login', '{'));
  expectCode('INVALID_PIN', await loginAs('kid1', '12'));
  expectCode('INVALID_PROFILE', await asParent('POST /accounts/admin/people', { ...newKid, displayName: ' ' }));
  expectCode('INVALID_ID', await asParent('POST /accounts/admin/people', { ...newKid, id: '..' }));
  expectCode('INVALID_ROLES', await setupWith({ setupCode: 'one', people: [people[1]] }));
  expectCode('INVALID_ACTIVE', await asParent(`${kid1}/active`, { isActive: 'no' }));
  expectCode('MISSING_DEVICE', await loginAs('kid1', '0042', ''));
  expectCode('NOTHING_TO_CHANGE', await send('PATCH /accounts/me', {}, kid));
  expectCode('CANNOT_DISABLE_ADMIN', await asParent('POST /accounts/admin/people/admin/active', { isActive: false }));
  expectCode('NOT_LOGGED_IN', await send('GET /accounts/me'));
  assert.equal(expectCode('WRONG_PIN', await loginAs('kid1', '9999')).triesLeft, 9);
  expectCode('BAD_SETUP_CODE', await setupWith({ setupCode: 'nope', people }));
  expectCode('BAD_RECOVERY_CODE', await send('POST /accounts/recover', { recoveryCode: 'nope', newPin: '1111' }));
  expectCode('ADMIN_ONLY', await send('POST /accounts/admin/cleanup', undefined, kid));
  expectCode('NOT_FOUND', await send('GET /accounts/nope'));
  expectCode('SETUP_DONE', await send('POST /accounts/setup', { setupCode: 'one', people }));
  expectCode('CODE_ALREADY_USED', await send('POST /accounts/recover', { recoveryCode: 'two', newPin: '1111' }));
  expectCode('DUPLICATE_ID', await asParent('POST /accounts/admin/people', { ...newKid, id: 'kid1' }));
  await asParent('POST /accounts/admin/people', { ...newKid, id: undefined });
  expectCode('JUST_ADDED', await asParent('POST /accounts/admin/people', { ...newKid, id: undefined, pin: '2222' }));
  await asParent('POST /accounts/admin/people', { ...newKid, id: 'x3', displayName: 'x3' });
  expectCode('SITE_FULL', await asParent('POST /accounts/admin/people', { ...newKid, id: 'x4', displayName: 'x4' }));
  expectCode('PERSON_IN_USE', await asParent('DELETE /accounts/admin/people/kid1'));
  expectCode('TRY_AGAIN', await loginAs('kid1', '0042', 'f', midway));
  for (let i = 0; i < 9; i++) await loginAs('kid2', '9999');
  assert.ok(expectCode('LOCKED', await loginAs('kid2', '9999')).lockedSecondsLeft > 0);
  await asParent(`${kid1}/active`, { isActive: false });
  expectCode('ACCOUNT_OFF', await send('GET /accounts/me', undefined, kid));
  const original = console.error;
  console.error = () => {};
  expectCode('SERVER_ERROR', await loginAs('kid1', '0042', 'e', broken));
  console.error = original;

  assert.deepEqual([...seen].sort(), table('Errors').map(([code, status]) => [code, Number(status)]).sort());
  const source = ['accounts', 'shared'].flatMap((dir) =>
    readdirSync(`src/${dir}`).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(`src/${dir}/${f}`, 'utf8'))
  );
  const inCode = new Set([...source.join('\n').matchAll(/'([A-Z]+(?:_[A-Z]+)+|LOCKED)'/g)].map((m) => m[1]));
  assert.deepEqual([...inCode].filter((code) => !seen.has(code)), [], 'codes in the code but not the handoff');
});

it('the handoff lists the right fields and settings', async () => {
  const { send, login } = await site();
  const me = (await send('GET /accounts/me', undefined, await login('kid1', '0042'))).me;
  assert.deepEqual(table('Using it').map(([field]) => field).sort(), Object.keys(me).sort());

  const types = readFileSync('src/accounts/types.ts', 'utf8');
  const settings = /interface AccountsEnv \{([^}]*)\}/.exec(types)![1].matchAll(/(\w+)(\??):/g);
  assert.deepEqual(
    table('Settings').map(([name, needed]) => [name, needed]),
    [...settings].map(([, name, optional]) => [name, optional ? 'No' : 'Yes'])
  );
});
