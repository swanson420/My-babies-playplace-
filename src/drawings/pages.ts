import type { D1Database } from '../shared/db.js';
import { AppError, readJson } from '../shared/http.js';

export interface StickerItem {
  sticker: string;
  x: number;
  y: number;
  size: number;
  rotation: number;
}

export interface PageRow {
  id: string;
  account_id: string;
  title: string;
  stickers_json: string;
  created_at: number;
  updated_at: number;
}

export interface PageView {
  id: string;
  accountId: string;
  title: string;
  stickers: StickerItem[];
  createdAt: number;
  updatedAt: number;
}

const MAX_PAGE_ID_LENGTH = 64;
const MAX_PAGE_TITLE_LENGTH = 80;
const MAX_STICKER_NAME_LENGTH = 64;
const MAX_STICKERS_PER_PAGE = 100;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const INVISIBLE_OR_CONTROL_PATTERN = /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

function toPageView(row: PageRow): PageView {
  let stickers: StickerItem[] = [];
  try {
    const parsed = JSON.parse(row.stickers_json);
    if (Array.isArray(parsed)) stickers = parsed as StickerItem[];
  } catch {
    stickers = [];
  }
  return {
    id: row.id,
    accountId: row.account_id,
    title: row.title,
    stickers,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parsePageId(raw: string): string {
  const id = raw.trim();
  if (!id || id.length > MAX_PAGE_ID_LENGTH || !SAFE_ID_PATTERN.test(id)) {
    throw new AppError(400, 'INVALID_PAGE', 'Page id must use letters, numbers, dashes, or underscores.');
  }
  return id;
}

function parsePageTitle(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_PAGE', 'Page title must be text.');
  }
  const title = raw.trim();
  if (!title || title.length > MAX_PAGE_TITLE_LENGTH || INVISIBLE_OR_CONTROL_PATTERN.test(title)) {
    throw new AppError(400, 'INVALID_PAGE', 'Page title must be 1 to 80 visible characters.');
  }
  return title;
}

function parseStickers(raw: unknown): StickerItem[] {
  if (!Array.isArray(raw)) {
    throw new AppError(400, 'INVALID_PAGE', 'Stickers must be a list.');
  }
  if (raw.length > MAX_STICKERS_PER_PAGE) {
    throw new AppError(400, 'INVALID_PAGE', `A page can hold at most ${MAX_STICKERS_PER_PAGE} stickers.`);
  }

  return raw.map((item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new AppError(400, 'INVALID_PAGE', 'Each sticker must be a valid object.');
    }
    const entry = item as Record<string, unknown>;
    if (typeof entry.sticker !== 'string') {
      throw new AppError(400, 'INVALID_PAGE', 'Each sticker needs a sticker name.');
    }
    const sticker = entry.sticker.trim();
    if (!sticker || sticker.length > MAX_STICKER_NAME_LENGTH || INVISIBLE_OR_CONTROL_PATTERN.test(sticker)) {
      throw new AppError(400, 'INVALID_PAGE', 'Each sticker needs a visible name (1 to 64 characters).');
    }
    if (
      typeof entry.x !== 'number' || !Number.isFinite(entry.x) ||
      typeof entry.y !== 'number' || !Number.isFinite(entry.y) ||
      typeof entry.size !== 'number' || !Number.isFinite(entry.size) || entry.size <= 0 ||
      typeof entry.rotation !== 'number' || !Number.isFinite(entry.rotation)
    ) {
      throw new AppError(400, 'INVALID_PAGE', 'Each sticker needs valid x, y, positive size, and rotation.');
    }
    return {
      sticker,
      x: entry.x,
      y: entry.y,
      size: entry.size,
      rotation: entry.rotation,
    };
  });
}

async function getPageRow(env: { DB: D1Database }, pageId: string): Promise<PageRow | null> {
  return env.DB.prepare(
    `SELECT id, account_id, title, stickers_json, created_at, updated_at
     FROM sticker_pages
     WHERE id = ?`
  )
    .bind(pageId)
    .first<PageRow>();
}

/** Lists sticker pages owned by accountId. */
export async function listMyPages(env: { DB: D1Database }, accountId: string): Promise<PageView[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, account_id, title, stickers_json, created_at, updated_at
     FROM sticker_pages
     WHERE account_id = ?
     ORDER BY updated_at DESC, id ASC`
  )
    .bind(accountId)
    .all<PageRow>();
  return results.map(toPageView);
}

interface PutPageBody {
  title?: unknown;
  stickers?: unknown;
}

/** Creates a new sticker page or updates an existing one owned by accountId. */
export async function savePage(
  request: Request,
  env: { DB: D1Database },
  accountId: string,
  rawPageId: string
): Promise<PageView> {
  const pageId = parsePageId(rawPageId);
  const body = await readJson<PutPageBody>(request);
  const title = parsePageTitle(body.title);
  const stickers = parseStickers(body.stickers);

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO sticker_pages (id, account_id, title, stickers_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       title = excluded.title, stickers_json = excluded.stickers_json, updated_at = excluded.updated_at
     WHERE account_id = excluded.account_id`
  )
    .bind(pageId, accountId, title, JSON.stringify(stickers), now, now)
    .run();

  const saved = await getPageRow(env, pageId);
  if (!saved || saved.account_id !== accountId) {
    throw new AppError(404, 'NOT_FOUND', 'That page could not be found.');
  }
  return toPageView(saved);
}

/** Deletes a sticker page owned by accountId. */
export async function deletePage(
  env: { DB: D1Database },
  accountId: string,
  rawPageId: string
): Promise<void> {
  const pageId = parsePageId(rawPageId);
  const result = await env.DB.prepare(
    'DELETE FROM sticker_pages WHERE id = ? AND account_id = ?'
  )
    .bind(pageId, accountId)
    .run();

  if ((result.meta.changes ?? 0) === 0) {
    throw new AppError(404, 'NOT_FOUND', 'That page could not be found.');
  }
}
