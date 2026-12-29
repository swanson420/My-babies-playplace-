import { listPeople } from '../accounts/index.js';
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

export type ConsoleKind = 'snes' | 'gba';

export interface GameRow {
  id: string;
  title: string;
  console: ConsoleKind;
  file_id: string;
  size_bytes: number;
  cover_file_id: string | null;
  is_hidden: number;
  created_at: number;
  updated_at: number;
}

export interface GameSummary {
  id: string;
  title: string;
  console: ConsoleKind;
  isHidden: boolean;
}

export interface KidGameView {
  id: string;
  title: string;
  console: ConsoleKind;
  hasCover: boolean;
  isFavorite: boolean;
  lastPlayedAt: number | null;
}

export interface AdminGameView extends KidGameView {
  isHidden: boolean;
  hiddenFrom: string[];
  sizeBytes: number;
}

const MAX_ID_LENGTH = 64;
const MAX_TITLE_LENGTH = 80;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const INVISIBLE_OR_CONTROL_PATTERN = /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

function parseGameId(raw: string | null): string {
  const id = (raw ?? '').trim();
  if (!id || id.length > MAX_ID_LENGTH || !SAFE_ID_PATTERN.test(id)) {
    throw new AppError(400, 'INVALID_GAME', 'Game id must use letters, numbers, dashes, or underscores.');
  }
  return id;
}

function parseTitle(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_GAME', 'Game title must be text.');
  }
  const title = raw.trim();
  if (!title || [...title].length > MAX_TITLE_LENGTH || INVISIBLE_OR_CONTROL_PATTERN.test(title)) {
    throw new AppError(400, 'INVALID_GAME', 'Game title must be 1 to 80 visible characters.');
  }
  return title;
}

function parseConsoleAndFileName(rawConsole: string | null, rawFileName: string | null): {
  console: ConsoleKind;
  fileName: string;
} {
  if (rawConsole !== 'snes' && rawConsole !== 'gba') {
    throw new AppError(400, 'INVALID_GAME', 'Console must be snes or gba.');
  }
  const fileName = (rawFileName ?? '').trim();
  if (
    !fileName ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    INVISIBLE_OR_CONTROL_PATTERN.test(fileName)
  ) {
    throw new AppError(400, 'INVALID_GAME', 'Please provide a valid game file name.');
  }
  const lower = fileName.toLowerCase();
  if (rawConsole === 'snes' && !(lower.endsWith('.sfc') || lower.endsWith('.smc'))) {
    throw new AppError(400, 'INVALID_GAME', 'SNES games must end in .sfc or .smc.');
  }
  if (rawConsole === 'gba' && !lower.endsWith('.gba')) {
    throw new AppError(400, 'INVALID_GAME', 'GBA games must end in .gba.');
  }
  return { console: rawConsole, fileName };
}

function isForeignKeyError(err: unknown): boolean {
  return err instanceof Error && /FOREIGN KEY/i.test(err.message);
}

async function getGameRow(env: FilesEnv, gameId: string): Promise<GameRow | null> {
  return env.DB.prepare(
    `SELECT id, title, console, file_id, size_bytes, cover_file_id, is_hidden, created_at, updated_at
     FROM arcade_games
     WHERE id = ?`
  )
    .bind(gameId)
    .first<GameRow>();
}

/** Public export: returns { id, title, console, isHidden } or null. */
export async function getGame(env: FilesEnv, gameId: string): Promise<GameSummary | null> {
  const row = await getGameRow(env, gameId);
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    console: row.console,
    isHidden: row.is_hidden === 1,
  };
}

/**
 * Public export: true only if the game exists and isn't hidden from everyone or from this person.
 * Parent can always play. Does NOT check the feature switch (requireFeature does that).
 */
export async function canPlay(
  env: FilesEnv,
  who: { id: string; role: 'admin' | 'kid' },
  gameId: string
): Promise<boolean> {
  const row = await getGameRow(env, gameId);
  if (!row) return false;
  if (who.role === 'admin') return true;
  if (row.is_hidden === 1) return false;

  const hidden = await env.DB.prepare(
    'SELECT 1 AS found FROM arcade_hidden_from WHERE game_id = ? AND account_id = ?'
  )
    .bind(gameId, who.id)
    .first<{ found: number }>();
  return hidden === null;
}

async function getHiddenFromIds(env: FilesEnv, gameId: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    'SELECT account_id FROM arcade_hidden_from WHERE game_id = ? ORDER BY account_id ASC'
  )
    .bind(gameId)
    .all<{ account_id: string }>();
  return results.map((r) => r.account_id);
}

async function buildAdminGameView(env: FilesEnv, row: GameRow, adminId: string): Promise<AdminGameView> {
  const [hiddenFrom, favRow, recentRow] = await Promise.all([
    getHiddenFromIds(env, row.id),
    env.DB.prepare('SELECT 1 AS found FROM arcade_favorites WHERE account_id = ? AND game_id = ?')
      .bind(adminId, row.id)
      .first<{ found: number }>(),
    env.DB.prepare('SELECT last_played_at FROM arcade_recent WHERE account_id = ? AND game_id = ?')
      .bind(adminId, row.id)
      .first<{ last_played_at: number }>(),
  ]);

  return {
    id: row.id,
    title: row.title,
    console: row.console,
    hasCover: row.cover_file_id !== null,
    isFavorite: favRow !== null,
    lastPlayedAt: recentRow?.last_played_at ?? null,
    isHidden: row.is_hidden === 1,
    hiddenFrom,
    sizeBytes: row.size_bytes,
  };
}

/** Lists games visible to the caller. Parent also gets isHidden, hiddenFrom, and sizeBytes. */
export async function listGames(
  env: FilesEnv,
  who: { id: string; role: 'admin' | 'kid' }
): Promise<Array<KidGameView | AdminGameView>> {
  const { results: games } = await env.DB.prepare(
    `SELECT id, title, console, file_id, size_bytes, cover_file_id, is_hidden, created_at, updated_at
     FROM arcade_games
     ORDER BY title COLLATE NOCASE ASC, id ASC`
  ).all<GameRow>();

  const [{ results: favs }, { results: recents }, { results: hides }] = await Promise.all([
    env.DB.prepare('SELECT game_id FROM arcade_favorites WHERE account_id = ?')
      .bind(who.id)
      .all<{ game_id: string }>(),
    env.DB.prepare('SELECT game_id, last_played_at FROM arcade_recent WHERE account_id = ?')
      .bind(who.id)
      .all<{ game_id: string; last_played_at: number }>(),
    env.DB.prepare('SELECT game_id, account_id FROM arcade_hidden_from')
      .all<{ game_id: string; account_id: string }>(),
  ]);

  const favSet = new Set(favs.map((f) => f.game_id));
  const recentMap = new Map(recents.map((r) => [r.game_id, r.last_played_at]));
  const hiddenByGame = new Map<string, string[]>();
  for (const h of hides) {
    const list = hiddenByGame.get(h.game_id) ?? [];
    list.push(h.account_id);
    hiddenByGame.set(h.game_id, list);
  }

  if (who.role === 'admin') {
    return games.map((g) => ({
      id: g.id,
      title: g.title,
      console: g.console,
      hasCover: g.cover_file_id !== null,
      isFavorite: favSet.has(g.id),
      lastPlayedAt: recentMap.get(g.id) ?? null,
      isHidden: g.is_hidden === 1,
      hiddenFrom: hiddenByGame.get(g.id) ?? [],
      sizeBytes: g.size_bytes,
    }));
  }

  return games
    .filter((g) => g.is_hidden === 0 && !(hiddenByGame.get(g.id) ?? []).includes(who.id))
    .map((g) => ({
      id: g.id,
      title: g.title,
      console: g.console,
      hasCover: g.cover_file_id !== null,
      isFavorite: favSet.has(g.id),
      lastPlayedAt: recentMap.get(g.id) ?? null,
    }));
}

/** Uploads a new game (admin only). Checks double-tap id before uploading. */
export async function createGame(
  request: Request,
  env: FilesEnv,
  adminId: string
): Promise<AdminGameView> {
  const url = new URL(request.url);
  const id = parseGameId(url.searchParams.get('id'));
  const title = parseTitle(url.searchParams.get('title'));
  const { console: consoleKind, fileName } = parseConsoleAndFileName(
    url.searchParams.get('console'),
    url.searchParams.get('fileName')
  );

  const existing = await getGameRow(env, id);
  if (existing) {
    return buildAdminGameView(env, existing, adminId);
  }

  const file = await uploadPendingFile(
    env,
    {
      kind: 'game',
      originalName: fileName,
      scope: 'family',
      ownerId: null,
      createdBy: adminId,
    },
    request.body,
    Number(request.headers.get('content-length'))
  );

  const now = Date.now();
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO arcade_games (id, title, console, file_id, size_bytes, cover_file_id, is_hidden, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, 0, ?, ?)`
      ).bind(id, title, consoleKind, file.id, file.sizeBytes, now, now),
      ...planCommitFile(env, file.id).statements,
    ]);
  } catch (err) {
    const raced = await getGameRow(env, id);
    if (raced) return buildAdminGameView(env, raced, adminId);
    throw err;
  }

  const created = await getGameRow(env, id);
  if (!created) throw new AppError(500, 'SERVER_ERROR', 'Could not save that game.');
  return buildAdminGameView(env, created, adminId);
}

/** Uploads or replaces a game's cover picture (admin only). */
export async function setGameCover(
  request: Request,
  env: FilesEnv,
  adminId: string,
  gameId: string
): Promise<AdminGameView> {
  const existing = await getGameRow(env, gameId);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'That game could not be found.');
  }

  const newCover = await uploadPendingFile(
    env,
    {
      kind: 'image',
      originalName: 'picture.png',
      scope: 'family',
      ownerId: null,
      createdBy: adminId,
    },
    request.body,
    Number(request.headers.get('content-length'))
  );

  // If another phone saves a cover first, the old one isn't the old one anymore, so look again.
  let current: GameRow | null = existing;
  while (current) {
    const oldId: string | null = current.cover_file_id;
    const oldCover = oldId ? await getFileById(env, oldId) : null;
    const [update] = await env.DB.batch([
      env.DB.prepare(
        'UPDATE arcade_games SET cover_file_id = ?, updated_at = ? WHERE id = ? AND cover_file_id IS ?'
      ).bind(newCover.id, Date.now(), gameId, oldId),
      ...planCommitFile(env, newCover.id).statements,
      ...(oldId ? planDeleteFile(env, oldId).statements : []),
    ]);
    const saved = (update.meta.changes ?? 0) > 0;
    if (saved && oldCover) await deleteFileObject(env, oldCover.r2Key);
    current = await getGameRow(env, gameId);
    if (saved && current) return buildAdminGameView(env, current, adminId);
  }

  // The game was deleted while the picture was uploading, so the picture goes too.
  await env.DB.batch(planDeleteFile(env, newCover.id).statements);
  await deleteFileObject(env, newCover.r2Key);
  throw new AppError(404, 'NOT_FOUND', 'That game could not be found.');
}

interface UpdateGameBody {
  title?: unknown;
  isHidden?: unknown;
  hiddenFrom?: unknown;
}

/** Updates a game's title, global visibility, or per-kid hidden list (admin only). */
export async function updateGame(
  request: Request,
  env: FilesEnv,
  adminId: string,
  gameId: string
): Promise<AdminGameView> {
  const existing = await getGameRow(env, gameId);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'That game could not be found.');
  }

  const body = await readJson<UpdateGameBody>(request);
  const nextTitle = body.title === undefined ? null : parseTitle(body.title);

  let nextHidden: number | null = null;
  if (body.isHidden !== undefined) {
    if (typeof body.isHidden !== 'boolean') {
      throw new AppError(400, 'INVALID_GAME', 'isHidden must be true or false.');
    }
    nextHidden = body.isHidden ? 1 : 0;
  }

  let nextHiddenFrom: string[] | null = null;
  if (body.hiddenFrom !== undefined) {
    if (!Array.isArray(body.hiddenFrom)) {
      throw new AppError(400, 'INVALID_GAME', 'hiddenFrom must be a list of account IDs.');
    }
    const people = await listPeople(env);
    const validIds = new Set(people.map((p) => p.id));
    const unique = new Set<string>();
    for (const rawId of body.hiddenFrom) {
      if (typeof rawId !== 'string' || !validIds.has(rawId)) {
        throw new AppError(400, 'INVALID_GAME', 'hiddenFrom contains an unknown person.');
      }
      unique.add(rawId);
    }
    nextHiddenFrom = [...unique];
  }

  const statements = [
    // Null means it wasn't sent, so it stays how it is.
    env.DB.prepare(
      `UPDATE arcade_games
       SET title = COALESCE(?, title), is_hidden = COALESCE(?, is_hidden), updated_at = ?
       WHERE id = ?`
    ).bind(
      nextTitle,
      nextHidden,
      Date.now(),
      gameId
    ),
  ];

  if (nextHiddenFrom !== null) {
    statements.push(env.DB.prepare('DELETE FROM arcade_hidden_from WHERE game_id = ?').bind(gameId));
    for (const accountId of nextHiddenFrom) {
      statements.push(
        env.DB.prepare(
          'INSERT OR IGNORE INTO arcade_hidden_from (game_id, account_id) VALUES (?, ?)'
        ).bind(gameId, accountId)
      );
    }
  }

  await env.DB.batch(statements);

  const updated = (await getGameRow(env, gameId)) ?? existing;
  return buildAdminGameView(env, updated, adminId);
}

/** Deletes a game and its file + cover (admin only). Blocked with GAME_HAS_SAVES if saves exist. */
export async function deleteGame(env: FilesEnv, gameId: string): Promise<void> {
  let current = await getGameRow(env, gameId);
  while (current) {
    const { file_id: fileId, cover_file_id: coverId } = current;
    const [gameFile, coverFile] = await Promise.all([
      getFileById(env, fileId),
      coverId ? getFileById(env, coverId) : null,
    ]);
    try {
      // A cover that just changed leaves the game in place, and its file then stops the batch.
      await env.DB.batch([
        env.DB.prepare('DELETE FROM arcade_games WHERE id = ? AND cover_file_id IS ?').bind(gameId, coverId),
        ...planDeleteFile(env, fileId).statements,
        ...(coverId ? planDeleteFile(env, coverId).statements : []),
      ]);
    } catch (err) {
      if (!isForeignKeyError(err)) throw err;
      current = await getGameRow(env, gameId);
      if (current?.cover_file_id === coverId) {
        throw new AppError(409, 'GAME_HAS_SAVES', 'This game has saves and cannot be deleted. Hide it instead.');
      }
      continue;
    }
    if (gameFile) await deleteFileObject(env, gameFile.r2Key);
    if (coverFile) await deleteFileObject(env, coverFile.r2Key);
    return;
  }
  throw new AppError(404, 'NOT_FOUND', 'That game could not be found.');
}

/** Sends a game file or cover picture if caller canPlay. */
export async function viewGameAsset(
  request: Request,
  env: FilesEnv,
  who: { id: string; role: 'admin' | 'kid' },
  gameId: string,
  asset: 'file' | 'cover'
): Promise<Response> {
  if (!(await canPlay(env, who, gameId))) {
    throw new AppError(404, 'NOT_FOUND', 'That game could not be found.');
  }
  const row = await getGameRow(env, gameId);
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'That game could not be found.');
  }
  const fileId = asset === 'file' ? row.file_id : row.cover_file_id;
  if (!fileId) {
    throw new AppError(404, 'NOT_FOUND', 'That picture could not be found.');
  }
  // Phones check back every time, so a hidden game or an old cover doesn't hang around.
  const response = await getFileResponse(request, env, fileId);
  const copy = new Response(response.body, response);
  copy.headers.set('cache-control', 'private, no-cache');
  return copy;
}

interface FavoriteBody {
  isFavorite?: unknown;
}

/** Sets or clears a game as favorite for the caller (must be allowed to play it). */
export async function setFavorite(
  request: Request,
  env: FilesEnv,
  who: { id: string; role: 'admin' | 'kid' },
  gameId: string
): Promise<void> {
  if (!(await canPlay(env, who, gameId))) {
    throw new AppError(404, 'NOT_FOUND', 'That game could not be found.');
  }
  const body = await readJson<FavoriteBody>(request);
  if (typeof body.isFavorite !== 'boolean') {
    throw new AppError(400, 'INVALID_GAME', 'isFavorite must be true or false.');
  }

  if (body.isFavorite) {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO arcade_favorites (account_id, game_id, created_at) VALUES (?, ?, ?)'
    )
      .bind(who.id, gameId, Date.now())
      .run();
  } else {
    await env.DB.prepare('DELETE FROM arcade_favorites WHERE account_id = ? AND game_id = ?')
      .bind(who.id, gameId)
      .run();
  }
}

/** Records the current timestamp as last played for the caller. */
export async function markPlayed(
  env: FilesEnv,
  who: { id: string; role: 'admin' | 'kid' },
  gameId: string
): Promise<void> {
  if (!(await canPlay(env, who, gameId))) {
    throw new AppError(404, 'NOT_FOUND', 'That game could not be found.');
  }
  await env.DB.prepare(
    `INSERT INTO arcade_recent (account_id, game_id, last_played_at)
     VALUES (?, ?, ?)
     ON CONFLICT (account_id, game_id) DO UPDATE SET last_played_at = excluded.last_played_at`
  )
    .bind(who.id, gameId, Date.now())
    .run();
}
