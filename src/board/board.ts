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
import { planNotice } from '../notices/index.js';
import type { NoticesEnv } from '../notices/index.js';
import type { D1PreparedStatement } from '../shared/db.js';
import { whoHasFeature } from '../switches/index.js';
import { AppError, readJson } from '../shared/http.js';

export type BoardDepsEnv = DrawingsEnv & NoticesEnv;

const PAGE_SIZE = 30;
const MAX_ID_LENGTH = 64;
const MAX_TEXT_LENGTH = 1000;
const MAX_EMOJI_LENGTH = 32;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const DECIMAL_INT_PATTERN = /^\d+$/;
const INVISIBLE_OR_CONTROL_PATTERN = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

export interface BoardPostRow {
  id: string;
  account_id: string;
  text: string;
  file_id: string | null;
  drawing_id: string | null;
  had_drawing: number;
  created_at: number;
}

export interface BoardReactionRow {
  post_id: string;
  account_id: string;
  emoji: string;
}

export interface BoardPostView {
  id: string;
  accountId: string;
  text: string;
  hasPicture: boolean;
  pictureGone: boolean;
  drawingId: string | null;
  reactions: Array<{ accountId: string; emoji: string }>;
  createdAt: number;
}

function parsePostId(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_POST', 'Post id must be text.');
  }
  const id = raw.trim();
  if (!id || id.length > MAX_ID_LENGTH || !SAFE_ID_PATTERN.test(id)) {
    throw new AppError(400, 'INVALID_POST', 'Post id must use letters, numbers, dashes, or underscores.');
  }
  if (id.toLowerCase() === 'read') {
    throw new AppError(400, 'INVALID_POST', 'That post id is reserved.');
  }
  return id;
}

function parseOptionalText(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_POST', 'Post text must be text.');
  }
  const text = raw.replace(/\r\n?/g, '\n').trim();
  // Counts an emoji as one, the same as Chat does.
  if ([...text].length > MAX_TEXT_LENGTH || INVISIBLE_OR_CONTROL_PATTERN.test(text)) {
    throw new AppError(400, 'INVALID_POST', `Post text must be at most ${MAX_TEXT_LENGTH} visible characters.`);
  }
  return text;
}

function parseEmoji(raw: unknown): string | null {
  if (raw === null) return null;
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_REACTION', 'Reaction must be an emoji or null.');
  }
  const emoji = raw.trim();
  if (!emoji || emoji.length > MAX_EMOJI_LENGTH || /\s/.test(emoji) || INVISIBLE_OR_CONTROL_PATTERN.test(emoji)) {
    throw new AppError(400, 'INVALID_REACTION', 'Please choose a valid emoji.');
  }
  return emoji;
}

function withPrivateNoCache(response: Response): Response {
  const copy = new Response(response.body, response);
  copy.headers.set('cache-control', 'private, no-cache');
  return copy;
}

function bumpRevStmt(env: BoardDepsEnv) {
  return env.DB.prepare('UPDATE board_state SET rev = rev + 1 WHERE id = 1');
}

async function getCurrentRev(env: BoardDepsEnv): Promise<number> {
  const row = await env.DB.prepare('SELECT rev FROM board_state WHERE id = 1').first<{ rev: number }>();
  return row?.rev ?? 0;
}

async function getPostRow(env: BoardDepsEnv, postId: string): Promise<BoardPostRow | null> {
  return env.DB.prepare(
    `SELECT id, account_id, text, file_id, drawing_id, had_drawing, created_at
     FROM board_posts
     WHERE id = ?`
  )
    .bind(postId)
    .first<BoardPostRow>();
}

async function loadReactionsByPost(
  env: BoardDepsEnv,
  postIds: string[]
): Promise<Map<string, Array<{ accountId: string; emoji: string }>>> {
  const map = new Map<string, Array<{ accountId: string; emoji: string }>>();
  if (postIds.length === 0) return map;

  const placeholders = postIds.map(() => '?').join(', ');
  const { results } = await env.DB.prepare(
    `SELECT post_id, account_id, emoji
     FROM board_reactions
     WHERE post_id IN (${placeholders})
     ORDER BY updated_at ASC, account_id ASC`
  )
    .bind(...postIds)
    .all<BoardReactionRow>();

  for (const row of results) {
    const list = map.get(row.post_id) ?? [];
    list.push({ accountId: row.account_id, emoji: row.emoji });
    map.set(row.post_id, list);
  }
  return map;
}

async function hydratePostViews(env: BoardDepsEnv, rows: BoardPostRow[]): Promise<BoardPostView[]> {
  const reactionsMap = await loadReactionsByPost(
    env,
    rows.map((r) => r.id)
  );

  return Promise.all(rows.map(async (row) => {
    let hasPicture = row.file_id !== null;
    let pictureGone = false;

    if (row.had_drawing === 1) {
      if (row.drawing_id === null) {
        hasPicture = false;
        pictureGone = true;
      } else {
        const drawing = await getDrawing(env, row.drawing_id);
        if (!drawing || !drawing.isShared) {
          hasPicture = false;
          pictureGone = true;
        } else {
          hasPicture = true;
        }
      }
    }

    return {
      id: row.id,
      accountId: row.account_id,
      text: row.text,
      hasPicture,
      pictureGone,
      drawingId: pictureGone ? null : row.drawing_id,
      reactions: reactionsMap.get(row.id) ?? [],
      createdAt: row.created_at,
    };
  }));
}

async function getHydratedPost(env: BoardDepsEnv, postId: string): Promise<BoardPostView | null> {
  const row = await getPostRow(env, postId);
  if (!row) return null;
  const [view] = await hydratePostViews(env, [row]);
  return view;
}

/**
 * Lists up to 30 newest posts.
 * If ?rev= matches the current board revision, returns { changed: false } without loading posts.
 */
export async function listBoard(
  request: Request,
  env: BoardDepsEnv
): Promise<{ changed: false } | { changed: true; posts: BoardPostView[]; rev: number }> {
  const url = new URL(request.url);
  const revParam = url.searchParams.get('rev');
  const beforeParam = url.searchParams.get('before');
  const currentRev = await getCurrentRev(env);

  if (revParam !== null && beforeParam === null) {
    const trimmed = revParam.trim();
    if (DECIMAL_INT_PATTERN.test(trimmed) && Number(trimmed) === currentRev) {
      return { changed: false };
    }
  }

  let rows: BoardPostRow[];
  if (beforeParam !== null && beforeParam.trim() !== '') {
    const trimmed = beforeParam.trim();
    if (!DECIMAL_INT_PATTERN.test(trimmed)) {
      throw new AppError(400, 'INVALID_POST', 'before must be a valid timestamp.');
    }
    const { results } = await env.DB.prepare(
      `SELECT id, account_id, text, file_id, drawing_id, had_drawing, created_at
       FROM board_posts
       WHERE created_at < ?
       ORDER BY created_at DESC, id DESC
       LIMIT ?`
    )
      .bind(Number(trimmed), PAGE_SIZE)
      .all<BoardPostRow>();
    rows = results;
  } else {
    const { results } = await env.DB.prepare(
      `SELECT id, account_id, text, file_id, drawing_id, had_drawing, created_at
       FROM board_posts
       ORDER BY created_at DESC, id DESC
       LIMIT ?`
    )
      .bind(PAGE_SIZE)
      .all<BoardPostRow>();
    rows = results;
  }

  const posts = await hydratePostViews(env, rows);
  return { changed: true, posts, rev: currentRev };
}

interface CreatePostJsonBody {
  id?: unknown;
  text?: unknown;
  drawingId?: unknown;
}

/** The post already saved under this id, null if there isn't one, or NOT_FOUND if it's somebody else's. */
async function findMyPost(env: BoardDepsEnv, id: string, accountId: string): Promise<BoardPostView | null> {
  const row = await getPostRow(env, id);
  if (!row) return null;
  if (row.account_id !== accountId) {
    throw new AppError(404, 'NOT_FOUND', 'That post could not be found.');
  }
  const [view] = await hydratePostViews(env, [row]);
  return view;
}

/** Creates a board post. A photo has its id in the address. Everything else has it in the JSON. */
export async function createPost(
  request: Request,
  env: BoardDepsEnv,
  accountId: string
): Promise<BoardPostView> {
  const params = new URL(request.url).searchParams;

  if (!params.has('id')) {
    const body = await readJson<CreatePostJsonBody>(request);
    const id = parsePostId(body.id);
    const text = parseOptionalText(body.text);

    let drawingId: string | null = null;
    if (body.drawingId !== undefined && body.drawingId !== null) {
      if (typeof body.drawingId !== 'string' || !body.drawingId.trim()) {
        throw new AppError(400, 'INVALID_POST', 'Drawing id must be text.');
      }
      drawingId = body.drawingId.trim();
    }

    if (!text && !drawingId) {
      throw new AppError(400, 'INVALID_POST', 'A post needs text, a photo, or a drawing.');
    }

    const existing = await findMyPost(env, id, accountId);
    if (existing) return existing;

    if (drawingId !== null) {
      const drawing = await getDrawing(env, drawingId);
      if (!drawing) {
        throw new AppError(404, 'NOT_FOUND', 'That drawing could not be found.');
      }
      if (drawing.accountId !== accountId) {
        throw new AppError(403, 'NOT_YOUR_DRAWING', 'You can only post your own drawings.');
      }
    }

    const share = drawingId !== null ? planShareDrawing(env, drawingId).statements : [];
    return savePost(env, { id, accountId, text, fileId: null, drawingId }, share);
  }

  const id = parsePostId(params.get('id'));
  const text = parseOptionalText(params.get('text'));

  // Double-tap check BEFORE uploading.
  const existing = await findMyPost(env, id, accountId);
  if (existing) return existing;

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
  return savePost(env, { id, accountId, text, fileId: file.id, drawingId: null }, planCommitFile(env, file.id).statements);
}

interface NewPost {
  id: string;
  accountId: string;
  text: string;
  fileId: string | null;
  drawingId: string | null;
}

/**
 * Saves the post, `alongside`, the new rev, and everyone's dot together, or none of them. A used
 * id stops the whole batch, so a double tap can't keep a second photo or light a dot twice.
 */
async function savePost(
  env: BoardDepsEnv,
  post: NewPost,
  alongside: D1PreparedStatement[]
): Promise<BoardPostView> {
  const { id, accountId, text, fileId, drawingId } = post;
  const to = (await whoHasFeature(env, 'board')).filter((personId) => personId !== accountId);
  const notice =
    to.length > 0 ? planNotice(env, { to, kind: 'board', feature: 'board', key: 'board' }).statements : [];

  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO board_posts (id, account_id, text, file_id, drawing_id, had_drawing, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(id, accountId, text, fileId, drawingId, drawingId !== null ? 1 : 0, Date.now()),
      ...alongside,
      bumpRevStmt(env),
      ...notice,
    ]);
  } catch (err) {
    const raced = await findMyPost(env, id, accountId);
    if (raced) return raced;
    throw err;
  }

  const saved = await findMyPost(env, id, accountId);
  if (!saved) throw new AppError(404, 'NOT_FOUND', 'That post could not be found.');
  return saved;
}

/** Deletes a post (writer or admin). Family photo is deleted with the post. */
export async function deletePost(
  env: BoardDepsEnv,
  postId: string,
  who: { id: string; role: 'admin' | 'kid' }
): Promise<void> {
  const existing = await getPostRow(env, postId);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'That post could not be found.');
  }
  if (who.role !== 'admin' && existing.account_id !== who.id) {
    throw new AppError(404, 'NOT_FOUND', 'That post could not be found.');
  }

  if (existing.file_id !== null) {
    const file = await getFileById(env, existing.file_id);
    const [deleteResult] = await env.DB.batch([
      env.DB.prepare('DELETE FROM board_posts WHERE id = ?').bind(postId),
      ...planDeleteFile(env, existing.file_id).statements,
      bumpRevStmt(env),
    ]);
    if ((deleteResult?.meta?.changes ?? 0) === 1 && file?.r2Key) {
      await deleteFileObject(env, file.r2Key);
    }
    return;
  }

  const [deleteResult] = await env.DB.batch([
    env.DB.prepare('DELETE FROM board_posts WHERE id = ?').bind(postId),
    bumpRevStmt(env),
  ]);
  if ((deleteResult?.meta?.changes ?? 0) === 0) {
    throw new AppError(404, 'NOT_FOUND', 'That post could not be found.');
  }
}

interface ReactionBody {
  emoji?: unknown;
}

/** Sets or clears the caller's single emoji reaction on a post. */
export async function setReaction(
  request: Request,
  env: BoardDepsEnv,
  postId: string,
  accountId: string
): Promise<BoardPostView> {
  const existing = await getPostRow(env, postId);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'That post could not be found.');
  }

  const body = await readJson<ReactionBody>(request);
  const emoji = parseEmoji(body.emoji);

  if (emoji === null) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM board_reactions WHERE post_id = ? AND account_id = ?').bind(postId, accountId),
      bumpRevStmt(env),
    ]);
  } else {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO board_reactions (post_id, account_id, emoji, updated_at)
         SELECT id, ?, ?, ? FROM board_posts WHERE id = ?
         ON CONFLICT (post_id, account_id) DO UPDATE SET
           emoji = excluded.emoji,
           updated_at = excluded.updated_at`
      ).bind(accountId, emoji, Date.now(), postId),
      bumpRevStmt(env),
    ]);
  }

  const updated = await getHydratedPost(env, postId);
  if (!updated) throw new AppError(404, 'NOT_FOUND', 'That post could not be found.');
  return updated;
}

/** Sends a post's uploaded photo or shared drawing. */
export async function viewPostPicture(
  request: Request,
  env: BoardDepsEnv,
  postId: string
): Promise<Response> {
  const post = await getPostRow(env, postId);
  if (!post) {
    throw new AppError(404, 'NOT_FOUND', 'That picture could not be found.');
  }

  if (post.file_id !== null) {
    const response = await getFileResponse(request, env, post.file_id);
    return withPrivateNoCache(response);
  }

  if (post.drawing_id !== null) {
    const drawing = await getDrawing(env, post.drawing_id);
    if (!drawing || !drawing.isShared) {
      throw new AppError(404, 'NOT_FOUND', 'That picture could not be found.');
    }
    return respondWithDrawing(request, env, post.drawing_id);
  }

  throw new AppError(404, 'NOT_FOUND', 'That picture could not be found.');
}
