import assert from 'node:assert/strict';
import test from 'node:test';
import { createFamily } from '../shared/family.js';

test('kid 1 and kid 2 private chat returns NOT_FOUND to kid 3 and parent on every address', async () => {
  const { send } = await createFamily();

  const open1 = await send('kid1', 'POST /chat/with/kid2');
  const open2 = await send('kid2', 'POST /chat/with/kid1');
  assert.equal(open1.status, 200);
  assert.equal(open2.status, 200);
  assert.equal(open1.chat.id, open2.chat.id);
  const chatId = open1.chat.id;

  const sent = await send('kid1', `POST /chat/${chatId}/messages`, { id: 'dm-1', text: 'Hey!' });
  assert.equal(sent.status, 201);

  for (const outsider of ['kid3', 'admin']) {
    const list = await send(outsider, 'GET /chat');
    assert.equal(
      list.chats.some((c: { id: string }) => c.id === chatId),
      false
    );

    const routes: Array<[string, unknown?]> = [
      [`GET /chat/${chatId}/messages`],
      [`POST /chat/${chatId}/messages`, { id: `x-${outsider}`, text: 'Peek' }],
      [`DELETE /chat/${chatId}/messages/dm-1`],
      [`PUT /chat/${chatId}/messages/dm-1/reaction`, { emoji: '👀' }],
      [`POST /chat/${chatId}/read`],
    ];
    for (const [route, body] of routes) {
      const res = await send(outsider, route, body);
      assert.equal(res.status, 404, `${outsider} ${route}`);
      assert.equal(res.code, 'NOT_FOUND', `${outsider} ${route}`);
    }
  }
});

test('kid 1 deleting a message hides it for kid 1 only, including lastMessage', async () => {
  const { send } = await createFamily();

  const { chat } = await send('kid1', 'POST /chat/with/kid2');
  await send('kid1', `POST /chat/${chat.id}/messages`, { id: 'm1', text: 'First' });
  await send('kid2', `POST /chat/${chat.id}/messages`, { id: 'm2', text: 'Second' });

  const del = await send('kid1', `DELETE /chat/${chat.id}/messages/m2`);
  assert.equal(del.status, 200);
  assert.equal(del.ok, true);

  const kid1Msgs = await send('kid1', `GET /chat/${chat.id}/messages`);
  assert.deepEqual(
    kid1Msgs.messages.map((m: { id: string }) => m.id),
    ['m1']
  );

  const kid1List = await send('kid1', 'GET /chat');
  const kid1Summary = kid1List.chats.find((c: { id: string }) => c.id === chat.id);
  assert.equal(kid1Summary.lastMessage.id, 'm1');

  const kid2Msgs = await send('kid2', `GET /chat/${chat.id}/messages`);
  assert.deepEqual(
    kid2Msgs.messages.map((m: { id: string }) => m.id),
    ['m1', 'm2']
  );
});

test('?after= finds new messages and new reactions, and nothing else', async () => {
  const { send } = await createFamily();

  await send('kid1', 'POST /chat/family/messages', { id: 'f1', text: 'One' });
  await send('kid2', 'POST /chat/family/messages', { id: 'f2', text: 'Two' });

  const initial = await send('kid1', 'GET /chat/family/messages');
  const rev = initial.rev;

  const empty = await send('kid1', `GET /chat/family/messages?after=${rev}`);
  assert.equal(empty.status, 200);
  assert.equal(empty.messages.length, 0);

  // Reaction on old message f1 bumps rev and stamps f1.
  const reacted = await send('kid2', 'PUT /chat/family/messages/f1/reaction', { emoji: '👍' });
  assert.equal(reacted.status, 200);
  assert.equal(reacted.message.reactions.kid2, '👍');

  // New message f3 bumps rev and stamps f3.
  await send('kid3', 'POST /chat/family/messages', { id: 'f3', text: 'Three' });

  const diff = await send('kid1', `GET /chat/family/messages?after=${rev}`);
  assert.equal(diff.status, 200);
  assert.deepEqual(
    diff.messages.map((m: { id: string }) => m.id).sort(),
    ['f1', 'f3']
  );
  const f1 = diff.messages.find((m: { id: string }) => m.id === 'f1');
  assert.equal(f1.reactions.kid2, '👍');

  // Removing a reaction with null clears it cleanly.
  const cleared = await send('kid2', 'PUT /chat/family/messages/f1/reaction', { emoji: null });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.message.reactions.kid2, undefined);
});

test('a double tap sends one message and one notice, and read clears the dot', async () => {
  const { send } = await createFamily();

  const first = await send('kid1', 'POST /chat/family/messages', { id: 'dup-1', text: 'Hi all' });
  assert.equal(first.status, 201);

  const second = await send('kid1', 'POST /chat/family/messages', { id: 'dup-1', text: 'Retry' });
  assert.equal(second.status, 200);
  assert.equal(second.message.text, 'Hi all');
  assert.equal(second.message.rev, first.message.rev);

  const msgs = await send('kid2', 'GET /chat/family/messages');
  assert.equal(msgs.messages.length, 1);

  const kid2Notices = await send('kid2', 'GET /notices');
  const chatDots = kid2Notices.notices.filter((n: { key: string }) => n.key === 'chat:family');
  assert.equal(chatDots.length, 1);
  assert.equal(chatDots[0].kind, 'chat');
  assert.equal(chatDots[0].feature, 'chat');

  // Sender gets no dot about their own message.
  const kid1Notices = await send('kid1', 'GET /notices');
  assert.equal(
    kid1Notices.notices.some((n: { key: string }) => n.key === 'chat:family'),
    false
  );

  // Reading messages never clears the dot; only POST .../read does.
  await send('kid2', 'POST /chat/family/read');
  const afterRead = await send('kid2', 'GET /notices');
  assert.equal(
    afterRead.notices.some((n: { key: string }) => n.key === 'chat:family'),
    false
  );
});

test('with Chat off a kid is refused everywhere and old messages remain when turned back on', async () => {
  const { send } = await createFamily();

  await send('kid1', 'POST /chat/family/messages', { id: 'keep-1', text: 'Still here' });
  await send('admin', 'PUT /switches/kid1/chat', { isOn: false });

  const offRoutes: Array<[string, unknown?]> = [
    ['GET /chat'],
    ['POST /chat/with/kid2'],
    ['GET /chat/family/messages'],
    ['POST /chat/family/messages', { id: 'blocked', text: 'Nope' }],
    ['DELETE /chat/family/messages/keep-1'],
    ['PUT /chat/family/messages/keep-1/reaction', { emoji: '🔥' }],
    ['POST /chat/family/read'],
  ];
  for (const [route, body] of offRoutes) {
    const res = await send('kid1', route, body);
    assert.equal(res.status, 403, route);
    assert.equal(res.code, 'FEATURE_OFF', route);
  }

  // Another kid cannot start a private chat with kid1 while kid1 has Chat off.
  const cannot = await send('kid2', 'POST /chat/with/kid1');
  assert.equal(cannot.status, 409);
  assert.equal(cannot.code, 'CANNOT_CHAT');

  await send('admin', 'PUT /switches/kid1/chat', { isOn: true });
  const after = await send('kid1', 'GET /chat/family/messages');
  assert.equal(after.status, 200);
  assert.deepEqual(
    after.messages.map((m: { id: string }) => m.id),
    ['keep-1']
  );
});

test('validates cursors, self-chat, dot-segment IDs, blank messages, reactions, and URL encoding', async () => {
  const { send } = await createFamily();

  await send('kid1', 'POST /chat/family/messages', { id: 'p1', text: 'First' });
  await send('kid1', 'POST /chat/family/messages', { id: 'p2', text: 'Second' });

  const beforePage = await send('kid1', 'GET /chat/family/messages?before=p2');
  assert.equal(beforePage.status, 200);
  assert.deepEqual(
    beforePage.messages.map((m: { id: string }) => m.id),
    ['p1']
  );

  const bothParams = await send('kid1', 'GET /chat/family/messages?after=0&before=p2');
  assert.equal(bothParams.status, 400);
  assert.equal(bothParams.code, 'INVALID_MESSAGE');

  const selfChat = await send('kid1', 'POST /chat/with/kid1');
  assert.equal(selfChat.status, 409);
  assert.equal(selfChat.code, 'CANNOT_CHAT');

  for (const badId of ['', '.', '..', 'has space', 'has/slash']) {
    const res = await send('kid1', 'POST /chat/family/messages', { id: badId, text: 'ok' });
    assert.equal(res.status, 400, `expected 400 for id ${JSON.stringify(badId)}`);
    assert.equal(res.code, 'INVALID_MESSAGE');
  }

  const blankText = await send('kid1', 'POST /chat/family/messages', { id: 'blank-1', text: '   ' });
  assert.equal(blankText.status, 400);
  assert.equal(blankText.code, 'INVALID_MESSAGE');

  const badReaction = await send('kid1', 'PUT /chat/family/messages/p1/reaction', {
    emoji: 'bad emoji',
  });
  assert.equal(badReaction.status, 400);
  assert.equal(badReaction.code, 'INVALID_REACTION');

  const badUrlId = await send('kid1', 'POST /chat/%E0%A4%A/read');
  assert.equal(badUrlId.status, 400);
  assert.equal(badUrlId.code, 'INVALID_ID');
});
