import { it } from 'node:test';
import assert from 'node:assert/strict';
import { all, barrier, createFamily, justBeforeSave, sorted } from './kit.js';
const send1 = (f: any, who: string, extra = {}) =>
  f.send(who, 'POST /broken', { id: 'r1', text: 'music stuck', screen: 'music', ...extra });

it("BROKEN 1: reading, closing or faking somebody's report", async () => {
  const f = await createFamily();
  const r = await send1(f, 'kid1', { reporterId: 'kid2', isFixed: true });
  assert.deepEqual([r.status, r.report.reporterId, r.report.isFixed], [201, 'kid1', false]);
  assert.equal((await f.send('kid1', 'GET /broken/mine')).reports.length, 1);
  assert.deepEqual((await f.send('kid2', 'GET /broken/mine')).reports, []);
  for (const who of ['kid1', 'kid2'])
    for (const [route, body] of [
      ['GET /broken'],
      ['PATCH /broken/r1', { isFixed: true }],
      ['DELETE /broken/r1'],
    ] as Array<[string, unknown?]>)
      assert.equal((await f.send(who, route, body)).status, 403, `${who} ${route}`);
  const list = (await f.send('admin', 'GET /broken')).reports;
  assert.deepEqual([list.length, list[0].isFixed, list[0].reporterId], [1, false, 'kid1']);
});

it('BROKEN 2: mashing send, and stealing the id', async () => {
  const f = await createFamily();
  const done = barrier(f, 4);
  assert.deepEqual(sorted(await Promise.all([1, 2, 3, 4].map(() => send1(f, 'kid1')))), [200, 200, 200, 201]);
  done();
  assert.equal((await send1(f, 'kid2', { text: 'hijack' })).status, 404);
  const list = (await f.send('admin', 'GET /broken')).reports;
  assert.deepEqual([list.length, list[0].text], [1, 'music stuck']);
  assert.equal((await f.send('admin', 'GET /notices')).dots.other, 1);
});

it("BROKEN 3: marking it fixed right as it's deleted", async () => {
  const f = await createFamily();
  assert.equal((await send1(f, 'kid1')).status, 201);
  const done = barrier(f, 2);
  assert.deepEqual(
    sorted(await Promise.all([1, 2].map(() => f.send('admin', 'PATCH /broken/r1', { isFixed: true })))),
    [200, 200]
  );
  done();
  assert.equal((await f.send('kid1', 'GET /notices')).dots.other, 1);
  assert.equal((await f.send('admin', 'PATCH /broken/r1', { isFixed: false })).status, 200);
  assert.equal((await f.send('kid1', 'GET /notices')).dots.other, 0);
  const ran = justBeforeSave(f, async () => assert.equal((await f.send('admin', 'DELETE /broken/r1')).status, 200));
  assert.equal((await f.send('admin', 'PATCH /broken/r1', { isFixed: true })).status, 404);
  ran();
  assert.equal((await all(f, 'SELECT * FROM broken_reports')).length, 0);
  assert.equal((await f.send('kid1', 'GET /notices')).dots.other, 0, 'kid got a dot for a report that is gone');
});
