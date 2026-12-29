import { getDrawing, planShareDrawing, respondWithDrawing } from '../drawings/index.js';
import type { DrawingsEnv } from '../drawings/index.js';
import {
  deleteFileObject,
  getFileById,
  getFileResponse,
  planCommitFile,
  planDeleteFile,
  uploadPendingFile,
} from '../files/index.js';
import type { D1PreparedStatement } from '../shared/db.js';
import { AppError, readJson } from '../shared/http.js';

export const MAX_POSTERS_PER_ROOM = 12;
const MAX_ID_LENGTH = 64;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const INVISIBLE_OR_CONTROL_PATTERN = /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

export interface PosterRow {
  id: string;
  account_id: string;
  file_id: string | null;
  drawing_id: string | null;
  x: number;
  y: number;
  size: number;
  created_at: number;
}

export interface PosterView {
  id: string;
  kind: 'image' | 'drawing';
  drawingId: string | null;
  x: number;
  y: number;
  size: number;
  createdAt: number;
}

function toPosterView(row: PosterRow): PosterView {
  return {
    id: row.id,
    kind: row.drawing_id !== null ? 'drawing' : 'image',
    drawingId: row.drawing_id,
    x: row.x,
    y: row.y,
    size: row.size,
    createdAt: row.created_at,
  };
}

function parsePosterId(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_ROOM', 'Poster id must be text.');
  }
  const id = raw.trim();
  if (!id || id.length > MAX_ID_LENGTH || !SAFE_ID_PATTERN.test(id)) {
    throw new AppError(400, 'INVALID_ROOM', 'Poster id must use letters, numbers, dashes, or underscores.');
  }
  return id;
}

function parseNumber(raw: unknown, label: string, positive = false): number {
  const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isFinite(value) || (positive && value <= 0)) {
    throw new AppError(400, 'INVALID_ROOM', `${label} must be a valid${positive ? ' positive' : ''} number.`);
  }
  return value;
}

function tooManyPosters(): AppError {
  return new AppError(409, 'TOO_MANY', `You can hang at most ${MAX_POSTERS_PER_ROOM} posters.`);
}

function withPrivateNoCache(response: Response): Response {
  const copy = new Response(response.body, response);
  copy.headers.set('cache-control', 'private, no-cache');
  return copy;
}

async function getPosterRow(env: DrawingsEnv, posterId: string): Promise<PosterRow | null> {
  return env.DB.prepare(
    `SELECT id, account_id, file_id, drawing_id, x, y, size, created_at
     FROM room_posters
     WHERE id = ?`
  )
    .bind(posterId)
    .first<PosterRow>();
}

async function countPosters(env: DrawingsEnv, accountId: string): Promise<number> {
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS count FROM room_posters WHERE account_id = ?'
  )
    .bind(accountId)
    .first<{ count: number }>();
  return row?.count ?? 0;
}

/**
 * Lists visible posters in a room.
 * Drawing posters are omitted if the drawing is no longer shared.
 */
export async function listRoomPosters(env: DrawingsEnv, roomOwnerId: string): Promise<PosterView[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, account_id, file_id, drawing_id, x, y, size, created_at
     FROM room_posters
     WHERE account_id = ?
     ORDER BY created_at ASC, id ASC`
  )
    .bind(roomOwnerId)
    .all<PosterRow>();

  const visible: PosterView[] = [];
  for (const row of results) {
    if (row.drawing_id !== null) {
      const drawing = await getDrawing(env, row.drawing_id);
      if (!drawing || !drawing.isShared) continue;
    }
    visible.push(toPosterView(row));
  }
  return visible;
}

interface DrawingPosterBody {
  id?: unknown;
  drawingId?: unknown;
  x?: unknown;
  y?: unknown;
  size?: unknown;
}

/** Creates either an uploaded image poster or a drawing poster (sharing the drawing in one batch). */
export async function createPoster(
  request: Request,
  env: DrawingsEnv,
  accountId: string
): Promise<PosterView> {
  const url = new URL(request.url);

  // An uploaded picture has its id in the address. A drawing has it in the JSON.
  if (!url.searchParams.has('id')) {
    const body = await readJson<DrawingPosterBody>(request);
    const id = parsePosterId(body.id);
    if (typeof body.drawingId !== 'string') {
      throw new AppError(400, 'INVALID_ROOM', 'Drawing id must be text.');
    }
    const drawingId = body.drawingId.trim();
    if (!drawingId || INVISIBLE_OR_CONTROL_PATTERN.test(drawingId)) {
      throw new AppError(400, 'INVALID_ROOM', 'Drawing id is required.');
    }
    const x = parseNumber(body.x, 'x');
    const y = parseNumber(body.y, 'y');
    const size = parseNumber(body.size, 'size', true);

    const existing = await getPosterRow(env, id);
    if (existing) {
      if (existing.account_id === accountId) return toPosterView(existing);
      throw new AppError(404, 'NOT_FOUND', 'That poster could not be found.');
    }

    const drawing = await getDrawing(env, drawingId);
    if (!drawing) {
      throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
    }
    if (drawing.accountId !== accountId) {
      throw new AppError(403, 'NOT_YOUR_DRAWING', 'You can only hang your own drawings.');
    }

    if ((await countPosters(env, accountId)) >= MAX_POSTERS_PER_ROOM) {
      throw tooManyPosters();
    }

    return hangPoster(env, { id, accountId, fileId: null, drawingId, x, y, size }, planShareDrawing(env, drawingId).statements);
  }

  // Uploaded image poster: picture is body, metadata is in query params.
  const id = parsePosterId(url.searchParams.get('id'));
  const x = parseNumber(url.searchParams.get('x'), 'x');
  const y = parseNumber(url.searchParams.get('y'), 'y');
  const size = parseNumber(url.searchParams.get('size'), 'size', true);

  // Double-tap check BEFORE uploading.
  const existing = await getPosterRow(env, id);
  if (existing) {
    if (existing.account_id === accountId) return toPosterView(existing);
    throw new AppError(404, 'NOT_FOUND', 'That poster could not be found.');
  }

  if ((await countPosters(env, accountId)) >= MAX_POSTERS_PER_ROOM) {
    throw tooManyPosters();
  }

  const file = await uploadPendingFile(
    env,
    {
      kind: 'image',
      originalName: 'picture.png',
      scope: 'family',
      ownerId: null,
      createdBy: accountId,
    },
    request.body,
    Number(request.headers.get('content-length'))
  );

  return hangPoster(env, { id, accountId, fileId: file.id, drawingId: null, x, y, size }, planCommitFile(env, file.id).statements);
}

interface NewPoster {
  id: string;
  accountId: string;
  fileId: string | null;
  drawingId: string | null;
  x: number;
  y: number;
  size: number;
}

/**
 * Saves the poster and `alongside` together, or neither. A full room or a used id stops the
 * whole batch, so a drawing isn't shared and a file isn't kept for a poster that never went up.
 */
async function hangPoster(
  env: DrawingsEnv,
  poster: NewPoster,
  alongside: D1PreparedStatement[]
): Promise<PosterView> {
  const { id, accountId, fileId, drawingId, x, y, size } = poster;
  try {
    await env.DB.batch([
      // In a full room account_id comes out null, which the table refuses.
      env.DB.prepare(
        `INSERT INTO room_posters (id, account_id, file_id, drawing_id, x, y, size, created_at)
         SELECT ?, CASE WHEN COUNT(*) < ? THEN ? END, ?, ?, ?, ?, ?, ?
         FROM room_posters WHERE account_id = ?`
      ).bind(id, MAX_POSTERS_PER_ROOM, accountId, fileId, drawingId, x, y, size, Date.now(), accountId),
      ...alongside,
    ]);
  } catch (err) {
    const taken = await getPosterRow(env, id);
    if (taken?.account_id === accountId) return toPosterView(taken);
    if (taken) throw new AppError(404, 'NOT_FOUND', 'That poster could not be found.');
    if ((await countPosters(env, accountId)) >= MAX_POSTERS_PER_ROOM) throw tooManyPosters();
    throw err;
  }

  const saved = await getPosterRow(env, id);
  if (!saved) throw new AppError(404, 'NOT_FOUND', 'That poster could not be found.');
  return toPosterView(saved);
}

interface UpdatePosterBody {
  x?: unknown;
  y?: unknown;
  size?: unknown;
}

/** Moves or resizes a poster (owner only). */
export async function updatePoster(
  request: Request,
  env: DrawingsEnv,
  accountId: string,
  posterId: string
): Promise<PosterView> {
  const existing = await getPosterRow(env, posterId);
  if (!existing || existing.account_id !== accountId) {
    throw new AppError(404, 'NOT_FOUND', 'That poster could not be found.');
  }

  const body = await readJson<UpdatePosterBody>(request);
  const nextX = body.x === undefined ? existing.x : parseNumber(body.x, 'x');
  const nextY = body.y === undefined ? existing.y : parseNumber(body.y, 'y');
  const nextSize = body.size === undefined ? existing.size : parseNumber(body.size, 'size', true);

  await env.DB.prepare(
    'UPDATE room_posters SET x = ?, y = ?, size = ? WHERE id = ? AND account_id = ?'
  )
    .bind(nextX, nextY, nextSize, posterId, accountId)
    .run();

  const updated = await getPosterRow(env, posterId);
  if (!updated) throw new AppError(404, 'NOT_FOUND', 'That poster could not be found.');
  return toPosterView(updated);
}

/** Deletes a poster (owner only). Uploaded posters also delete their file and R2 bytes. */
export async function deletePoster(
  env: DrawingsEnv,
  accountId: string,
  posterId: string
): Promise<void> {
  const existing = await getPosterRow(env, posterId);
  if (!existing || existing.account_id !== accountId) {
    throw new AppError(404, 'NOT_FOUND', 'That poster could not be found.');
  }

  if (existing.file_id !== null) {
    const file = await getFileById(env, existing.file_id);
    const [deleteResult] = await env.DB.batch([
      env.DB.prepare('DELETE FROM room_posters WHERE id = ? AND account_id = ?').bind(posterId, accountId),
      ...planDeleteFile(env, existing.file_id).statements,
    ]);
    if ((deleteResult?.meta?.changes ?? 0) === 1 && file?.r2Key) {
      await deleteFileObject(env, file.r2Key);
    }
    return;
  }

  const result = await env.DB.prepare(
    'DELETE FROM room_posters WHERE id = ? AND account_id = ?'
  )
    .bind(posterId, accountId)
    .run();
  if ((result.meta.changes ?? 0) === 0) {
    throw new AppError(404, 'NOT_FOUND', 'That poster could not be found.');
  }
}

/** Sends a poster's picture. Drawing posters are refused if no longer shared. */
export async function viewPosterPicture(
  request: Request,
  env: DrawingsEnv,
  roomOwnerId: string,
  posterId: string
): Promise<Response> {
  const poster = await getPosterRow(env, posterId);
  if (!poster || poster.account_id !== roomOwnerId) {
    throw new AppError(404, 'NOT_FOUND', 'That poster could not be found.');
  }

  if (poster.drawing_id !== null) {
    const drawing = await getDrawing(env, poster.drawing_id);
    if (!drawing || !drawing.isShared) {
      throw new AppError(404, 'NOT_FOUND', 'That poster could not be found.');
    }
    return respondWithDrawing(request, env, poster.drawing_id);
  }

  if (poster.file_id !== null) {
    const response = await getFileResponse(request, env, poster.file_id);
    return withPrivateNoCache(response);
  }

  throw new AppError(404, 'NOT_FOUND', 'That poster could not be found.');
}
