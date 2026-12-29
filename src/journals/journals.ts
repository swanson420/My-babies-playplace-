import { AppError, logProblem, readJson } from '../shared/http.js';
import { seal, unseal } from '../shared/seal.js';
import type { SwitchesEnv } from '../switches/index.js';

export interface JournalsEnv extends SwitchesEnv {
  PRIVATE_SECRET: string;
}

const PAGE_SIZE = 20;
const MAX_ID_LENGTH = 64;
const MAX_TEXT_LENGTH = 20000;
const MAX_MOOD_LENGTH = 32;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const DECIMAL_INT_PATTERN = /^\d+$/;
const INVISIBLE_OR_CONTROL_PATTERN = /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

interface JournalRow {
  id: string;
  account_id: string;
  sealed_content: string;
  created_at: number;
  updated_at: number;
}

interface JournalPayload {
  text: string;
  mood: string | null;
}

export interface JournalEntryView {
  id: string;
  text?: string;
  mood?: string | null;
  cannotOpen?: true;
  createdAt: number;
  updatedAt: number;
}

function sealLabel(accountId: string, entryId: string): string {
  return `journal:${accountId}:${entryId}`;
}

function parseEntryId(raw: string): string {
  const id = raw.trim();
  if (!id || id.length > MAX_ID_LENGTH || !SAFE_ID_PATTERN.test(id)) {
    throw new AppError(400, 'INVALID_ENTRY', 'Entry id must use letters, numbers, dashes, or underscores.');
  }
  return id;
}

function parseText(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_ENTRY', 'Journal text must be text.');
  }
  if (!raw.trim() || [...raw].length > MAX_TEXT_LENGTH) {
    throw new AppError(400, 'INVALID_ENTRY', `Journal text must be 1 to ${MAX_TEXT_LENGTH} characters.`);
  }
  return raw;
}

function parseMood(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_ENTRY', 'Mood must be an emoji or blank.');
  }
  const mood = raw.trim();
  if (!mood) return null;
  if (mood.length > MAX_MOOD_LENGTH || INVISIBLE_OR_CONTROL_PATTERN.test(mood)) {
    throw new AppError(400, 'INVALID_ENTRY', 'Please pick a valid mood emoji.');
  }
  return mood;
}

function parseBasedOn(raw: unknown): number | null {
  if (raw === null) return null;
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) return raw;
  throw new AppError(400, 'INVALID_ENTRY', 'basedOn must be a timestamp or null.');
}

async function openRow(env: JournalsEnv, row: JournalRow): Promise<JournalPayload | null> {
  try {
    const plain = await unseal(env.PRIVATE_SECRET, sealLabel(row.account_id, row.id), row.sealed_content);
    const parsed = JSON.parse(plain) as Partial<JournalPayload>;
    if (typeof parsed.text !== 'string') return null;
    return {
      text: parsed.text,
      mood: typeof parsed.mood === 'string' ? parsed.mood : null,
    };
  } catch {
    // Only the ID. The real error isn't logged, because a JSON one quotes some of the text.
    logProblem(`journals unseal id=${row.id}`, new Error('This entry would not open.'));
    return null;
  }
}

/** Lists up to 20 entries, newest written first, so fixing an old one doesn't move it. Only for the caller. Never shows anyone else's. */
export async function listEntries(
  request: Request,
  env: JournalsEnv,
  accountId: string
): Promise<JournalEntryView[]> {
  const url = new URL(request.url);
  const beforeParam = url.searchParams.get('before');

  let rows: JournalRow[];
  if (beforeParam !== null && beforeParam.trim() !== '') {
    const trimmed = beforeParam.trim();
    if (!DECIMAL_INT_PATTERN.test(trimmed)) {
      throw new AppError(400, 'INVALID_ENTRY', 'before must be a valid timestamp.');
    }
    const { results } = await env.DB.prepare(
      `SELECT id, account_id, sealed_content, created_at, updated_at
       FROM journal_entries
       WHERE account_id = ? AND created_at < ?
       ORDER BY created_at DESC, id DESC
       LIMIT ?`
    )
      .bind(accountId, Number(trimmed), PAGE_SIZE)
      .all<JournalRow>();
    rows = results;
  } else {
    const { results } = await env.DB.prepare(
      `SELECT id, account_id, sealed_content, created_at, updated_at
       FROM journal_entries
       WHERE account_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ?`
    )
      .bind(accountId, PAGE_SIZE)
      .all<JournalRow>();
    rows = results;
  }

  const views: JournalEntryView[] = [];
  for (const row of rows) {
    const payload = await openRow(env, row);
    if (payload === null) {
      views.push({
        id: row.id,
        cannotOpen: true,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      });
    } else {
      views.push({
        id: row.id,
        text: payload.text,
        mood: payload.mood,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      });
    }
  }
  return views;
}

interface PutEntryBody {
  text?: unknown;
  mood?: unknown;
  basedOn?: unknown;
}

/** Creates or updates an entry sealed with `journal:<accountId>:<entryId>`. */
export async function saveEntry(
  request: Request,
  env: JournalsEnv,
  accountId: string,
  rawEntryId: string
): Promise<JournalEntryView> {
  const entryId = parseEntryId(rawEntryId);
  const body = await readJson<PutEntryBody>(request);
  const text = parseText(body.text);
  const mood = parseMood(body.mood);
  const basedOn = parseBasedOn(body.basedOn);

  const existing = await env.DB.prepare(
    'SELECT id, account_id, sealed_content, created_at, updated_at FROM journal_entries WHERE id = ?'
  )
    .bind(entryId)
    .first<JournalRow>();

  if (existing && existing.account_id !== accountId) {
    throw new AppError(404, 'NOT_FOUND', 'That entry could not be found.');
  }

  // Idempotent retry: if saved text and mood already match, return ok (not CHANGED_ELSEWHERE).
  if (existing) {
    const current = await openRow(env, existing);
    if (current && current.text === text && current.mood === mood) {
      return {
        id: existing.id,
        text: current.text,
        mood: current.mood,
        createdAt: existing.created_at,
        updatedAt: existing.updated_at,
      };
    }
  }

  const now = Date.now();
  const sealedContent = await seal(
    env.PRIVATE_SECRET,
    sealLabel(accountId, entryId),
    JSON.stringify({ text, mood })
  );

  if (existing) {
    if (basedOn === null) {
      throw new AppError(409, 'CHANGED_ELSEWHERE', 'This entry was updated on another phone.');
    }
    // Always goes up, so two saves in the same millisecond still count as different.
    const updatedAt = Math.max(now, basedOn + 1);
    const updateRes = await env.DB.prepare(
      `UPDATE journal_entries
       SET sealed_content = ?, updated_at = ?
       WHERE id = ? AND account_id = ? AND updated_at = ?`
    )
      .bind(sealedContent, updatedAt, entryId, accountId, basedOn)
      .run();

    if ((updateRes.meta.changes ?? 0) === 0) {
      throw new AppError(409, 'CHANGED_ELSEWHERE', 'This entry was updated on another phone.');
    }
    return {
      id: entryId,
      text,
      mood,
      createdAt: existing.created_at,
      updatedAt,
    };
  }

  if (basedOn !== null) {
    throw new AppError(409, 'CHANGED_ELSEWHERE', 'This entry was changed or removed on another phone.');
  }

  const insertRes = await env.DB.prepare(
    `INSERT OR IGNORE INTO journal_entries (id, account_id, sealed_content, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`
  )
    .bind(entryId, accountId, sealedContent, now, now)
    .run();

  if ((insertRes.meta.changes ?? 0) === 0) {
    const raced = await env.DB.prepare(
      'SELECT id, account_id, sealed_content, created_at, updated_at FROM journal_entries WHERE id = ?'
    )
      .bind(entryId)
      .first<JournalRow>();
    if (!raced || raced.account_id !== accountId) {
      throw new AppError(404, 'NOT_FOUND', 'That entry could not be found.');
    }
    const current = await openRow(env, raced);
    if (current && current.text === text && current.mood === mood) {
      return {
        id: raced.id,
        text: current.text,
        mood: current.mood,
        createdAt: raced.created_at,
        updatedAt: raced.updated_at,
      };
    }
    throw new AppError(409, 'CHANGED_ELSEWHERE', 'This entry was updated on another phone.');
  }

  return { id: entryId, text, mood, createdAt: now, updatedAt: now };
}

/** Deletes caller's own entry. Anyone else (including admin) gets NOT_FOUND. */
export async function deleteEntry(
  env: JournalsEnv,
  accountId: string,
  rawEntryId: string
): Promise<void> {
  const entryId = parseEntryId(rawEntryId);
  const result = await env.DB.prepare(
    'DELETE FROM journal_entries WHERE id = ? AND account_id = ?'
  )
    .bind(entryId, accountId)
    .run();
  if ((result.meta.changes ?? 0) === 0) {
    throw new AppError(404, 'NOT_FOUND', 'That entry could not be found.');
  }
}
