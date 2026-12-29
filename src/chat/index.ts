import { listPeople } from '../accounts/index.js';
import { planNotice, planReadNotice } from '../notices/index.js';
import type { NoticesEnv } from '../notices/index.js';
import type { D1PreparedStatement } from '../shared/db.js';
import { AppError, json, readJson, safeDecode, serve } from '../shared/http.js';
import { listFeatures, requireFeature, whoHasFeature } from '../switches/index.js';

export { chatBackup } from './backup.js';

export interface ChatEnv extends NoticesEnv {}

interface ChatRow {
  id: string;
  member_a: string | null;
  member_b: string | null;
  rev: number;
  created_at: number;
}

interface MessageRow {
  id: string;
  chat_id: string;
  sender_id: string;
  text: string;
  created_at: number;
  rev: number;
}

interface ReactionRow {
  message_id: string;
  account_id: string;
  emoji: string;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  text: string;
  createdAt: number;
  rev: number;
  reactions: Record<string, string>;
}

export interface ChatSummary {
  id: string;
  with: string | null;
  lastMessage: ChatMessage | null;
}

const FAMILY_CHAT_ID = 'family';
const PAGE_SIZE = 50;
const MAX_ID_LENGTH = 128;
const MAX_TEXT_LENGTH = 1000;
const MAX_EMOJI_LENGTH = 32;
const D1_PARAM_CHUNK = 90;
const RESERVED_IDS = new Set(['.', '..']);

function chatNoticeKey(chatId: string): string {
  return `chat:${chatId}`;
}

function notFound(): AppError {
  return new AppError(404, 'NOT_FOUND', 'We could not find that chat.');
}

function invalidMessage(message: string): AppError {
  return new AppError(400, 'INVALID_MESSAGE', message);
}

function invalidReaction(message: string): AppError {
  return new AppError(400, 'INVALID_REACTION', message);
}

function cannotChat(message: string): AppError {
  return new AppError(409, 'CANNOT_CHAT', message);
}

function charLength(value: string): number {
  return Array.from(value).length;
}

function isValidId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_ID_LENGTH &&
    value.trim() === value &&
    !RESERVED_IDS.has(value) &&
    !/[\s/?#\\\u0000-\u001f\u007f]/.test(value)
  );
}

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed|PRIMARY KEY/i.test(err.message);
}

function otherMember(chat: ChatRow, meId: string): string | null {
  if (chat.id === FAMILY_CHAT_ID) return null;
  return chat.member_a === meId ? chat.member_b : chat.member_a;
}

async function privateChatId(memberA: string, memberB: string): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([memberA, memberB]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(digest)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `dm_${hex}`;
}

async function requireChatAccess(env: ChatEnv, chatId: string, accountId: string): Promise<ChatRow> {
  const chat = await env.DB.prepare(
    'SELECT id, member_a, member_b, rev, created_at FROM chats WHERE id = ?'
  )
    .bind(chatId)
    .first<ChatRow>();
  if (!chat) throw notFound();
  if (chat.id !== FAMILY_CHAT_ID && chat.member_a !== accountId && chat.member_b !== accountId) {
    throw notFound();
  }
  return chat;
}

async function loadReactions(
  env: ChatEnv,
  messageIds: string[]
): Promise<Map<string, Record<string, string>>> {
  const map = new Map<string, Record<string, string>>();
  if (messageIds.length === 0) return map;

  for (let i = 0; i < messageIds.length; i += D1_PARAM_CHUNK) {
    const chunk = messageIds.slice(i, i + D1_PARAM_CHUNK);
    const placeholders = chunk.map(() => '?').join(', ');
    const { results } = await env.DB.prepare(
      `SELECT message_id, account_id, emoji FROM chat_reactions WHERE message_id IN (${placeholders})`
    )
      .bind(...chunk)
      .all<ReactionRow>();

    for (const row of results) {
      let byPerson = map.get(row.message_id);
      if (!byPerson) {
        byPerson = {};
        map.set(row.message_id, byPerson);
      }
      byPerson[row.account_id] = row.emoji;
    }
  }
  return map;
}

function toMessage(row: MessageRow, reactions: Record<string, string>): ChatMessage {
  return {
    id: row.id,
    chatId: row.chat_id,
    senderId: row.sender_id,
    text: row.text,
    createdAt: row.created_at,
    rev: row.rev,
    reactions,
  };
}

async function getMessageWithReactions(
  env: ChatEnv,
  chatId: string,
  messageId: string
): Promise<ChatMessage | null> {
  const row = await env.DB.prepare(
    'SELECT id, chat_id, sender_id, text, created_at, rev FROM chat_messages ' +
      'WHERE id = ? AND chat_id = ?'
  )
    .bind(messageId, chatId)
    .first<MessageRow>();
  if (!row) return null;
  const reactions = await loadReactions(env, [row.id]);
  return toMessage(row, reactions.get(row.id) ?? {});
}

async function getLastVisibleMessage(
  env: ChatEnv,
  chatId: string,
  accountId: string
): Promise<MessageRow | null> {
  return env.DB.prepare(
    'SELECT m.id, m.chat_id, m.sender_id, m.text, m.created_at, m.rev ' +
      'FROM chat_messages m ' +
      'WHERE m.chat_id = ? AND NOT EXISTS (' +
      '  SELECT 1 FROM chat_deletions d WHERE d.message_id = m.id AND d.account_id = ?' +
      ') ' +
      'ORDER BY m.created_at DESC, m.id DESC LIMIT 1'
  )
    .bind(chatId, accountId)
    .first<MessageRow>();
}

async function handleListChats(request: Request, env: ChatEnv): Promise<Response> {
  const who = await requireFeature(request, env, 'chat');
  const { results: chats } = await env.DB.prepare(
    'SELECT id, member_a, member_b, rev, created_at FROM chats ' +
      'WHERE id = ? OR member_a = ? OR member_b = ? ' +
      'ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, created_at DESC'
  )
    .bind(FAMILY_CHAT_ID, who.id, who.id, FAMILY_CHAT_ID)
    .all<ChatRow>();

  const lastRows: (MessageRow | null)[] = [];
  for (const chat of chats) {
    lastRows.push(await getLastVisibleMessage(env, chat.id, who.id));
  }
  const msgIds = lastRows.filter((m): m is MessageRow => m !== null).map((m) => m.id);
  const reactions = await loadReactions(env, msgIds);

  const summaries: ChatSummary[] = chats.map((chat, i) => {
    const last = lastRows[i];
    return {
      id: chat.id,
      with: otherMember(chat, who.id),
      lastMessage: last ? toMessage(last, reactions.get(last.id) ?? {}) : null,
    };
  });

  return json({ ok: true, chats: summaries });
}

async function assertCanChatWith(env: ChatEnv, targetId: string, meId: string): Promise<void> {
  if (targetId === meId) {
    throw cannotChat('You cannot start a private chat with yourself.');
  }
  const people = await listPeople(env);
  const person = people.find((p) => p.id === targetId);
  if (!person) {
    throw notFound();
  }
  if (!person.isActive) {
    throw cannotChat('That person is paused right now.');
  }
  const features = await listFeatures(env, targetId);
  if (!features.chat) {
    throw cannotChat('That person does not have Chat turned on right now.');
  }
}

async function handleOpenPrivateChat(
  request: Request,
  env: ChatEnv,
  targetId: string
): Promise<Response> {
  const who = await requireFeature(request, env, 'chat');
  await assertCanChatWith(env, targetId, who.id);

  const [memberA, memberB] = [who.id, targetId].sort();
  const id = await privateChatId(memberA, memberB);
  const now = Date.now();

  await env.DB.prepare(
    'INSERT INTO chats (id, member_a, member_b, rev, created_at) ' +
      'VALUES (?, ?, ?, 0, ?) ' +
      'ON CONFLICT (member_a, member_b) DO NOTHING'
  )
    .bind(id, memberA, memberB, now)
    .run();

  const chat = await env.DB.prepare(
    'SELECT id, member_a, member_b, rev, created_at FROM chats WHERE member_a = ? AND member_b = ?'
  )
    .bind(memberA, memberB)
    .first<ChatRow>();
  if (!chat) throw notFound();

  const last = await getLastVisibleMessage(env, chat.id, who.id);
  const reactions = last
    ? await loadReactions(env, [last.id])
    : new Map<string, Record<string, string>>();

  return json({
    ok: true,
    chat: {
      id: chat.id,
      with: targetId,
      lastMessage: last ? toMessage(last, reactions.get(last.id) ?? {}) : null,
    },
  });
}

async function handleListMessages(
  request: Request,
  env: ChatEnv,
  chatId: string
): Promise<Response> {
  const who = await requireFeature(request, env, 'chat');
  const chat = await requireChatAccess(env, chatId, who.id);

  const url = new URL(request.url);
  const afterParam = url.searchParams.get('after');
  const beforeParam = url.searchParams.get('before');

  if (afterParam !== null && beforeParam !== null) {
    throw invalidMessage('Use either after or before, not both.');
  }

  let rows: MessageRow[];

  if (afterParam !== null) {
    const afterRev = Number(afterParam);
    if (!/^\d+$/.test(afterParam) || !Number.isSafeInteger(afterRev)) {
      throw invalidMessage('That after number is not valid.');
    }
    const { results } = await env.DB.prepare(
      'SELECT m.id, m.chat_id, m.sender_id, m.text, m.created_at, m.rev ' +
        'FROM chat_messages m ' +
        'WHERE m.chat_id = ? AND m.rev > ? AND NOT EXISTS (' +
        '  SELECT 1 FROM chat_deletions d WHERE d.message_id = m.id AND d.account_id = ?' +
        ') ' +
        'ORDER BY m.created_at ASC, m.id ASC'
    )
      .bind(chatId, afterRev, who.id)
      .all<MessageRow>();
    rows = results;
  } else if (beforeParam !== null) {
    if (/^\d+$/.test(beforeParam)) {
      const beforeMs = Number(beforeParam);
      if (!Number.isSafeInteger(beforeMs)) {
        throw invalidMessage('That before number is not valid.');
      }
      const { results } = await env.DB.prepare(
        'SELECT m.id, m.chat_id, m.sender_id, m.text, m.created_at, m.rev ' +
          'FROM chat_messages m ' +
          'WHERE m.chat_id = ? AND m.created_at < ? AND NOT EXISTS (' +
          '  SELECT 1 FROM chat_deletions d WHERE d.message_id = m.id AND d.account_id = ?' +
          ') ' +
          'ORDER BY m.created_at DESC, m.id DESC LIMIT ?'
      )
        .bind(chatId, beforeMs, who.id, PAGE_SIZE)
        .all<MessageRow>();
      rows = results.reverse();
    } else {
      const cursor = await env.DB.prepare(
        'SELECT id, created_at FROM chat_messages WHERE id = ? AND chat_id = ?'
      )
        .bind(beforeParam, chatId)
        .first<{ id: string; created_at: number }>();
      if (!cursor) {
        rows = [];
      } else {
        const { results } = await env.DB.prepare(
          'SELECT m.id, m.chat_id, m.sender_id, m.text, m.created_at, m.rev ' +
            'FROM chat_messages m ' +
            'WHERE m.chat_id = ? AND (m.created_at < ? OR (m.created_at = ? AND m.id < ?)) ' +
            'AND NOT EXISTS (' +
            '  SELECT 1 FROM chat_deletions d WHERE d.message_id = m.id AND d.account_id = ?' +
            ') ' +
            'ORDER BY m.created_at DESC, m.id DESC LIMIT ?'
        )
          .bind(chatId, cursor.created_at, cursor.created_at, cursor.id, who.id, PAGE_SIZE)
          .all<MessageRow>();
        rows = results.reverse();
      }
    }
  } else {
    const { results } = await env.DB.prepare(
      'SELECT m.id, m.chat_id, m.sender_id, m.text, m.created_at, m.rev ' +
        'FROM chat_messages m ' +
        'WHERE m.chat_id = ? AND NOT EXISTS (' +
        '  SELECT 1 FROM chat_deletions d WHERE d.message_id = m.id AND d.account_id = ?' +
        ') ' +
        'ORDER BY m.created_at DESC, m.id DESC LIMIT ?'
    )
      .bind(chatId, who.id, PAGE_SIZE)
      .all<MessageRow>();
    rows = results.reverse();
  }

  const reactions = await loadReactions(
    env,
    rows.map((r) => r.id)
  );
  const messages = rows.map((row) => toMessage(row, reactions.get(row.id) ?? {}));

  return json({ ok: true, messages, rev: chat.rev });
}

async function handleSendMessage(
  request: Request,
  env: ChatEnv,
  chatId: string
): Promise<Response> {
  const who = await requireFeature(request, env, 'chat');
  const chat = await requireChatAccess(env, chatId, who.id);
  const body = await readJson<Record<string, unknown>>(request);

  if (!isValidId(body.id)) {
    throw invalidMessage('That message needs a valid ID.');
  }
  if (
    typeof body.text !== 'string' ||
    charLength(body.text) < 1 ||
    charLength(body.text) > MAX_TEXT_LENGTH ||
    body.text.trim().length < 1
  ) {
    throw invalidMessage('Please write a message between 1 and 1,000 letters.');
  }

  const id = body.id;
  const text = body.text;

  // Double-tap check before mutating rev or sending notices.
  const existing = await env.DB.prepare(
    'SELECT id, chat_id, sender_id, text, created_at, rev FROM chat_messages WHERE id = ?'
  )
    .bind(id)
    .first<MessageRow>();
  if (existing) {
    if (existing.chat_id === chatId && existing.sender_id === who.id) {
      const reactions = await loadReactions(env, [existing.id]);
      return json({ ok: true, message: toMessage(existing, reactions.get(existing.id) ?? {}) }, 200);
    }
    throw notFound();
  }

  let recipients: string[];
  const peerId = otherMember(chat, who.id);
  if (peerId !== null) {
    await assertCanChatWith(env, peerId, who.id);
    recipients = [peerId];
  } else {
    recipients = (await whoHasFeature(env, 'chat')).filter((accountId) => accountId !== who.id);
  }

  const now = Date.now();
  const bumpStmt = env.DB.prepare('UPDATE chats SET rev = rev + 1 WHERE id = ?').bind(chatId);
  const insertStmt = env.DB.prepare(
    'INSERT INTO chat_messages (id, chat_id, sender_id, text, created_at, rev) ' +
      'SELECT ?, id, ?, ?, ?, rev FROM chats WHERE id = ?'
  ).bind(id, who.id, text, now, chatId);
  const noticeStmts =
    recipients.length > 0
      ? planNotice(env, { to: recipients, kind: 'chat', feature: 'chat', key: chatNoticeKey(chatId) })
          .statements
      : [];

  try {
    await env.DB.batch([bumpStmt, insertStmt, ...noticeStmts]);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      const winner = await env.DB.prepare(
        'SELECT id, chat_id, sender_id, text, created_at, rev FROM chat_messages WHERE id = ?'
      )
        .bind(id)
        .first<MessageRow>();
      if (winner && winner.chat_id === chatId && winner.sender_id === who.id) {
        const reactions = await loadReactions(env, [winner.id]);
        return json({ ok: true, message: toMessage(winner, reactions.get(winner.id) ?? {}) }, 200);
      }
      if (winner) throw notFound();
    }
    throw err;
  }

  const saved = await getMessageWithReactions(env, chatId, id);
  if (!saved) throw notFound();
  return json({ ok: true, message: saved }, 201);
}

async function handleDeleteMessage(
  request: Request,
  env: ChatEnv,
  chatId: string,
  messageId: string
): Promise<Response> {
  const who = await requireFeature(request, env, 'chat');
  await requireChatAccess(env, chatId, who.id);

  const exists = await env.DB.prepare('SELECT id FROM chat_messages WHERE id = ? AND chat_id = ?')
    .bind(messageId, chatId)
    .first<{ id: string }>();
  if (!exists) throw notFound();

  await env.DB.prepare(
    'INSERT OR IGNORE INTO chat_deletions (account_id, message_id, deleted_at) VALUES (?, ?, ?)'
  )
    .bind(who.id, messageId, Date.now())
    .run();

  return json({ ok: true });
}

async function handleSetReaction(
  request: Request,
  env: ChatEnv,
  chatId: string,
  messageId: string
): Promise<Response> {
  const who = await requireFeature(request, env, 'chat');
  await requireChatAccess(env, chatId, who.id);

  const body = await readJson<Record<string, unknown>>(request);
  const emoji = body.emoji;
  if (
    emoji !== null &&
    (typeof emoji !== 'string' ||
      charLength(emoji) < 1 ||
      charLength(emoji) > MAX_EMOJI_LENGTH ||
      emoji.trim().length < 1 ||
      /[\s\u0000-\u001f\u007f]/.test(emoji))
  ) {
    throw invalidReaction('Please pick one emoji reaction.');
  }

  const visible = await env.DB.prepare(
    'SELECT m.id FROM chat_messages m ' +
      'WHERE m.id = ? AND m.chat_id = ? AND NOT EXISTS (' +
      '  SELECT 1 FROM chat_deletions d WHERE d.message_id = m.id AND d.account_id = ?' +
      ')'
  )
    .bind(messageId, chatId, who.id)
    .first<{ id: string }>();
  if (!visible) throw notFound();

  const current = await env.DB.prepare(
    'SELECT emoji FROM chat_reactions WHERE message_id = ? AND account_id = ?'
  )
    .bind(messageId, who.id)
    .first<{ emoji: string }>();

  const unchanged =
    (emoji === null && !current) || (emoji !== null && current?.emoji === emoji);
  if (unchanged) {
    const message = await getMessageWithReactions(env, chatId, messageId);
    if (!message) throw notFound();
    return json({ ok: true, message });
  }

  const now = Date.now();
  const notDeletedGuard =
    'EXISTS (SELECT 1 FROM chat_messages m WHERE m.id = ? AND m.chat_id = ? AND NOT EXISTS (' +
    'SELECT 1 FROM chat_deletions d WHERE d.message_id = m.id AND d.account_id = ?))';

  const statements: D1PreparedStatement[] = [
    env.DB.prepare(`UPDATE chats SET rev = rev + 1 WHERE id = ? AND ${notDeletedGuard}`).bind(
      chatId,
      messageId,
      chatId,
      who.id
    ),
    env.DB.prepare(
      'UPDATE chat_messages SET rev = (SELECT rev FROM chats WHERE id = ?) ' +
        `WHERE id = ? AND chat_id = ? AND ${notDeletedGuard}`
    ).bind(chatId, messageId, chatId, messageId, chatId, who.id),
  ];

  if (emoji === null) {
    statements.push(
      env.DB.prepare(
        `DELETE FROM chat_reactions WHERE message_id = ? AND account_id = ? AND ${notDeletedGuard}`
      ).bind(messageId, who.id, messageId, chatId, who.id)
    );
  } else {
    statements.push(
      env.DB.prepare(
        'INSERT INTO chat_reactions (message_id, account_id, emoji, updated_at) ' +
          `SELECT ?, ?, ?, ? WHERE true AND ${notDeletedGuard} ` +
          'ON CONFLICT (message_id, account_id) DO UPDATE SET ' +
          'emoji = excluded.emoji, updated_at = excluded.updated_at'
      ).bind(messageId, who.id, emoji, now, messageId, chatId, who.id)
    );
  }

  const results = await env.DB.batch(statements);
  if ((results[0]?.meta.changes ?? 0) === 0) {
    throw notFound();
  }

  const updated = await getMessageWithReactions(env, chatId, messageId);
  if (!updated) throw notFound();
  return json({ ok: true, message: updated });
}

async function handleReadChat(request: Request, env: ChatEnv, chatId: string): Promise<Response> {
  const who = await requireFeature(request, env, 'chat');
  await requireChatAccess(env, chatId, who.id);

  const { statements } = planReadNotice(env, who.id, chatNoticeKey(chatId));
  if (statements.length > 0) {
    await env.DB.batch(statements);
  }
  return json({ ok: true });
}

export function handleChatRequest(request: Request, env: ChatEnv): Promise<Response> {
  return serve('chat', request, async () => {
    const method = request.method;
    const rawParts = new URL(request.url).pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (rawParts.some((p) => p.length === 0) || rawParts[0] !== 'chat') {
      throw notFound();
    }

    if (rawParts.length === 1) {
      if (method === 'GET') return handleListChats(request, env);
      throw notFound();
    }

    if (rawParts.length === 3 && rawParts[1] === 'with' && method === 'POST') {
      return handleOpenPrivateChat(request, env, safeDecode(rawParts[2]));
    }

    if (rawParts.length === 3 && rawParts[2] === 'messages') {
      const chatId = safeDecode(rawParts[1]);
      if (method === 'GET') return handleListMessages(request, env, chatId);
      if (method === 'POST') return handleSendMessage(request, env, chatId);
      throw notFound();
    }

    if (rawParts.length === 3 && rawParts[2] === 'read' && method === 'POST') {
      return handleReadChat(request, env, safeDecode(rawParts[1]));
    }

    if (rawParts.length === 4 && rawParts[2] === 'messages' && method === 'DELETE') {
      return handleDeleteMessage(request, env, safeDecode(rawParts[1]), safeDecode(rawParts[3]));
    }

    if (
      rawParts.length === 5 &&
      rawParts[2] === 'messages' &&
      rawParts[4] === 'reaction' &&
      method === 'PUT'
    ) {
      return handleSetReaction(request, env, safeDecode(rawParts[1]), safeDecode(rawParts[3]));
    }

    throw notFound();
  });
}
