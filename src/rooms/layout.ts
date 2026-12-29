import { listOwnedItems } from '../coins/index.js';
import type { CoinsEnv } from '../coins/index.js';
import { AppError, readJson } from '../shared/http.js';

export const DEFAULT_ROOM_COLOR = 'sky';
export const DEFAULT_ROOM_WALLPAPER = 'wall-sky';
export const MAX_ROOM_THINGS = 60;
const MAX_COLOR_LENGTH = 32;
const INVISIBLE_OR_CONTROL_PATTERN = /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

export interface RoomThing {
  itemId: string;
  x: number;
  y: number;
  size: number;
  order: number;
}

export interface RoomLayoutRow {
  account_id: string;
  color: string;
  wallpaper: string;
  things_json: string;
  updated_at: number;
}

export interface RoomLayout {
  color: string;
  wallpaper: string;
  things: RoomThing[];
}

function parseColor(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_ROOM', 'Room color must be text.');
  }
  const color = raw.trim();
  if (!color || color.length > MAX_COLOR_LENGTH || INVISIBLE_OR_CONTROL_PATTERN.test(color)) {
    throw new AppError(400, 'INVALID_ROOM', 'Room color must be 1 to 32 visible characters.');
  }
  return color;
}

function parseItemRef(raw: unknown, label: string): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_ROOM', `${label} must be text.`);
  }
  const id = raw.trim();
  if (!id || INVISIBLE_OR_CONTROL_PATTERN.test(id)) {
    throw new AppError(400, 'INVALID_ROOM', `${label} is missing.`);
  }
  return id;
}

function parseThings(raw: unknown): RoomThing[] {
  if (!Array.isArray(raw)) {
    throw new AppError(400, 'INVALID_ROOM', 'Decorations must be a list.');
  }
  if (raw.length > MAX_ROOM_THINGS) {
    throw new AppError(409, 'TOO_MANY', `A room can hold at most ${MAX_ROOM_THINGS} decorations.`);
  }

  return raw.map((item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new AppError(400, 'INVALID_ROOM', 'Each decoration must be a valid object.');
    }
    const entry = item as Record<string, unknown>;
    const itemId = parseItemRef(entry.itemId, 'Decoration itemId');
    if (
      typeof entry.x !== 'number' || !Number.isFinite(entry.x) ||
      typeof entry.y !== 'number' || !Number.isFinite(entry.y) ||
      typeof entry.size !== 'number' || !Number.isFinite(entry.size) || entry.size <= 0 ||
      typeof entry.order !== 'number' || !Number.isFinite(entry.order)
    ) {
      throw new AppError(400, 'INVALID_ROOM', 'Each decoration needs valid x, y, positive size, and order.');
    }
    // Strip any client-sent price, name, or owner fields.
    return {
      itemId,
      x: entry.x,
      y: entry.y,
      size: entry.size,
      order: entry.order,
    };
  });
}

/** Reads a room layout or returns defaults without writing anything. */
export async function getRoomLayout(env: CoinsEnv, accountId: string): Promise<RoomLayout> {
  const row = await env.DB.prepare(
    'SELECT account_id, color, wallpaper, things_json, updated_at FROM rooms WHERE account_id = ?'
  )
    .bind(accountId)
    .first<RoomLayoutRow>();

  if (!row) {
    return {
      color: DEFAULT_ROOM_COLOR,
      wallpaper: DEFAULT_ROOM_WALLPAPER,
      things: [],
    };
  }

  let things: RoomThing[] = [];
  try {
    const parsed = JSON.parse(row.things_json);
    if (Array.isArray(parsed)) things = parsed as RoomThing[];
  } catch {
    things = [];
  }

  return {
    color: row.color,
    wallpaper: row.wallpaper,
    things,
  };
}

interface PutRoomBody {
  color?: unknown;
  wallpaper?: unknown;
  things?: unknown;
}

/**
 * Validates and saves the caller's room layout.
 * Checks every item with ONE listOwnedItems call.
 */
export async function saveRoomLayout(
  request: Request,
  env: CoinsEnv,
  accountId: string
): Promise<RoomLayout> {
  const body = await readJson<PutRoomBody>(request);
  const color = parseColor(body.color);
  const wallpaper = parseItemRef(body.wallpaper, 'Wallpaper');
  const things = parseThings(body.things);

  const owned = await listOwnedItems(env, accountId);
  const ownedWallpapers = new Set(owned.filter((i) => i.kind === 'wallpaper').map((i) => i.id));
  const ownedDecorations = new Set(owned.filter((i) => i.kind === 'decoration').map((i) => i.id));

  if (!ownedWallpapers.has(wallpaper)) {
    throw new AppError(403, 'NOT_YOUR_ITEM', 'You do not own that wallpaper.');
  }
  for (const thing of things) {
    if (!ownedDecorations.has(thing.itemId)) {
      throw new AppError(403, 'NOT_YOUR_ITEM', 'You do not own one of those decorations.');
    }
  }

  const now = Date.now();
  const thingsJson = JSON.stringify(things);
  await env.DB.prepare(
    `INSERT INTO rooms (account_id, color, wallpaper, things_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (account_id) DO UPDATE SET
       color = excluded.color,
       wallpaper = excluded.wallpaper,
       things_json = excluded.things_json,
       updated_at = excluded.updated_at`
  )
    .bind(accountId, color, wallpaper, thingsJson, now)
    .run();

  return { color, wallpaper, things };
}
