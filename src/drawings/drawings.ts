import {
  deleteFileObject,
  getFileById,
  getFileResponse,
  planCommitFile,
  planDeleteFile,
  uploadPendingFile,
} from '../files/index.js';
import type { FilesEnv } from '../files/index.js';
import { AppError, readJson } from '../shared/http.js';

export interface DrawingRow {
  id: string;
  account_id: string;
  title: string;
  file_id: string;
  is_shared: number;
  created_at: number;
  updated_at: number;
}

export interface DrawingSummary {
  id: string;
  accountId: string;
  title: string;
  isShared: boolean;
}

export interface DrawingView extends DrawingSummary {
  createdAt: number;
  updatedAt: number;
}

const MAX_ID_LENGTH = 64;
const MAX_TITLE_LENGTH = 80;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const RESERVED_IDS = new Set(['pages', 'shared']);
const INVISIBLE_OR_CONTROL_PATTERN = /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

function toDrawingView(row: DrawingRow): DrawingView {
  return {
    id: row.id,
    accountId: row.account_id,
    title: row.title,
    isShared: row.is_shared === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseDrawingId(raw: string | null): string {
  const id = (raw ?? '').trim();
  if (!id || id.length > MAX_ID_LENGTH || !SAFE_ID_PATTERN.test(id)) {
    throw new AppError(400, 'INVALID_DRAWING', 'Drawing id must use letters, numbers, dashes, or underscores.');
  }
  if (RESERVED_IDS.has(id.toLowerCase())) {
    throw new AppError(400, 'INVALID_DRAWING', 'That drawing id is reserved.');
  }
  return id;
}

function parseTitle(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_DRAWING', 'Drawing title must be text.');
  }
  const title = raw.trim();
  if (!title || title.length > MAX_TITLE_LENGTH || INVISIBLE_OR_CONTROL_PATTERN.test(title)) {
    throw new AppError(400, 'INVALID_DRAWING', 'Drawing title must be 1 to 80 visible characters.');
  }
  return title;
}

function withPrivateNoCache(response: Response): Response {
  const copy = new Response(response.body, response);
  copy.headers.set('cache-control', 'private, no-cache');
  return copy;
}

async function getDrawingRow(env: FilesEnv, drawingId: string): Promise<DrawingRow | null> {
  return env.DB.prepare(
    `SELECT id, account_id, title, file_id, is_shared, created_at, updated_at
     FROM drawings
     WHERE id = ?`
  )
    .bind(drawingId)
    .first<DrawingRow>();
}

/** Public export: returns { id, accountId, title, isShared } or null. */
export async function getDrawing(env: FilesEnv, drawingId: string): Promise<DrawingSummary | null> {
  const row = await getDrawingRow(env, drawingId);
  if (!row) return null;
  return {
    id: row.id,
    accountId: row.account_id,
    title: row.title,
    isShared: row.is_shared === 1,
  };
}

/** Public export: prepared statements to mark a drawing shared with the family. */
export function planShareDrawing(env: FilesEnv, drawingId: string) {
  return {
    statements: [
      env.DB.prepare(
        'UPDATE drawings SET is_shared = 1, updated_at = ? WHERE id = ?'
      ).bind(Date.now(), drawingId),
    ],
  };
}

/**
 * Public export: sends the drawing picture with cache-control: private, no-cache.
 * Does NOT check who is asking. Callers must authorize first.
 */
export async function respondWithDrawing(
  request: Request,
  env: FilesEnv,
  drawingId: string
): Promise<Response> {
  const row = await getDrawingRow(env, drawingId);
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
  }
  const response = await getFileResponse(request, env, row.file_id);
  return withPrivateNoCache(response);
}

/** Lists drawings owned by accountId. */
export async function listMyDrawings(env: FilesEnv, accountId: string): Promise<DrawingView[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, account_id, title, file_id, is_shared, created_at, updated_at
     FROM drawings
     WHERE account_id = ?
     ORDER BY updated_at DESC, id ASC`
  )
    .bind(accountId)
    .all<DrawingRow>();
  return results.map(toDrawingView);
}

/** Lists all shared drawings across the family. */
export async function listSharedDrawings(env: FilesEnv): Promise<DrawingView[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, account_id, title, file_id, is_shared, created_at, updated_at
     FROM drawings
     WHERE is_shared = 1
     ORDER BY updated_at DESC, id ASC`
  ).all<DrawingRow>();
  return results.map(toDrawingView);
}

/**
 * Creates a new drawing from the uploaded picture body and ?id=&title=.
 * Checks double-tap id BEFORE uploading.
 */
export async function createDrawing(
  request: Request,
  env: FilesEnv,
  accountId: string
): Promise<DrawingView> {
  const url = new URL(request.url);
  const id = parseDrawingId(url.searchParams.get('id'));
  const title = parseTitle(url.searchParams.get('title'));

  const existing = await getDrawingRow(env, id);
  if (existing) {
    if (existing.account_id === accountId) {
      return toDrawingView(existing);
    }
    throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
  }

  const file = await uploadPendingFile(
    env,
    {
      kind: 'image',
      originalName: 'picture.png',
      scope: 'personal',
      ownerId: accountId,
      createdBy: accountId,
    },
    request.body,
    Number(request.headers.get('content-length'))
  );

  const now = Date.now();
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO drawings (id, account_id, title, file_id, is_shared, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?)`
      ).bind(id, accountId, title, file.id, now, now),
      ...planCommitFile(env, file.id).statements,
    ]);
  } catch (err) {
    const raced = await getDrawingRow(env, id);
    if (raced) {
      if (raced.account_id === accountId) {
        return toDrawingView(raced);
      }
      throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
    }
    throw err;
  }

  const created = await getDrawingRow(env, id);
  if (!created) {
    throw new AppError(500, 'SERVER_ERROR', 'Could not save that drawing.');
  }
  return toDrawingView(created);
}

/**
 * Replaces a drawing's picture atomically in one batch:
 * 1. commit new file
 * 2. update drawing row to point at new file
 * 3. plan delete of old file
 * Then delete old R2 bytes after the batch succeeds.
 * A failed upload leaves the old picture untouched.
 */
export async function replaceDrawingPicture(
  request: Request,
  env: FilesEnv,
  accountId: string,
  drawingId: string
): Promise<DrawingView> {
  const existing = await getDrawingRow(env, drawingId);
  if (!existing || existing.account_id !== accountId) {
    throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
  }

  const newFile = await uploadPendingFile(
    env,
    {
      kind: 'image',
      originalName: 'picture.png',
      scope: 'personal',
      ownerId: accountId,
      createdBy: accountId,
    },
    request.body,
    Number(request.headers.get('content-length'))
  );

  // If another phone saves first, the old file isn't the old one anymore, so look again.
  let current: DrawingRow | null = existing;
  while (current) {
    const oldFile = await getFileById(env, current.file_id);
    const [update] = await env.DB.batch([
      env.DB.prepare(
        'UPDATE drawings SET file_id = ?, updated_at = ? WHERE id = ? AND account_id = ? AND file_id = ?'
      ).bind(newFile.id, Date.now(), drawingId, accountId, current.file_id),
      ...planCommitFile(env, newFile.id).statements,
      ...planDeleteFile(env, current.file_id).statements,
    ]);
    const saved = (update.meta.changes ?? 0) > 0;
    if (saved && oldFile) await deleteFileObject(env, oldFile.r2Key);
    current = await getDrawingRow(env, drawingId);
    if (saved && current) return toDrawingView(current);
  }

  // It was deleted while the picture was uploading, so the new picture goes too.
  await env.DB.batch(planDeleteFile(env, newFile.id).statements);
  await deleteFileObject(env, newFile.r2Key);
  throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
}

interface UpdateDrawingBody {
  title?: unknown;
  isShared?: unknown;
}

/** Updates a drawing's title and/or sharing flag (owner only). */
export async function updateDrawing(
  request: Request,
  env: FilesEnv,
  accountId: string,
  drawingId: string
): Promise<DrawingView> {
  const existing = await getDrawingRow(env, drawingId);
  if (!existing || existing.account_id !== accountId) {
    throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
  }

  const body = await readJson<UpdateDrawingBody>(request);
  const nextTitle = body.title === undefined ? existing.title : parseTitle(body.title);

  let nextShared = existing.is_shared;
  if (body.isShared !== undefined) {
    if (typeof body.isShared !== 'boolean') {
      throw new AppError(400, 'INVALID_DRAWING', 'isShared must be true or false.');
    }
    nextShared = body.isShared ? 1 : 0;
  }

  await env.DB.prepare(
    'UPDATE drawings SET title = ?, is_shared = ?, updated_at = ? WHERE id = ? AND account_id = ?'
  )
    .bind(nextTitle, nextShared, Date.now(), drawingId, accountId)
    .run();

  const updated = await getDrawingRow(env, drawingId);
  if (!updated) {
    throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
  }
  return toDrawingView(updated);
}

/** Deletes a drawing (owner only). Always allowed; never checks Rooms or Board. */
export async function deleteDrawing(
  env: FilesEnv,
  accountId: string,
  drawingId: string
): Promise<void> {
  let current = await getDrawingRow(env, drawingId);
  while (current && current.account_id === accountId) {
    const file = await getFileById(env, current.file_id);
    const [removed] = await env.DB.batch([
      env.DB.prepare('DELETE FROM drawings WHERE id = ? AND file_id = ?').bind(drawingId, current.file_id),
      ...planDeleteFile(env, current.file_id).statements,
    ]);
    if ((removed.meta.changes ?? 0) > 0) {
      if (file) await deleteFileObject(env, file.r2Key);
      return;
    }
    // Another phone just saved a new picture over it, so look again.
    current = await getDrawingRow(env, drawingId);
  }
  throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
}

/** Checks whether caller may view a drawing's picture, then responds with it. */
export async function viewDrawingPicture(
  request: Request,
  env: FilesEnv,
  accountId: string,
  drawingId: string
): Promise<Response> {
  const row = await getDrawingRow(env, drawingId);
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
  }
  // Strictly owner or shared — parent CANNOT see an unshared drawing either.
  if (row.account_id !== accountId && row.is_shared !== 1) {
    throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
  }
  const response = await getFileResponse(request, env, row.file_id);
  return withPrivateNoCache(response);
}
