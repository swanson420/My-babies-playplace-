import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { handleAccountsRequest } from '../../src/accounts/router.js';
import { AccountsService } from '../../src/accounts/service.js';
import type { AccountsEnv as Env } from '../../src/accounts/types.js';
import { createTestDb } from '../shared/d1-sqlite.js';

async function makeEnv(): Promise<Env> {
  const DB = await createTestDb();
  return {
    DB,
    PIN_SECRET: 'test-server-secret-value',
    SETUP_CODE: 'setup-once-123',
    RECOVERY_CODE: 'recover-admin-999',
  };
}

const DEFAULT_PEOPLE = [
  { id: 'admin', role: 'admin' as const, displayName: 'Admin', avatar: 'lion', color: 'gold', pin: '1234' },
  { id: 'kid1', role: 'kid' as const, displayName: 'Kid 1', avatar: 'rocket', color: 'blue', pin: '0042' },
  { id: 'kid2', role: 'kid' as const, displayName: 'Kid 2', avatar: 'panda', color: 'green', pin: '1111' },
  { id: 'kid3', role: 'kid' as const, displayName: 'Kid 3', avatar: 'star', color: 'purple', pin: '2222' },
];

describe('Module 1: Accounts', () => {
  it('runs one-time setup atomically and refuses a second run', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);

    const created = await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);
    assert.equal(created.length, 4);

    await assert.rejects(() => service.setup(env.SETUP_CODE, DEFAULT_PEOPLE), /already done/i);
  });

  it('accepts leading-zero PINs like 0042 and returns welcome info', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);

    const first = await service.login({ accountId: 'kid1', pin: '0042', deviceId: 'phone-a' }, 1000);
    assert.equal(first.account.displayName, 'Kid 1');
    assert.equal(first.welcome.lastHereAt, null);
    assert.equal(first.pinWasReset, false);

    const second = await service.login({ accountId: 'kid1', pin: '0042', deviceId: 'phone-b' }, 3_601_000);
    assert.equal(second.welcome.lastHereAt, 1000);

    // Same person stays logged in on multiple devices
    assert.ok(await service.whoami(first.token, 3_601_000));
    assert.ok(await service.whoami(second.token, 3_601_000));
  });

  it('never makes a phone they already use wait, however many wrong PINs anyone types', async () => {
    const { service, kid } = await ready();
    await kid('0042', 1000, 'own');
    for (let i = 0; i < 30; i++) {
      await assert.rejects(
        () => kid('9999', 2000, 'own'),
        (err: any) => err.body?.code === 'WRONG_PIN' && err.body?.triesLeft === undefined
      );
    }
    // Somebody else guessing on lots of new phones, too.
    for (let i = 0; i < 30; i++) await assert.rejects(() => kid('9999', 2000, `new-${i}`));
    await assert.rejects(() => kid('0042', 2000, 'another'), code('LOCKED'));
    assert.ok((await kid('0042', 2000, 'own')).token);
    // Logging out, or getting a new PIN, doesn't make it a new phone.
    await service.logout([(await kid('0042', 2000, 'own')).token]);
    await service.adminResetPin('kid1', '5555', 2000);
    for (let i = 0; i < 30; i++) await assert.rejects(() => kid('0042', 2000, 'own'), code('WRONG_PIN'));
    assert.ok((await kid('5555', 2000, 'own')).token);
  });

  it('makes new phones wait after 10 wrong tries between them, longer each 10 after that', async () => {
    const { service, kid } = await ready();
    const left = (n: number) => (err: any) => err.body?.code === 'WRONG_PIN' && err.body?.triesLeft === n;
    const wait = (s: number) => (err: any) => err.body?.code === 'LOCKED' && err.body?.lockedSecondsLeft === s;
    let phone = 0;
    const wrong = (now: number) => kid('9999', now, `new-${phone++}`);

    for (let i = 9; i >= 1; i--) await assert.rejects(() => wrong(1000), left(i));
    await assert.rejects(() => wrong(1000), wait(300));
    await assert.rejects(() => kid('0042', 2000, 'x'), wait(299));
    // The same phone is not a known phone for anyone else, and nobody else has to wait.
    assert.ok((await service.login({ accountId: 'kid2', pin: '1111', deviceId: 'new-1' }, 2000)).token);

    const next = 1000 + 5 * MIN;
    for (let i = 9; i >= 1; i--) await assert.rejects(() => wrong(next), left(i));
    await assert.rejects(() => wrong(next), wait(3600));
    assert.ok((await kid('0042', next + 60 * MIN, 'x')).token, 'the right PIN works once the wait is over');
    await assert.rejects(() => wrong(next + 60 * MIN), left(9));
  });

  it('resets PIN, logs out everywhere, keeps data, and shows reset notice on next login', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);

    const s1 = await service.login({ accountId: 'kid2', pin: '1111', deviceId: 'phone-1' });
    const s2 = await service.login({ accountId: 'kid2', pin: '1111', deviceId: 'phone-2' });

    await service.adminResetPin('kid2', '5678');

    assert.equal(await service.whoami(s1.token), null);
    assert.equal(await service.whoami(s2.token), null);

    const next = await service.login({ accountId: 'kid2', pin: '5678', deviceId: 'phone-1' });
    assert.equal(next.pinWasReset, true);
    assert.equal(next.account.avatar, 'panda');
  });

  it('lets kids change only their own look and lets admin recover PIN', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);

    const kidLogin = await service.login({ accountId: 'kid3', pin: '2222', deviceId: 'phone-1' });
    const res = await handleAccountsRequest(
      new Request('https://example.test/accounts/me', {
        method: 'PATCH',
        headers: {
          authorization: `Bearer ${kidLogin.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ avatar: 'dragon', color: 'red' }),
      }),
      env
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as { account: { avatar: string; color: string } };
    assert.equal(body.account.avatar, 'dragon');
    assert.equal(body.account.color, 'red');

    // Kid cannot access admin routes
    const denied = await handleAccountsRequest(
      new Request('https://example.test/accounts/admin/people/kid1/active', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${kidLogin.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ isActive: false }),
      }),
      env
    );
    assert.equal(denied.status, 403);

    // Parent recovers forgotten PIN with recovery code
    await service.recoverAdminPin(env.RECOVERY_CODE!, '4321');
    const adminBack = await service.login({ accountId: 'admin', pin: '4321', deviceId: 'parent-phone' });
    assert.equal(adminBack.account.role, 'admin');
  });

  it('preserves old session when switchPerson receives a wrong PIN', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);

    const first = await service.login({ accountId: 'kid1', pin: '0042', deviceId: 'shared' });

    await assert.rejects(() =>
      service.switchPerson([first.token], {
        newAccountId: 'kid2',
        pin: '9999',
        deviceId: 'shared',
      })
    );

    // Previous person must still be logged in
    assert.equal((await service.whoami(first.token))?.id, 'kid1');

    // Correct PIN completes the switch and logs out the previous session
    const switched = await service.switchPerson([first.token], {
      newAccountId: 'kid2',
      pin: '1111',
      deviceId: 'shared',
    });
    assert.equal(await service.whoami(first.token), null);
    assert.equal((await service.whoami(switched.token))?.id, 'kid2');
  });

  it('handles cookie auth round-trip and returns 400 on malformed JSON', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);

    // Malformed JSON -> 400
    const badJson = await handleAccountsRequest(
      new Request('https://example.test/accounts/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{not-valid-json',
      }),
      env
    );
    assert.equal(badJson.status, 400);

    // Login emits Set-Cookie
    const loginRes = await handleAccountsRequest(
      new Request('https://example.test/accounts/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accountId: 'kid1', pin: '0042', deviceId: 'cookie-phone' }),
      }),
      env
    );
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie') ?? '';
    assert.ok(setCookie.includes('family_session='));
    assert.ok(setCookie.includes('HttpOnly'));
    const cookiePair = setCookie.split(';')[0];

    // Cookie works on /accounts/me
    const meRes = await handleAccountsRequest(
      new Request('https://example.test/accounts/me', {
        method: 'GET',
        headers: { cookie: cookiePair },
      }),
      env
    );
    assert.equal(meRes.status, 200);

    // Logout clears cookie
    const logoutRes = await handleAccountsRequest(
      new Request('https://example.test/accounts/logout', {
        method: 'POST',
        headers: { cookie: cookiePair },
      }),
      env
    );
    assert.equal(logoutRes.status, 200);
    assert.ok((logoutRes.headers.get('set-cookie') ?? '').includes('Max-Age=0'));
  });

  it('handles soft disable (revoking sessions) and never returns secrets or PIN hashes', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);

    const kid3Login = await service.login({ accountId: 'kid3', pin: '2222', deviceId: 'shared' });
    await service.adminSetActive('kid3', false);
    assert.equal((await service.whoami(kid3Login.token))?.isActive, false);

    await assert.rejects(
      () => service.login({ accountId: 'kid3', pin: '2222', deviceId: 'shared' }),
      /paused/i
    );

    const profiles = await service.listProfiles();
    const serialized = JSON.stringify(profiles);
    assert.ok(!serialized.includes('pin_hash'));
    assert.ok(!serialized.includes('pin_salt'));
    assert.ok(!serialized.includes(env.PIN_SECRET));
  });

  it('executes zero DB writes during whoami()', async () => {
    const env = await makeEnv();
    let writes = 0;
    const realPrepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = (query: string) => {
      const upper = query.trim().toUpperCase();
      if (upper.startsWith('INSERT') || upper.startsWith('UPDATE') || upper.startsWith('DELETE')) {
        writes += 1;
      }
      return realPrepare(query);
    };

    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);
    const login = await service.login({ accountId: 'kid1', pin: '0042', deviceId: 'phone-1' });

    writes = 0;
    const who = await service.whoami(login.token);
    assert.equal(who?.id, 'kid1');
    assert.equal(writes, 0);
  });

  it('prevents admin from disabling their own account', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);

    await assert.rejects(
      () => service.adminSetActive('admin', false),
      (err: { status?: number; body?: { code?: string } }) =>
        err.status === 400 && err.body?.code === 'CANNOT_DISABLE_ADMIN'
    );
  });

  it('maps duplicate adminAddKid ID to 409 DUPLICATE_ID', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);

    await assert.rejects(
      () =>
        service.adminAddKid({
          id: 'kid1',
          displayName: 'Kid 1 Copy',
          avatar: 'star',
          color: 'blue',
          pin: '3333',
        }),
      (err: { status?: number; body?: { code?: string } }) =>
        err.status === 409 && err.body?.code === 'DUPLICATE_ID'
    );
  });

  it('returns 400 INVALID_ID for malformed percent-encoding in :id route', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);

    const adminLogin = await service.login({ accountId: 'admin', pin: '1234', deviceId: 'parent-phone' });
    const res = await handleAccountsRequest(
      new Request('https://example.test/accounts/admin/people/%E0%A4%A/active', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${adminLogin.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ isActive: false }),
      }),
      env
    );
    assert.equal(res.status, 400);
    const body = (await res.json()) as { code?: string };
    assert.equal(body.code, 'INVALID_ID');
  });

  it('rejects oversized profile fields with 400 INVALID_PROFILE', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);

    await assert.rejects(
      () =>
        service.adminAddKid({
          displayName: 'A'.repeat(101),
          avatar: 'star',
          color: 'blue',
          pin: '3333',
        }),
      (err: { status?: number; body?: { code?: string } }) =>
        err.status === 400 && err.body?.code === 'INVALID_PROFILE'
    );
  });

  it('enforces single-use hashed recovery codes and keeps admin active', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);

    await service.recoverAdminPin(env.RECOVERY_CODE!, '4321');

    // Reusing the same recovery code (even with surrounding whitespace) fails with 409 CODE_ALREADY_USED
    await assert.rejects(
      () => service.recoverAdminPin(`  ${env.RECOVERY_CODE!}  `, '5678'),
      (err: { status?: number; body?: { code?: string } }) =>
        err.status === 409 && err.body?.code === 'CODE_ALREADY_USED'
    );

    // used_codes stores only the hash, never the raw code string
    const rows = await env.DB.prepare('SELECT code_hash, purpose FROM used_codes').all<{
      code_hash: string;
      purpose: string;
    }>();
    const serialized = JSON.stringify(rows.results);
    assert.ok(!serialized.includes(env.RECOVERY_CODE!));
    assert.ok(!serialized.includes(env.SETUP_CODE));

    // Admin account is active after recovery
    const adminLogin = await service.login({ accountId: 'admin', pin: '4321', deviceId: 'parent-phone' });
    assert.equal(adminLogin.account.isActive, true);
  });

  const code = (expected: string) => (err: { body?: { code?: string } }) => err.body?.code === expected;

  it('names the real setup mistake and leaves setup open to try again', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    const [admin, kid1] = DEFAULT_PEOPLE;
    const typo = [admin, { ...kid1, role: 'Kid' as 'kid' }];
    const sameId = [admin, { ...kid1, id: 'admin' }];

    await assert.rejects(() => service.setup(env.SETUP_CODE, typo), code('INVALID_ROLES'));
    await assert.rejects(() => service.setup(env.SETUP_CODE, sameId), code('DUPLICATE_ID'));
    assert.equal((await service.listProfiles()).length, 0);
    assert.equal((await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE)).length, 4);
  });

  it('lets only one of two setups sent at once win', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    const runs = await Promise.allSettled([
      service.setup(env.SETUP_CODE, DEFAULT_PEOPLE),
      service.setup(env.SETUP_CODE, DEFAULT_PEOPLE),
    ]);
    assert.equal(runs.filter((r) => r.status === 'fulfilled').length, 1);
    const lost = runs.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    assert.equal(lost.reason.body?.code, 'SETUP_DONE');
    assert.equal((await service.listProfiles()).length, 4);
  });

  it('turns accounts on or off only for a real true or false', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);
    for (const bad of [undefined, null, 'false', 'true', 0, 1]) {
      await assert.rejects(() => service.adminSetActive('kid1', bad), code('INVALID_ACTIVE'));
    }
    assert.ok((await service.login({ accountId: 'kid1', pin: '0042', deviceId: 'a' })).token);
  });

  it('counts wrong PINs sent at the same moment', async () => {
    const { kid } = await ready();
    const runs = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => kid('9999', 1000, `new-${i}`)));
    const codes = runs.map((r) => (r as PromiseRejectedResult).reason.body?.code);
    assert.equal(codes.filter((c) => c === 'WRONG_PIN').length, 9);
    assert.equal(codes.filter((c) => c === 'LOCKED').length, 21);
    await assert.rejects(() => kid('0042', 2000), code('LOCKED'));
  });

  it('accepts the right PIN on the 10th try, and a known phone does not clear the count', async () => {
    const { kid } = await ready();
    for (let i = 0; i < 9; i++) await assert.rejects(() => kid('9999', 1000));
    assert.ok((await kid('0042', 1000)).token);
    for (let i = 0; i < 9; i++) await assert.rejects(() => kid('9999', 1000, 'new'));
    assert.ok((await kid('0042', 1000)).token);
    await assert.rejects(() => kid('9999', 1000, 'new'), code('LOCKED'));
  });

  it('holds 5 people and no more, even when they are added at once', async () => {
    const { env, service } = await ready();
    const add = (n: number) =>
      service.adminAddKid({ displayName: `New ${n}`, avatar: 'owl', color: 'teal', pin: '4444' }, 5000);
    const runs = await Promise.allSettled([1, 2, 3].map(add));
    assert.equal(runs.filter((r) => r.status === 'fulfilled').length, 1);
    await assert.rejects(() => add(9), code('SITE_FULL'));
    assert.equal(await count(env, 'SELECT COUNT(*) AS n FROM accounts'), 5);

    const fresh = new AccountsService(await makeEnv());
    const six = [...DEFAULT_PEOPLE, ...['a', 'b'].map((id) => ({ ...DEFAULT_PEOPLE[1], id }))];
    await assert.rejects(() => fresh.setup('setup-once-123', six), code('SITE_FULL'));
    assert.equal((await fresh.setup('setup-once-123', six.slice(0, 5))).length, 5);
  });

  it('never says saved or unlocked when nothing happened', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);
    const { token } = await service.login({ accountId: 'kid1', pin: '0042', deviceId: 'a' });
    const me = (await service.whoami(token))!;

    await assert.rejects(() => service.updateOwnLook(me, { avatar: 5 }), code('INVALID_PROFILE'));
    await assert.rejects(() => service.updateOwnLook(me, {}), code('NOTHING_TO_CHANGE'));
    await assert.rejects(() => service.adminEditPerson('kid1', { displayName: ' ' }), code('INVALID_PROFILE'));
    await assert.rejects(() => service.adminEditPerson('nobody', { color: 'red' }), code('NOT_FOUND'));
    await assert.rejects(() => service.adminUnlock('nobody'), code('NOT_FOUND'));
  });

  it('keeps both changes when a kid and the admin edit at once', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);
    const { token } = await service.login({ accountId: 'kid1', pin: '0042', deviceId: 'a' });
    const me = (await service.whoami(token))!;
    await Promise.all([
      service.updateOwnLook(me, { avatar: 'dragon' }),
      service.adminEditPerson('kid1', { displayName: 'Kid One' }),
    ]);
    const kid = (await service.listProfiles()).find((p) => p.id === 'kid1');
    assert.equal(kid?.avatar, 'dragon');
    assert.equal(kid?.displayName, 'Kid One');
  });

  const MIN = 60 * 1000;
  const DAY = 24 * 60 * MIN;
  const count = async (env: Env, sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())?.n;

  async function ready() {
    const env = await makeEnv();
    const service = new AccountsService(env);
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE, 1000);
    const kid = (pin: string, now: number, deviceId = 'a') =>
      service.login({ accountId: 'kid1', pin, deviceId }, now);
    return { env, service, kid };
  }

  it('forgets wrong tries after a quiet day, but not sooner', async () => {
    const { kid } = await ready();
    const left = (n: number) => (err: any) => err.body?.triesLeft === n;
    for (let i = 0; i < 4; i++) await assert.rejects(() => kid('9999', 1000));
    await assert.rejects(() => kid('9999', 1000 + DAY - 1), left(5));
    await assert.rejects(() => kid('9999', 1000 + 2 * DAY), left(9));
  });

  it('keeps people logged in for as long as they keep using it', async () => {
    const { service, kid } = await ready();
    const used = await kid('0042', 1000, 'used');
    const unused = await kid('0042', 1000, 'unused');
    for (let d = 30; d <= 900; d += 30) assert.ok(await service.whoami(used.token, 1000 + d * DAY));
    assert.equal(await service.whoami(unused.token, 1000 + 366 * DAY), null);
  });

  it('keeps one login per person per device', async () => {
    const { env, service, kid } = await ready();
    const first = await kid('0042', 1000);
    const other = await kid('0042', 1000, 'b');
    const again = await kid('0042', 32_000);
    assert.equal(await service.whoami(first.token, 32_000), null);
    assert.ok(await service.whoami(other.token, 32_000));
    assert.ok(await service.whoami(again.token, 32_000));
    assert.equal(await count(env, 'SELECT COUNT(*) AS n FROM sessions'), 2);
  });

  it('refuses an old-PIN login that is in flight during a reset or turn-off', async () => {
    for (const change of ['reset', 'off', 'recover'] as const) {
      const { env, service } = await ready();
      const target = change === 'recover' ? { id: 'admin', pin: '1234' } : { id: 'kid1', pin: '0042' };
      const old = await service.login({ accountId: 'kid2', pin: '1111', deviceId: 'a' }, 1000);
      let fired = false;
      const racing = new AccountsService({
        ...env,
        DB: {
          prepare: (sql) => env.DB.prepare(sql),
          exec: (sql) => env.DB.exec(sql),
          batch: async (statements) => {
            if (!fired) {
              fired = true;
              if (change === 'reset') await service.adminResetPin('kid1', '5678');
              else if (change === 'off') await service.adminSetActive('kid1', false);
              else await service.recoverAdminPin(env.RECOVERY_CODE!, '9876');
            }
            return env.DB.batch(statements);
          },
        },
      });
      await assert.rejects(
        () => racing.switchPerson([old.token], { newAccountId: target.id, pin: target.pin, deviceId: 'a' }, 1000),
        code('TRY_AGAIN')
      );
      assert.ok(await service.whoami(old.token, 1000), 'the current person stays logged in');
      assert.equal(await count(env, `SELECT COUNT(*) AS n FROM sessions WHERE account_id = '${target.id}'`), 0);
      if (change === 'reset') {
        const next = await service.login({ accountId: 'kid1', pin: '5678', deviceId: 'a' }, 1000);
        assert.equal(next.pinWasReset, true, 'the reset notice is not used up');
      }
    }
  });

  it('tracks visits for people who stay logged in, without extra writes', async () => {
    const { env, service, kid } = await ready();
    const { token } = await kid('0042', 1000);
    const seen = async (now: number) => (await service.whoami(token, now))?.lastHereAt;
    const start = 1000 + 2 * DAY;

    assert.equal(await seen(1000 + MIN), null, 'first visit');
    assert.deepEqual(await Promise.all([seen(start), seen(start), seen(start)]), [1000, 1000, 1000]);
    for (let m = 5; m <= 120; m += 5) assert.equal(await seen(start + m * MIN), 1000, 'same visit');
    assert.equal(await seen(start + DAY), start + 120 * MIN, 'next visit');

    const before = await count(env, 'SELECT total_changes() AS n');
    for (let i = 1; i <= 50; i++) await seen(start + DAY + i * 3000);
    assert.equal(await count(env, 'SELECT total_changes() AS n'), before, 'checking often writes nothing');
  });

  it('logging in replaces whoever was on that phone, and opening the app renews the cookie', async () => {
    const { env, service } = await ready();
    const call = (path: string, cookie: string, body?: unknown) =>
      handleAccountsRequest(
        new Request(`https://example.test/accounts${path}`, {
          method: body ? 'POST' : 'GET',
          headers: { cookie },
          body: body ? JSON.stringify(body) : undefined,
        }),
        env
      );
    const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0];

    const one = cookieOf(await call('/login', '', { accountId: 'kid1', pin: '0042', deviceId: 'a' }));
    const two = cookieOf(await call('/login', one, { accountId: 'kid2', pin: '1111', deviceId: 'a' }));
    assert.equal((await call('/me', one)).status, 401);
    const me = await call('/me', two);
    assert.equal(me.status, 200);
    assert.equal(cookieOf(me), two);
    assert.match(me.headers.get('set-cookie') ?? '', /Max-Age=31536000/);
    assert.equal((await service.whoami(two.split('=')[1]))?.id, 'kid2');
  });

  it('a double-tapped login works no matter which reply the phone keeps', async () => {
    const { env, service, kid } = await ready();
    const taps = await Promise.all([kid('0042', 1000), kid('0042', 1000)]);
    for (const tap of taps) assert.ok(await service.whoami(tap.token, 2000));

    const old = await kid('0042', 40_000, 'b');
    const swap = () =>
      service.switchPerson([old.token], { newAccountId: 'kid2', pin: '1111', deviceId: 'b' }, 41_000);
    for (const tap of await Promise.all([swap(), swap()])) assert.ok(await service.whoami(tap.token, 42_000));
    assert.equal(await service.whoami(old.token, 42_000), null);

    await kid('0042', 80_000);
    assert.equal(await count(env, "SELECT COUNT(*) AS n FROM sessions WHERE device_id = 'a'"), 1, 'spares are gone');
  });

  it('a double-tapped add makes one person', async () => {
    const { service } = await ready();
    await service.adminRemoveUnused('kid3'); // room for two
    const kid9 = { displayName: 'Kid 9', avatar: 'owl', color: 'teal', pin: '4444' };
    const [a, b] = await Promise.all([service.adminAddKid(kid9, 5000), service.adminAddKid(kid9, 5000)]);
    assert.equal(a.id, b.id);
    await assert.rejects(() => service.adminAddKid({ ...kid9, pin: '5555' }, 6000), code('JUST_ADDED'));
    const fox = await service.adminAddKid({ ...kid9, avatar: 'fox' }, 6000);
    assert.notEqual(fox.id, a.id);
    await service.adminRemoveUnused(fox.id);
    const later = await service.adminAddKid(kid9, 5000 + 31_000);
    assert.notEqual(later.id, a.id, 'later is on purpose');
    await service.adminRemoveUnused(later.id);
    await service.adminRemoveUnused(a.id);
    const withId = { ...kid9, id: 'kid10', color: 'pink' };
    assert.equal((await service.adminAddKid(withId, 7000)).id, 'kid10');
    assert.equal((await service.adminAddKid(withId, 7001)).id, 'kid10');
    await assert.rejects(() => service.adminAddKid({ ...withId, displayName: 'Other' }, 7002), code('DUPLICATE_ID'));
  });

  it('removes only a kid who has never logged in', async () => {
    const { env, service, kid } = await ready();
    await assert.rejects(() => service.login({ accountId: 'kid3', pin: '9999', deviceId: 'a' }, 1000));
    await service.adminRemoveUnused('kid3');
    assert.equal(await count(env, "SELECT COUNT(*) AS n FROM login_attempts WHERE account_id = 'kid3'"), 0);
    await kid('0042', 1000);
    await assert.rejects(() => service.adminRemoveUnused('kid1'), code('PERSON_IN_USE'));
    await assert.rejects(() => service.adminRemoveUnused('admin'), code('PERSON_IN_USE'));
    await assert.rejects(() => service.adminRemoveUnused('kid3'), code('NOT_FOUND'));

    await env.DB.exec("CREATE TABLE gifts (who TEXT REFERENCES accounts(id)); INSERT INTO gifts VALUES ('kid2');");
    await assert.rejects(() => service.adminRemoveUnused('kid2'), code('PERSON_IN_USE'));

    const { token } = await kid('0042', Date.now());
    const res = await handleAccountsRequest(
      new Request('https://example.test/accounts/admin/people/kid2', {
        method: 'DELETE',
        headers: { authorization: `Bearer ${token}` },
      }),
      env
    );
    assert.equal(res.status, 403);
  });

  it('logging out and back in is still the same visit', async () => {
    const { service, kid } = await ready();
    await kid('0042', 1000);
    const back = await kid('0042', 1000 + DAY);
    assert.equal(back.welcome.lastHereAt, 1000);
    await service.logout([back.token]);
    const again = await kid('0042', 1000 + DAY + MIN);
    assert.equal(again.welcome.lastHereAt, 1000);
    assert.equal((await service.whoami(again.token, 1000 + DAY + 2 * MIN))?.lastHereAt, 1000);
  });

  it('unlocking lets new phones try again right away', async () => {
    const { service, kid } = await ready();
    for (let i = 0; i < 10; i++) await assert.rejects(() => kid('9999', 1000));
    await assert.rejects(() => kid('0042', 1000), code('LOCKED'));
    await service.adminUnlock('kid1');
    assert.ok((await kid('0042', 1000)).token);
  });

  it('refuses IDs that would not work in a web address', async () => {
    const env = await makeEnv();
    const service = new AccountsService(env);
    const kid = { displayName: 'Kid 9', avatar: 'owl', color: 'teal', pin: '4444' };
    const bad = ['.', '..', 'a/b', 'a b', '%2e', 'x'.repeat(65), 7, {}] as string[];
    for (const id of bad) {
      const people = [DEFAULT_PEOPLE[0], { ...DEFAULT_PEOPLE[1], id }];
      await assert.rejects(() => service.setup(env.SETUP_CODE, people), code('INVALID_ID'));
    }
    await service.setup(env.SETUP_CODE, DEFAULT_PEOPLE);
    for (const id of bad) await assert.rejects(() => service.adminAddKid({ ...kid, id }), code('INVALID_ID'));
    assert.match((await service.adminAddKid({ ...kid, id: '' })).id, /^kid_/);
  });

  it('refuses names nobody can see, and keeps real names and emoji', async () => {
    const { service } = await ready();
    const bad = ['\u200b\u200b', '\u3164', '\u2800', '\u00ad', 'Kid\n1', 'Kid\u0000', '\u202eKid', '\ud800'];
    for (const displayName of bad)
      await assert.rejects(() => service.adminEditPerson('kid1', { displayName }), code('INVALID_PROFILE'));
    const good = ['Zoë', '李', "D'Arcy-Lee 2", '\u{1F984}', '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}', '\u2764\ufe0f'];
    for (const displayName of good)
      assert.equal((await service.adminEditPerson('kid1', { displayName })).displayName, displayName);
  });

  it('does not tell the parent a grown-up changed their PIN', async () => {
    const { service } = await ready();
    await service.adminResetPin('admin', '4321');
    const back = await service.login({ accountId: 'admin', pin: '4321', deviceId: 'a' });
    assert.equal(back.pinWasReset, false);
  });

  it('recovers with the recovery code only, once, and logs the parent out', async () => {
    const { env, service } = await ready();
    const old = await service.login({ accountId: 'admin', pin: '1234', deviceId: 'a' });
    // A restored site hasn't used its setup code, so it must not work as a reset code there.
    await env.DB.exec('DELETE FROM used_codes');
    await assert.rejects(() => service.recoverAdminPin(env.SETUP_CODE, '4321'), code('BAD_RECOVERY_CODE'));
    await service.recoverAdminPin(env.RECOVERY_CODE!, '4321');
    assert.equal(await service.whoami(old.token), null);
    await assert.rejects(() => service.recoverAdminPin(env.RECOVERY_CODE!, '6666'), code('CODE_ALREADY_USED'));

    const later = new AccountsService({ ...env, RECOVERY_CODE: 'brand-new-code\n' });
    await later.recoverAdminPin('brand-new-code', '5555');
    assert.ok((await later.login({ accountId: 'admin', pin: '5555', deviceId: 'a' })).token);
    const none = new AccountsService({ ...env, RECOVERY_CODE: undefined });
    await assert.rejects(() => none.recoverAdminPin('', '6666'), code('BAD_RECOVERY_CODE'));
  });

  it('PIN recovery logs the parent out on every phone and always leaves them able to log in', async () => {
    const { env, service } = await ready();
    const phones = [];
    for (const deviceId of ['a', 'b', 'c']) phones.push(await service.login({ accountId: 'admin', pin: '1234', deviceId }));
    const kid = await service.login({ accountId: 'kid1', pin: '0042', deviceId: 'k' });
    await env.DB.exec("UPDATE accounts SET is_active = 0 WHERE role = 'admin'");

    await service.recoverAdminPin(env.RECOVERY_CODE!, '4321');
    assert.equal(await count(env, "SELECT COUNT(*) AS n FROM sessions WHERE account_id = 'admin'"), 0);
    for (const phone of phones) assert.equal(await service.whoami(phone.token), null);
    assert.ok(await service.whoami(kid.token), 'the kids stay logged in');
    assert.ok((await service.login({ accountId: 'admin', pin: '4321', deviceId: 'a' })).token);
  });
});
