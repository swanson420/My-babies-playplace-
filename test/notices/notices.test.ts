import assert from 'node:assert/strict';
import { it } from 'node:test';
import { noticesBackup, planForgetNotice, planNotice, planReadNotice } from '../../src/notices/index.js';
import type { PlanNoticeInput } from '../../src/notices/index.js';
import { createFamily } from '../shared/family.js';

async function start() {
  const family = await createFamily();
  const light = (input: PlanNoticeInput) => family.env.DB.batch(planNotice(family.env, input).statements);
  return { ...family, light };
}

const keys = (reply: Record<string, any>) => reply.notices.map((n: { key: string }) => n.key).sort();

it('the same key twice is one dot, with the newest kind, feature, and time', async () => {
  const { env, send, light } = await start();
  await light({ to: ['kid1', 'kid1'], kind: 'chat', feature: 'chat', key: 'a:1' });
  await env.DB.prepare('UPDATE notices SET created_at = 5').run();
  await light({ to: ['kid1'], kind: 'note', feature: null, key: 'a:1' });

  const { notices, dots } = await send('kid1', 'GET /notices');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].kind, 'note');
  assert.equal(notices[0].feature, null);
  assert.ok(notices[0].createdAt > 5);
  assert.deepEqual([dots.chat, dots.other], [0, 1]);
});

it("one person clearing theirs leaves everyone else's", async () => {
  const { send, light } = await start();
  await light({ to: ['kid1', 'kid2'], kind: 'board', feature: 'board', key: 'board:1' });
  await light({ to: ['kid1', 'kid2'], kind: 'chat', feature: 'chat', key: 'chat:1' });

  assert.equal((await send('kid1', 'POST /notices/read', { key: ' board:1 ' })).status, 200);
  assert.deepEqual(keys(await send('kid1', 'GET /notices')), ['chat:1']);
  assert.equal((await send('kid1', 'POST /notices/read', { feature: 'chat' })).status, 200);
  assert.deepEqual(keys(await send('kid1', 'GET /notices')), []);
  assert.deepEqual(keys(await send('kid2', 'GET /notices')), ['board:1', 'chat:1']);
});

it('turning a feature off hides its dots, and turning it on brings them back', async () => {
  const { send, light } = await start();
  await light({ to: ['kid1'], kind: 'chat', feature: 'chat', key: 'chat:1' });
  await light({ to: ['kid1'], kind: 'fixed', feature: null, key: 'broken:1' });

  await send('admin', 'PUT /switches/kid1/chat', { isOn: false });
  const off = await send('kid1', 'GET /notices');
  assert.deepEqual(keys(off), ['broken:1']);
  assert.deepEqual([off.dots.chat, off.dots.other], [0, 1]);

  await send('admin', 'PUT /switches/kid1/chat', { isOn: true });
  const on = await send('kid1', 'GET /notices');
  assert.deepEqual(keys(on), ['broken:1', 'chat:1']);
  assert.deepEqual([on.dots.chat, on.dots.other], [1, 1]);
});

it("if the batch it's in fails, no dot appears", async () => {
  const { env, send } = await start();
  const { statements } = planNotice(env, { to: ['kid1'], kind: 'turn', feature: 'games', key: 'game:9' });
  const breaks = env.DB.prepare(
    "INSERT INTO feature_switches (account_id, feature, is_on, updated_at) VALUES ('kid1', 'chat', 7, 0)"
  );
  await assert.rejects(env.DB.batch([...statements, breaks]));
  assert.deepEqual(keys(await send('kid1', 'GET /notices')), []);
});

it('shows the 50 newest, counts all of them, and never writes', async () => {
  const { env, send, light } = await start();
  for (let i = 0; i < 55; i++) {
    await light({ to: ['kid1'], kind: 'turn', feature: 'games', key: `game:${i}` });
    await env.DB.prepare('UPDATE notices SET created_at = ? WHERE key = ?').bind(1000 + i, `game:${i}`).run();
  }
  const ran: string[] = [];
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (text: string) => (ran.push(text), prepare(text));
  const { notices, dots } = await send('kid1', 'GET /notices');

  assert.equal(notices.length, 50);
  assert.equal(notices[0].key, 'game:54');
  assert.equal(dots.games, 55);
  assert.ok(ran.length > 0);
  // Accounts keeps track of when someone was last here, and does that at most every few minutes.
  for (const text of ran) assert.doesNotMatch(text, /(INSERT|UPDATE|DELETE)[\s\S]*notices/i);
});

it('planForgetNotice puts it out for everyone, and planReadNotice for one', async () => {
  const { env, send, light } = await start();
  await light({ to: ['kid1', 'kid2'], kind: 'chat', feature: 'chat', key: 'chat:1' });
  await light({ to: ['kid1', 'kid2'], kind: 'chat', feature: 'chat', key: 'chat:2' });
  await env.DB.batch([
    ...planForgetNotice(env, 'chat:1').statements,
    ...planReadNotice(env, 'kid1', 'chat:2').statements,
  ]);
  assert.deepEqual(keys(await send('kid1', 'GET /notices')), []);
  assert.deepEqual(keys(await send('kid2', 'GET /notices')), ['chat:2']);
});

it('nobody to tell, or nothing to point at, gives no statements', async () => {
  const { env } = await start();
  assert.equal(planNotice(env, { to: [], kind: 'chat', feature: 'chat', key: 'chat:1' }).statements.length, 0);
  assert.equal(planNotice(env, { to: ['kid1'], kind: 'chat', feature: 'chat', key: '  ' }).statements.length, 0);
  assert.equal(planReadNotice(env, 'kid1', '').statements.length, 0);
  assert.equal(planForgetNotice(env, '').statements.length, 0);
});

it('answers clearly when something is wrong', async () => {
  const { send } = await start();
  assert.equal((await send('kid1', 'POST /notices/read', { key: 'already gone' })).ok, true);
  for (const body of [{}, { key: 'a', feature: 'chat' }, { key: ' ' }, { key: 5 }, { feature: 'nope' }, { feature: null }]) {
    const reply = await send('kid1', 'POST /notices/read', body);
    assert.deepEqual([reply.status, reply.code], [400, 'INVALID_NOTICE'], JSON.stringify(body));
  }
  assert.equal((await send('kid1', 'POST /notices/read', null)).code, 'INVALID_JSON');
  assert.equal((await send(null, 'GET /notices')).code, 'NOT_LOGGED_IN');
  assert.equal((await send(null, 'POST /notices/read', { key: 'a' })).code, 'NOT_LOGGED_IN');
  assert.equal((await send('kid1', 'GET /notices/nope')).code, 'NOT_FOUND');
});

it('goes into a backup and comes back out', async () => {
  const { env, send, light } = await start();
  await light({ to: ['kid1'], kind: 'fixed', feature: null, key: 'broken:1' });
  const { rows } = await noticesBackup[0].read(env, 0);
  await send('kid1', 'POST /notices/read', { key: 'broken:1' });
  for (let twice = 0; twice < 2; twice++) await env.DB.batch(noticesBackup[0].planRestore(env, rows));
  assert.deepEqual(keys(await send('kid1', 'GET /notices')), ['broken:1']);
});
