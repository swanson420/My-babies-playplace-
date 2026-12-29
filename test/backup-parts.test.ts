import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { it } from 'node:test';
import type { BackupPart } from '../src/shared/backup.js';
import { seal, unseal } from '../src/shared/seal.js';
import { createFamily } from './shared/family.js';
import { createTestEnv } from './shared/site.js';

/** Tables left out of backups on purpose. */
const LEFT_OUT = [
  'setup_state', 'used_codes', 'sessions', 'login_attempts', 'known_phones', // logins start fresh
  'files', 'r2_deletes', // Files has its own backup, because its bytes are in R2
];

async function allParts(): Promise<BackupPart[]> {
  const parts: BackupPart[] = [];
  for (const entry of readdirSync('src', { withFileTypes: true })) {
    if (!entry.isDirectory() || ['shared', 'files', 'backup'].includes(entry.name)) continue;
    const module = await import(`../src/${entry.name}/index.js`);
    assert.ok(Array.isArray(module[`${entry.name}Backup`]), `${entry.name} has no ${entry.name}Backup`);
    parts.push(...module[`${entry.name}Backup`]);
  }
  return parts;
}

it('every table and column is in a backup, or left out on purpose', async () => {
  const env = await createTestEnv();
  const parts = await allParts();
  const tables = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all<{ name: string }>();
  const names = tables.results.map((t) => t.name).filter((name) => !LEFT_OUT.includes(name));
  assert.deepEqual(parts.map((p) => p.name).sort(), names.sort());

  for (const part of parts) {
    const seen: string[] = [];
    const prepare = (text: string) => (seen.push(text), env.DB.prepare(text));
    part.planRestore({ DB: { ...env.DB, prepare } }, [{}]);
    const saved = /\(([^)]*)\)/.exec(seen[0])![1].split(', ').sort();
    const real = await env.DB.prepare(`SELECT name FROM pragma_table_info('${part.name}')`).all<{ name: string }>();
    assert.deepEqual(saved, real.results.map((c) => c.name).sort(), part.name);
  }
});

it('people go into a new site and can log in with the same PIN', async () => {
  const { accountsBackup, requireEmptySite } = await import('../src/accounts/index.js');
  const { env, send } = await createFamily();
  const fresh = await createTestEnv();
  await requireEmptySite('one', fresh);

  const [part] = accountsBackup;
  const first = await part.read(env, 0, 3);
  assert.equal(first.rows.length, 3);
  const second = await part.read(env, first.next!, 3);
  assert.deepEqual([second.rows.length, second.next], [1, null]);
  for (let twice = 0; twice < 2; twice++) {
    await fresh.DB.batch(part.planRestore(fresh, [...first.rows, ...second.rows]));
  }
  assert.deepEqual((await part.read(fresh, 0)).rows, (await part.read(env, 0)).rows);

  await assert.rejects(requireEmptySite('one', fresh), (err: any) => err.body.code === 'SETUP_DONE');
  await assert.rejects(requireEmptySite('nope', fresh), (err: any) => err.body.code === 'BAD_SETUP_CODE');
  Object.assign(env, fresh);
  assert.equal((await send(null, 'POST /accounts/login', { accountId: 'kid1', pin: '1111', deviceId: 'new' })).status, 200);
});

it('a kid can always see when their PIN was reset, even if someone else logged in first', async () => {
  const { env, send } = await createFamily();
  assert.equal((await send('kid1', 'GET /accounts/me')).me.pinResetAt, null);
  await send('admin', 'POST /accounts/admin/people/kid1/reset-pin', { newPin: '9999' });
  const login = () => send(null, 'POST /accounts/login', { accountId: 'kid1', pin: '9999', deviceId: Math.random().toString() });
  assert.equal((await login()).pinWasReset, true);
  assert.equal((await login()).pinWasReset, false);
  const row = await env.DB.prepare("SELECT pin_reset_at FROM accounts WHERE id = 'kid1'").first<{ pin_reset_at: number }>();
  assert.ok(row!.pin_reset_at > 0);
});

it('sealed text opens only with the right secret and label', async () => {
  const text = 'Dear diary 🦊';
  const sealed = await seal('secret', 'journal:kid1:e1', text);
  assert.ok(!atob(sealed).includes('diary'));
  assert.equal(await unseal('secret', 'journal:kid1:e1', sealed), text);
  await assert.rejects(unseal('other', 'journal:kid1:e1', sealed));
  await assert.rejects(unseal('secret', 'journal:kid2:e1', sealed));
});
