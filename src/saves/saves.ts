import { canPlay, getGame } from '../arcade/index.js';
import type { ArcadeEnv } from '../arcade/index.js';
import {
  deleteFileObject,
  getFileById,
  getFileResponse,
  planCommitFile,
  planDeleteFile,
  uploadPendingFile,
} from '../files/index.js';
import { AppError, json } from '../shared/http.js';

export type SaveKind = 'battery' | 'auto' | 'slot1' | 'slot2' | 'slot3';

const KEEP_LIMIT: Record<SaveKind, number> = {
  battery: 5,
  auto: 2,
  slot1: 1,
  slot2: 1,
  slot3: 1,
};

const MAX_ID_LENGTH = 64;
const MAX_CORE_LENGTH = 100;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const DECIMAL_INT_PATTERN = /^\d+$/;
const INVISIBLE_OR_CONTROL_PATTERN = /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

export interface SaveRow {
  id: string;
  account_id: string;
  game_id: string;
  kind: SaveKind;
  number: number;
  core: string;
  file_id: string;
  created_at: number;
}

export interface SaveView {
  id: string;
  kind: SaveKind;
  number: number;
  core: string;
  createdAt: number;
}

function toSaveView(row: SaveRow): SaveView {
  return {
    id: row.id,
    kind: row.kind,
    number: row.number,
    core: row.core,
    createdAt: row.created_at,
  };
}

function isSaveKind(raw: string): raw is SaveKind {
  return Object.hasOwn(KEEP_LIMIT, raw);
}

function parseSaveId(raw: string | null): string {
  const id = (raw ?? '').trim();
  if (!id || id.length > MAX_ID_LENGTH || !SAFE_ID_PATTERN.test(id)) {
    throw new AppError(400, 'INVALID_SAVE', 'Save id must use letters, numbers, dashes, or underscores.');
  }
  return id;
}

function parseBasedOn(raw: string | null): number {
  const trimmed = (raw ?? '').trim();
  if (!DECIMAL_INT_PATTERN.test(trimmed)) {
    throw new AppError(400, 'INVALID_SAVE', 'basedOn must be a whole number (0 or higher).');
  }
  return Number(trimmed);
}

function parseCore(raw: string | null): string {
  const core = (raw ?? '').trim();
  if (!core || core.length > MAX_CORE_LENGTH || INVISIBLE_OR_CONTROL_PATTERN.test(core)) {
    throw new AppError(400, 'INVALID_SAVE', 'Please include the emulator core and version.');
  }
  return core;
}

function withPrivateNoCache(response: Response): Response {
  const copy = new Response(response.body, response);
  copy.headers.set('cache-control', 'private, no-cache');
  return copy;
}

async function getNewestSave(
  env: ArcadeEnv,
  accountId: string,
  gameId: string,
  kind: SaveKind
): Promise<SaveRow | null> {
  return env.DB.prepare(
    `SELECT id, account_id, game_id, kind, number, core, file_id, created_at
     FROM arcade_saves
     WHERE account_id = ? AND game_id = ? AND kind = ?
     ORDER BY number DESC
     LIMIT 1`
  )
    .bind(accountId, gameId, kind)
    .first<SaveRow>();
}

function conflictResponse(newest: SaveRow | null): Response {
  return json(
    {
      ok: false,
      code: 'SAVE_CONFLICT',
      message: 'A newer save is already stored.',
      newest: newest ? toSaveView(newest) : null,
    },
    409
  );
}

/** Lists caller's own saves for a game (newest first). */
export async function listSaves(
  env: ArcadeEnv,
  who: { id: string; role: 'admin' | 'kid' },
  gameId: string
): Promise<SaveView[]> {
  if (!(await canPlay(env, who, gameId))) {
    throw new AppError(404, 'NOT_FOUND', 'That game could not be found.');
  }
  const { results } = await env.DB.prepare(
    `SELECT id, account_id, game_id, kind, number, core, file_id, created_at
     FROM arcade_saves
     WHERE account_id = ? AND game_id = ?
     ORDER BY created_at DESC, number DESC`
  )
    .bind(who.id, gameId)
    .all<SaveRow>();
  return results.map(toSaveView);
}

/**
 * Saves a game snapshot. Uses requireUser + getGame (NOT requireFeature/canPlay)
 * so a kid never loses progress if Arcade was just turned off or the game was hidden.
 */
export async function createSave(
  request: Request,
  env: ArcadeEnv,
  accountId: string,
  gameId: string,
  rawKind: string
): Promise<Response> {
  if (!isSaveKind(rawKind)) {
    throw new AppError(400, 'INVALID_SAVE', 'Unknown save kind.');
  }
  const game = await getGame(env, gameId);
  if (!game) {
    throw new AppError(404, 'NOT_FOUND', 'That game could not be found.');
  }

  const url = new URL(request.url);
  const saveId = parseSaveId(url.searchParams.get('id'));
  const basedOn = parseBasedOn(url.searchParams.get('basedOn'));
  const core = parseCore(url.searchParams.get('core'));

  // Double-tap check BEFORE conflict check or upload.
  const existing = await env.DB.prepare(
    `SELECT id, account_id, game_id, kind, number, core, file_id, created_at
     FROM arcade_saves
     WHERE id = ?`
  )
    .bind(saveId)
    .first<SaveRow>();

  if (existing) {
    if (existing.account_id === accountId && existing.game_id === gameId && existing.kind === rawKind) {
      return json({ ok: true, save: toSaveView(existing) });
    }
    throw new AppError(404, 'NOT_FOUND', 'That save could not be found.');
  }

  // Pre-check basedOn before uploading so most conflicts cost nothing.
  const newestBefore = await getNewestSave(env, accountId, gameId, rawKind);
  const currentNumber = newestBefore?.number ?? 0;
  if (basedOn !== currentNumber) {
    return conflictResponse(newestBefore);
  }

  const file = await uploadPendingFile(
    env,
    {
      kind: 'save',
      originalName: 'save.bin',
      scope: 'personal',
      ownerId: accountId,
      createdBy: accountId,
    },
    request.body,
    Number(request.headers.get('content-length'))
  );

  const keepOthers = KEEP_LIMIT[rawKind] - 1;
  const { results: allForKind } = await env.DB.prepare(
    `SELECT id, account_id, game_id, kind, number, core, file_id, created_at
     FROM arcade_saves
     WHERE account_id = ? AND game_id = ? AND kind = ?
     ORDER BY number DESC`
  )
    .bind(accountId, gameId, rawKind)
    .all<SaveRow>();

  const toPrune = allForKind.slice(keepOthers);
  const pruneFiles = await Promise.all(
    toPrune.map(async (row) => ({
      row,
      file: await getFileById(env, row.file_id),
    }))
  );

  const statements = [
    // If anything newer went in during the upload, number comes out null, which the table refuses.
    // The unique rule can't catch that alone, since the save it would bump into may be gone by now.
    env.DB.prepare(
      `INSERT INTO arcade_saves (id, account_id, game_id, kind, number, core, file_id, created_at)
       SELECT ?, ?, ?, ?, CASE WHEN COALESCE(MAX(number), 0) = ? THEN ? END, ?, ?, ?
       FROM arcade_saves WHERE account_id = ? AND game_id = ? AND kind = ?`
    ).bind(
      saveId, accountId, gameId, rawKind, currentNumber, currentNumber + 1, core, file.id, Date.now(),
      accountId, gameId, rawKind
    ),
    ...planCommitFile(env, file.id).statements,
  ];

  for (const { row } of pruneFiles) {
    statements.push(env.DB.prepare('DELETE FROM arcade_saves WHERE id = ?').bind(row.id));
    statements.push(...planDeleteFile(env, row.file_id).statements);
  }

  try {
    await env.DB.batch(statements);
  } catch (err) {
    const raced = await env.DB.prepare(
      `SELECT id, account_id, game_id, kind, number, core, file_id, created_at
       FROM arcade_saves
       WHERE id = ?`
    )
      .bind(saveId)
      .first<SaveRow>();
    const newest = await getNewestSave(env, accountId, gameId, rawKind);
    if (!raced && (newest?.number ?? 0) === currentNumber) throw err;

    // Another phone got there first, so this upload isn't needed.
    await env.DB.batch(planDeleteFile(env, file.id).statements);
    await deleteFileObject(env, file.r2Key);
    if (!raced) return conflictResponse(newest);
    if (raced.account_id === accountId && raced.game_id === gameId && raced.kind === rawKind) {
      return json({ ok: true, save: toSaveView(raced) });
    }
    throw new AppError(404, 'NOT_FOUND', 'That save could not be found.');
  }

  for (const { file: oldFile } of pruneFiles) {
    if (oldFile?.r2Key) await deleteFileObject(env, oldFile.r2Key);
  }

  const saved = await env.DB.prepare(
    `SELECT id, account_id, game_id, kind, number, core, file_id, created_at
     FROM arcade_saves
     WHERE id = ?`
  )
    .bind(saveId)
    .first<SaveRow>();

  if (!saved) throw new AppError(500, 'SERVER_ERROR', 'Could not save your game.');
  return json({ ok: true, save: toSaveView(saved) }, 201);
}

/** Downloads a save file (owner only, must still be able to play the game). */
export async function viewSaveFile(
  request: Request,
  env: ArcadeEnv,
  who: { id: string; role: 'admin' | 'kid' },
  gameId: string,
  saveId: string
): Promise<Response> {
  if (!(await canPlay(env, who, gameId))) {
    throw new AppError(404, 'NOT_FOUND', 'That save could not be found.');
  }
  const row = await env.DB.prepare(
    `SELECT id, account_id, game_id, kind, number, core, file_id, created_at
     FROM arcade_saves
     WHERE id = ? AND game_id = ? AND account_id = ?`
  )
    .bind(saveId, gameId, who.id)
    .first<SaveRow>();

  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'That save could not be found.');
  }
  return withPrivateNoCache(await getFileResponse(request, env, row.file_id));
}
