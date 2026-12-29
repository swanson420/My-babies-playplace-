import assert from 'node:assert/strict';
import test from 'node:test';
import { createFamily } from '../shared/family.js';

test('a double tap makes one report and one parent notice', async () => {
  const { send } = await createFamily();

  const first = await send('kid1', 'POST /broken', {
    id: 'rep-1',
    text: 'The button stopped working.',
    screen: '/home',
  });
  assert.equal(first.status, 201);
  assert.equal(first.ok, true);
  assert.equal(first.report.id, 'rep-1');
  assert.equal(first.report.isFixed, false);

  const second = await send('kid1', 'POST /broken', {
    id: 'rep-1',
    text: 'Different text on retry',
    screen: '/other',
  });
  assert.equal(second.status, 200);
  assert.equal(second.ok, true);
  assert.equal(second.report.text, 'The button stopped working.');

  const all = await send('admin', 'GET /broken');
  assert.equal(all.status, 200);
  assert.equal(all.reports.length, 1);

  const adminNotices = await send('admin', 'GET /notices');
  assert.equal(adminNotices.status, 200);
  const brokenDots = adminNotices.notices.filter((n: { key: string }) => n.key === 'broken:rep-1');
  assert.equal(brokenDots.length, 1);
  assert.equal(brokenDots[0].kind, 'broken');
  assert.equal(brokenDots[0].feature, null);

  // Another kid reusing the same ID gets NOT_FOUND.
  const collision = await send('kid2', 'POST /broken', {
    id: 'rep-1',
    text: 'Mine',
    screen: '/home',
  });
  assert.equal(collision.status, 404);
  assert.equal(collision.code, 'NOT_FOUND');
});

test('a kid cannot read other people reports or use admin actions', async () => {
  const { send } = await createFamily();

  await send('kid1', 'POST /broken', { id: 'k1-rep-1', text: '', screen: '/games' });
  await new Promise((resolve) => setTimeout(resolve, 2));
  await send('kid1', 'POST /broken', { id: 'k1-rep-2', text: 'Second', screen: '' });
  await send('kid2', 'POST /broken', { id: 'k2-rep', text: 'Oops', screen: '/chat' });

  const kid1Mine = await send('kid1', 'GET /broken/mine');
  assert.equal(kid1Mine.status, 200);
  assert.deepEqual(
    kid1Mine.reports.map((r: { id: string }) => r.id),
    ['k1-rep-2', 'k1-rep-1']
  );

  const kid1All = await send('kid1', 'GET /broken');
  assert.equal(kid1All.status, 403);
  assert.equal(kid1All.code, 'ADMIN_ONLY');

  const kidPatch = await send('kid1', 'PATCH /broken/k2-rep', { isFixed: true });
  assert.equal(kidPatch.status, 403);
  assert.equal(kidPatch.code, 'ADMIN_ONLY');

  const kidDelete = await send('kid1', 'DELETE /broken/k2-rep');
  assert.equal(kidDelete.status, 403);
  assert.equal(kidDelete.code, 'ADMIN_ONLY');
});

test('marking a report fixed lights the right kid dot only and clears parent dot', async () => {
  const { send } = await createFamily();

  await send('kid1', 'POST /broken', { id: 'fix-1', text: 'Stuck', screen: '/board' });

  const fixedOnce = await send('admin', 'PATCH /broken/fix-1', { isFixed: true });
  assert.equal(fixedOnce.status, 200);
  assert.equal(fixedOnce.report.isFixed, true);
  assert.equal(typeof fixedOnce.report.fixedAt, 'number');

  // Marking fixed twice stays one notice.
  const fixedTwice = await send('admin', 'PATCH /broken/fix-1', { isFixed: true });
  assert.equal(fixedTwice.status, 200);
  assert.equal(fixedTwice.report.isFixed, true);

  const adminNotices = await send('admin', 'GET /notices');
  assert.equal(
    adminNotices.notices.some((n: { key: string }) => n.key === 'broken:fix-1'),
    false
  );

  const kid1Notices = await send('kid1', 'GET /notices');
  const kid1Fixed = kid1Notices.notices.filter((n: { key: string }) => n.key === 'fixed:fix-1');
  assert.equal(kid1Fixed.length, 1);
  assert.equal(kid1Fixed[0].kind, 'fixed');
  assert.equal(kid1Fixed[0].feature, null);

  const kid2Notices = await send('kid2', 'GET /notices');
  assert.equal(kid2Notices.notices.length, 0);

  // Un-fixing clears the fixed dot and does not bring back the parent dot.
  const unfixed = await send('admin', 'PATCH /broken/fix-1', { isFixed: false });
  assert.equal(unfixed.status, 200);
  assert.equal(unfixed.report.isFixed, false);
  assert.equal(unfixed.report.fixedAt, null);

  // Un-fixing twice stays idempotent.
  const unfixedTwice = await send('admin', 'PATCH /broken/fix-1', { isFixed: false });
  assert.equal(unfixedTwice.status, 200);
  assert.equal(unfixedTwice.report.isFixed, false);

  const kid1AfterUnfix = await send('kid1', 'GET /notices');
  assert.equal(
    kid1AfterUnfix.notices.some((n: { key: string }) => n.key === 'fixed:fix-1'),
    false
  );
  const adminAfterUnfix = await send('admin', 'GET /notices');
  assert.equal(
    adminAfterUnfix.notices.some((n: { key: string }) => n.key === 'broken:fix-1'),
    false
  );
});

test('parent self-reports create no notices, delete clears dots, and list puts not fixed first', async () => {
  const { send } = await createFamily();

  const selfRep = await send('admin', 'POST /broken', { id: 'adm-1', text: 'Self', screen: '/admin' });
  assert.equal(selfRep.status, 201);
  const adminNoticesAfterSelf = await send('admin', 'GET /notices');
  assert.equal(adminNoticesAfterSelf.notices.length, 0);

  await send('kid3', 'POST /broken', { id: 'del-1', text: 'Help', screen: '/home' });
  await send('admin', 'PATCH /broken/adm-1', { isFixed: true });

  const ordered = await send('admin', 'GET /broken');
  assert.equal(ordered.reports[0].id, 'del-1');
  assert.equal(ordered.reports[1].id, 'adm-1');

  const del = await send('admin', 'DELETE /broken/del-1');
  assert.equal(del.status, 200);
  assert.equal(del.ok, true);

  const adminAfterDelete = await send('admin', 'GET /notices');
  assert.equal(
    adminAfterDelete.notices.some((n: { key: string }) => n.key === 'broken:del-1'),
    false
  );

  const missingPatch = await send('admin', 'PATCH /broken/del-1', { isFixed: true });
  assert.equal(missingPatch.status, 404);
  assert.equal(missingPatch.code, 'NOT_FOUND');

  const missingDelete = await send('admin', 'DELETE /broken/del-1');
  assert.equal(missingDelete.status, 404);
  assert.equal(missingDelete.code, 'NOT_FOUND');
});

test('validates report fields, reserved IDs, unicode length, and malformed URL IDs', async () => {
  const { send } = await createFamily();

  const tooLong = await send('kid1', 'POST /broken', {
    id: 'bad-1',
    text: 'a'.repeat(501),
    screen: '/home',
  });
  assert.equal(tooLong.status, 400);
  assert.equal(tooLong.code, 'INVALID_REPORT');

  const nonStringText = await send('kid1', 'POST /broken', {
    id: 'bad-text',
    text: 123,
    screen: '/home',
  });
  assert.equal(nonStringText.status, 400);
  assert.equal(nonStringText.code, 'INVALID_REPORT');

  const badScreen = await send('kid1', 'POST /broken', {
    id: 'bad-screen',
    text: 'ok',
    screen: 's'.repeat(201),
  });
  assert.equal(badScreen.status, 400);
  assert.equal(badScreen.code, 'INVALID_REPORT');

  for (const badId of ['', 'mine', '.', '..', 'has space', 'has/slash']) {
    const res = await send('kid1', 'POST /broken', {
      id: badId,
      text: 'ok',
      screen: '/home',
    });
    assert.equal(res.status, 400, `expected 400 for id ${JSON.stringify(badId)}`);
    assert.equal(res.code, 'INVALID_REPORT');
  }

  const emojiOk = await send('kid1', 'POST /broken', {
    id: 'emoji-500',
    text: '😀'.repeat(500),
    screen: '/home',
  });
  assert.equal(emojiOk.status, 201);

  const emojiTooLong = await send('kid1', 'POST /broken', {
    id: 'emoji-501',
    text: '😀'.repeat(501),
    screen: '/home',
  });
  assert.equal(emojiTooLong.status, 400);
  assert.equal(emojiTooLong.code, 'INVALID_REPORT');

  const badPatch = await send('admin', 'PATCH /broken/missing', { isFixed: 'yes' });
  assert.equal(badPatch.status, 400);
  assert.equal(badPatch.code, 'INVALID_REPORT');

  const badUrlId = await send('admin', 'DELETE /broken/%E0%A4%A');
  assert.equal(badUrlId.status, 400);
  assert.equal(badUrlId.code, 'INVALID_ID');
});
