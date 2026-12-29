import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFamily } from '../shared/family.js';

describe('journals', () => {
  it('stores only sealed content with no plaintext text or mood in the table', async () => {
    const { env, send } = await createFamily();

    const save = await send('kid1', 'PUT /journals/e1', {
      text: 'Super secret diary text',
      mood: '😊',
      basedOn: null,
    });
    assert.equal(save.status, 200);

    const row = await env.DB.prepare('SELECT sealed_content FROM journal_entries WHERE id = ?')
      .bind('e1')
      .first<{ sealed_content: string }>();
    assert.notEqual(row, null);
    assert.ok(!(row!.sealed_content).includes('Super secret diary text'));
    assert.ok(!(row!.sealed_content).includes('😊'));
  });

  it('gives parent and other kids NOT_FOUND for reading, changing, and deleting', async () => {
    const { send } = await createFamily();

    await send('kid1', 'PUT /journals/e-priv', {
      text: 'Only mine',
      mood: '✨',
      basedOn: null,
    });

    for (const other of ['kid2', 'admin']) {
      assert.deepEqual((await send(other, 'GET /journals')).entries, []);
      assert.equal((await send(other, 'PUT /journals/e-priv', { text: 'Overwritten', basedOn: null })).status, 404);
      assert.equal((await send(other, 'DELETE /journals/e-priv')).status, 404);
    }
  });

  it('keeps entries readable and sets pinResetAt after a PIN reset', async () => {
    const { env, send } = await createFamily();

    await send('kid1', 'PUT /journals/e-reset', {
      text: 'Still here after reset',
      mood: '👍',
      basedOn: null,
    });

    assert.equal((await send('admin', 'POST /accounts/admin/people/kid1/reset-pin', { newPin: '9999' })).status, 200);

    const relogin = await send(null, 'POST /accounts/login', {
      accountId: 'kid1',
      pin: '9999',
      deviceId: 'new-phone',
    });
    assert.equal(relogin.status, 200);

    const { default: worker } = await import('../../src/worker.js');
    const listRes = await worker.fetch(
      new Request('https://x/journals', {
        headers: { authorization: `Bearer ${relogin.token}` },
      }),
      env
    );
    const body = (await listRes.json()) as {
      entries: Array<{ id: string; text: string }>;
      pinResetAt: number | null;
    };
    assert.equal(listRes.status, 200);
    assert.notEqual(body.pinResetAt, null);
    assert.equal(body.entries.some((e) => e.id === 'e-reset' && e.text === 'Still here after reset'), true);
  });

  it('returns CHANGED_ELSEWHERE when two phones edit the same entry', async () => {
    const { send } = await createFamily();

    const first = await send('kid1', 'PUT /journals/e-sync', {
      text: 'Version 1',
      basedOn: null,
    });
    assert.equal(first.status, 200);
    const t0 = first.entry.updatedAt;

    const second = await send('kid1', 'PUT /journals/e-sync', {
      text: 'Phone A edit',
      basedOn: t0,
    });
    assert.equal(second.status, 200);

    const conflict = await send('kid1', 'PUT /journals/e-sync', {
      text: 'Phone B stale edit',
      basedOn: t0,
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.code, 'CHANGED_ELSEWHERE');
  });

  it('answers a repeat with ok, keeps the order, and still sends the rest when one will not open', async () => {
    const { env, send } = await createFamily();
    const first = { text: 'One\nTwo', mood: '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', basedOn: null };
    const a = await send('kid1', 'PUT /journals/a', first);
    assert.equal(a.status, 200);
    assert.equal((await send('kid1', 'PUT /journals/a', first)).entry.updatedAt, a.entry.updatedAt);
    await env.DB.prepare('UPDATE journal_entries SET created_at = created_at - 1000').run();
    await send('kid1', 'PUT /journals/b', { text: 'Later', basedOn: null });
    const edit = await send('kid1', 'PUT /journals/a', { text: 'Fixed', basedOn: a.entry.updatedAt });
    assert.ok(edit.entry.updatedAt > a.entry.updatedAt);
    assert.deepEqual((await send('kid1', 'GET /journals')).entries.map((e: any) => e.id), ['b', 'a']);

    // Moved to another person, it must not open.
    await env.DB.prepare("UPDATE journal_entries SET account_id = 'kid2' WHERE id = 'a'").run();
    await send('kid2', 'PUT /journals/c', { text: 'Mine', basedOn: null });
    const logged: string[] = [];
    const real = console.error;
    console.error = (line: string) => void logged.push(line);
    const { entries } = await send('kid2', 'GET /journals');
    console.error = real;
    assert.deepEqual(entries.map((e: any) => [e.id, e.text, e.cannotOpen]), [['c', 'Mine', undefined], ['a', undefined, true]]);
    assert.equal(logged.length, 1);
    assert.ok(logged[0].includes('id=a') && !logged[0].includes('Fixed'));
  });
});
