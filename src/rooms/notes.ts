import { listPeople } from '../accounts/index.js';
import { planNotice } from '../notices/index.js';
import type { NoticesEnv } from '../notices/index.js';
import { AppError, readJson } from '../shared/http.js';

export const MAX_NOTE_LENGTH = 200;
const MAX_ID_LENGTH = 64;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const INVISIBLE_OR_CONTROL_PATTERN = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

export interface NoteRow {
  id: string;
  room_owner_id: string;
  author_id: string;
  text: string;
  created_at: number;
}

export interface NoteView {
  id: string;
  roomOwnerId: string;
  authorId: string;
  text: string;
  createdAt: number;
}

function toNoteView(row: NoteRow): NoteView {
  return {
    id: row.id,
    roomOwnerId: row.room_owner_id,
    authorId: row.author_id,
    text: row.text,
    createdAt: row.created_at,
  };
}

function parseNoteId(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_ROOM', 'Note id must be text.');
  }
  const id = raw.trim();
  if (!id || id.length > MAX_ID_LENGTH || !SAFE_ID_PATTERN.test(id)) {
    throw new AppError(400, 'INVALID_ROOM', 'Note id must use letters, numbers, dashes, or underscores.');
  }
  return id;
}

function parseNoteText(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_ROOM', 'Note text must be text.');
  }
  const text = raw.replace(/\r\n?/g, '\n').trim();
  // Counts an emoji as one, the same as Chat does.
  if (!text || [...text].length > MAX_NOTE_LENGTH || INVISIBLE_OR_CONTROL_PATTERN.test(text)) {
    throw new AppError(400, 'INVALID_ROOM', `Note text must be 1 to ${MAX_NOTE_LENGTH} visible characters.`);
  }
  return text;
}

export async function ensurePersonExists(env: NoticesEnv, accountId: string): Promise<void> {
  const people = await listPeople(env);
  if (!people.some((person) => person.id === accountId)) {
    throw new AppError(404, 'NOT_FOUND', 'That room could not be found.');
  }
}

export async function listRoomNotes(env: NoticesEnv, roomOwnerId: string): Promise<NoteView[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, room_owner_id, author_id, text, created_at
     FROM room_notes
     WHERE room_owner_id = ?
     ORDER BY created_at DESC, id ASC`
  )
    .bind(roomOwnerId)
    .all<NoteRow>();
  return results.map(toNoteView);
}

interface CreateNoteBody {
  id?: unknown;
  text?: unknown;
}

/** Leaves a sticky note in a room. Sends a `note` notice unless writing in your own room. */
export async function createNote(
  request: Request,
  env: NoticesEnv,
  roomOwnerId: string,
  authorId: string
): Promise<NoteView> {
  await ensurePersonExists(env, roomOwnerId);
  const body = await readJson<CreateNoteBody>(request);
  const id = parseNoteId(body.id);
  const text = parseNoteText(body.text);

  const existing = await env.DB.prepare(
    'SELECT id, room_owner_id, author_id, text, created_at FROM room_notes WHERE id = ?'
  )
    .bind(id)
    .first<NoteRow>();

  if (existing) {
    if (existing.author_id === authorId && existing.room_owner_id === roomOwnerId) {
      return toNoteView(existing);
    }
    throw new AppError(404, 'NOT_FOUND', 'That note could not be found.');
  }

  const now = Date.now();
  const noticeStmts =
    authorId === roomOwnerId
      ? []
      : planNotice(env, {
          to: [roomOwnerId],
          kind: 'note',
          feature: 'rooms',
          key: `room:${roomOwnerId}`,
        }).statements;

  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO room_notes (id, room_owner_id, author_id, text, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(id, roomOwnerId, authorId, text, now),
    ...noticeStmts,
  ]);

  const saved = await env.DB.prepare(
    'SELECT id, room_owner_id, author_id, text, created_at FROM room_notes WHERE id = ?'
  )
    .bind(id)
    .first<NoteRow>();

  if (!saved || saved.author_id !== authorId || saved.room_owner_id !== roomOwnerId) {
    throw new AppError(404, 'NOT_FOUND', 'That note could not be found.');
  }
  return toNoteView(saved);
}

/** Deletes a note. Allowed for room owner, note author, or admin. */
export async function deleteNote(
  env: NoticesEnv,
  roomOwnerId: string,
  noteId: string,
  who: { id: string; role: 'admin' | 'kid' }
): Promise<void> {
  const existing = await env.DB.prepare(
    'SELECT id, room_owner_id, author_id, text, created_at FROM room_notes WHERE id = ? AND room_owner_id = ?'
  )
    .bind(noteId, roomOwnerId)
    .first<NoteRow>();

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'That note could not be found.');
  }

  const canDelete =
    who.role === 'admin' ||
    who.id === existing.room_owner_id ||
    who.id === existing.author_id;

  if (!canDelete) {
    throw new AppError(404, 'NOT_FOUND', 'That note could not be found.');
  }

  const result = await env.DB.prepare(
    'DELETE FROM room_notes WHERE id = ? AND room_owner_id = ?'
  )
    .bind(noteId, roomOwnerId)
    .run();

  if ((result.meta.changes ?? 0) === 0) {
    throw new AppError(404, 'NOT_FOUND', 'That note could not be found.');
  }
}
