import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppError } from '../../src/shared/http.js';
import { listFeatures, requireFeature, whoHasFeature } from '../../src/switches/index.js';
import { createFamily } from '../shared/family.js';

const ALL_ON = {
  chat: true,
  board: true,
  games: true,
  arcade: true,
  music: true,
  drawings: true,
  rooms: true,
  journals: true,
};

function requestAs(token: string, path: string): Request {
  return new Request(`https://x${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
}

async function loginToken(send: Awaited<ReturnType<typeof createFamily>>['send'], accountId: string, pin: string) {
  const res = await send(null, 'POST /accounts/login', {
    accountId,
    pin,
    deviceId: `${accountId}-switch-test`,
  });
  return res.token as string;
}

test('a new kid has everything on', async () => {
  const { send } = await createFamily();

  const me = await send('kid1', 'GET /switches/me');
  assert.equal(me.status, 200);
  assert.equal(me.ok, true);
  assert.deepEqual(me.features, ALL_ON);

  const list = await send('admin', 'GET /switches');
  assert.equal(list.status, 200);
  assert.equal(list.ok, true);
  assert.equal(list.people.length, 3);
  for (const person of list.people) {
    assert.deepEqual(person.features, ALL_ON);
  }
});

test('the parent always has everything on for GET /switches/me', async () => {
  const { send } = await createFamily();

  const me = await send('admin', 'GET /switches/me');
  assert.equal(me.status, 200);
  assert.equal(me.ok, true);
  assert.deepEqual(me.features, ALL_ON);
});

test('turning Chat off for Kid 1 changes nothing for Kid 2', async () => {
  const { env, send } = await createFamily();

  const off = await send('admin', 'PUT /switches/kid1/chat', { isOn: false });
  assert.equal(off.status, 200);
  assert.equal(off.ok, true);
  assert.deepEqual(off.features, { ...ALL_ON, chat: false });

  const kid2Me = await send('kid2', 'GET /switches/me');
  assert.equal(kid2Me.status, 200);
  assert.equal(kid2Me.features.chat, true);

  const kid1Token = await loginToken(send, 'kid1', '1111');
  const kid2Token = await loginToken(send, 'kid2', '2222');
  const adminToken = await loginToken(send, 'admin', '1234');

  await assert.rejects(
    () => requireFeature(requestAs(kid1Token, '/chat/messages'), env, 'chat'),
    (err: unknown) =>
      err instanceof AppError && err.status === 403 && err.body.code === 'FEATURE_OFF'
  );

  const kid2Who = await requireFeature(requestAs(kid2Token, '/chat/messages'), env, 'chat');
  assert.equal(kid2Who.id, 'kid2');

  const adminWho = await requireFeature(requestAs(adminToken, '/chat/messages'), env, 'chat');
  assert.equal(adminWho.id, 'admin');
});

test('it works again when turned back on', async () => {
  const { env, send } = await createFamily();

  await send('admin', 'PUT /switches/kid1/chat', { isOn: false });
  const backOn = await send('admin', 'PUT /switches/kid1/chat', { isOn: true });
  assert.equal(backOn.status, 200);
  assert.equal(backOn.ok, true);
  assert.deepEqual(backOn.features, ALL_ON);

  const kid1Me = await send('kid1', 'GET /switches/me');
  assert.equal(kid1Me.status, 200);
  assert.equal(kid1Me.features.chat, true);

  const kid1Token = await loginToken(send, 'kid1', '1111');
  const who = await requireFeature(requestAs(kid1Token, '/chat/messages'), env, 'chat');
  assert.equal(who.id, 'kid1');
});

test("a kid can't change a switch, not even their own", async () => {
  const { send } = await createFamily();

  const attempt = await send('kid1', 'PUT /switches/kid1/chat', { isOn: false });
  assert.equal(attempt.status, 403);
  assert.equal(attempt.ok, false);
  assert.equal(attempt.code, 'ADMIN_ONLY');

  const kid1Me = await send('kid1', 'GET /switches/me');
  assert.equal(kid1Me.status, 200);
  assert.equal(kid1Me.features.chat, true);
});

test("a kid can't list everyone's switches", async () => {
  const { send } = await createFamily();

  const attempt = await send('kid1', 'GET /switches');
  assert.equal(attempt.status, 403);
  assert.equal(attempt.ok, false);
  assert.equal(attempt.code, 'ADMIN_ONLY');
});

test('whoHasFeature leaves out people who are turned off', async () => {
  const { env, send } = await createFamily();

  await send('admin', 'PUT /switches/kid1/chat', { isOn: false });
  await send('admin', 'POST /accounts/admin/people/kid2/active', { isActive: false });

  const ids = await whoHasFeature(env, 'chat');
  assert.ok(ids.includes('admin'));
  assert.ok(ids.includes('kid3'));
  assert.ok(!ids.includes('kid1'));
  assert.ok(!ids.includes('kid2'));
});

test('checks ACCOUNT_OFF before FEATURE_OFF and returns documented error codes', async () => {
  const { env, send } = await createFamily();
  const kid2Token = await loginToken(send, 'kid2', '2222');

  await send('admin', 'PUT /switches/kid2/chat', { isOn: false });
  await send('admin', 'POST /accounts/admin/people/kid2/active', { isActive: false });

  await assert.rejects(
    () => requireFeature(requestAs(kid2Token, '/chat/messages'), env, 'chat'),
    (err: unknown) =>
      err instanceof AppError && err.status === 403 && err.body.code === 'ACCOUNT_OFF'
  );

  const unknownFeature = await send('admin', 'PUT /switches/kid1/teleport', { isOn: false });
  assert.equal(unknownFeature.status, 400);
  assert.equal(unknownFeature.ok, false);
  assert.equal(unknownFeature.code, 'UNKNOWN_FEATURE');

  const invalidSwitch = await send('admin', 'PUT /switches/kid1/chat', { isOn: 'no' });
  assert.equal(invalidSwitch.status, 400);
  assert.equal(invalidSwitch.ok, false);
  assert.equal(invalidSwitch.code, 'INVALID_SWITCH');

  const adminSwitch = await send('admin', 'PUT /switches/admin/chat', { isOn: false });
  assert.equal(adminSwitch.status, 400);
  assert.equal(adminSwitch.ok, false);
  assert.equal(adminSwitch.code, 'CANNOT_SWITCH_ADMIN');

  const missingPerson = await send('admin', 'PUT /switches/nobody/chat', { isOn: false });
  assert.equal(missingPerson.status, 404);
  assert.equal(missingPerson.ok, false);
  assert.equal(missingPerson.code, 'NOT_FOUND');

  const unknownRoute = await send('admin', 'GET /switches/nope/extra');
  assert.equal(unknownRoute.status, 404);
  assert.equal(unknownRoute.ok, false);
  assert.equal(unknownRoute.code, 'NOT_FOUND');
});

test('admin remains enabled even with a poisoned is_on = 0 row in D1', async () => {
  const { env, send } = await createFamily();
  const adminToken = await loginToken(send, 'admin', '1234');

  await env.DB.prepare(
    'INSERT INTO feature_switches (account_id, feature, is_on, updated_at) VALUES (?, ?, ?, ?)'
  )
    .bind('admin', 'chat', 0, Date.now())
    .run();

  const me = await send('admin', 'GET /switches/me');
  assert.equal(me.status, 200);
  assert.equal(me.ok, true);
  assert.deepEqual(me.features, ALL_ON);

  const features = await listFeatures(env, 'admin');
  assert.deepEqual(features, ALL_ON);

  const who = await requireFeature(requestAs(adminToken, '/chat/messages'), env, 'chat');
  assert.equal(who.id, 'admin');

  const ids = await whoHasFeature(env, 'chat');
  assert.ok(ids.includes('admin'));
});

test('rejects malformed percent-encoding with 400 INVALID_ID', async () => {
  const { send } = await createFamily();

  const badAccount = await send('admin', 'PUT /switches/%E0%A4%A/chat', { isOn: false });
  assert.equal(badAccount.status, 400);
  assert.equal(badAccount.ok, false);
  assert.equal(badAccount.code, 'INVALID_ID');

  const badFeature = await send('admin', 'PUT /switches/kid1/%ZZ', { isOn: false });
  assert.equal(badFeature.status, 400);
  assert.equal(badFeature.ok, false);
  assert.equal(badFeature.code, 'INVALID_ID');
});

test('PUT checks ADMIN_ONLY before validating params or body', async () => {
  const { send } = await createFamily();

  const attempt = await send('kid1', 'PUT /switches/nobody/teleport', { isOn: 'bad' });
  assert.equal(attempt.status, 403);
  assert.equal(attempt.ok, false);
  assert.equal(attempt.code, 'ADMIN_ONLY');
});

test('rejects null JSON body with 400 INVALID_JSON and empty path segments with 404 NOT_FOUND', async () => {
  const { send } = await createFamily();

  const nullBody = await send('admin', 'PUT /switches/kid1/chat', null);
  assert.equal(nullBody.status, 400);
  assert.equal(nullBody.ok, false);
  assert.equal(nullBody.code, 'INVALID_JSON');

  const doubleSlashMe = await send('kid1', 'GET /switches//me');
  assert.equal(doubleSlashMe.status, 404);
  assert.equal(doubleSlashMe.ok, false);
  assert.equal(doubleSlashMe.code, 'NOT_FOUND');

  const doubleSlashPut = await send('admin', 'PUT /switches/kid1//chat', { isOn: false });
  assert.equal(doubleSlashPut.status, 404);
  assert.equal(doubleSlashPut.ok, false);
  assert.equal(doubleSlashPut.code, 'NOT_FOUND');
});
