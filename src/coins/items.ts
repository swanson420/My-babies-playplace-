import { planCommitFile, uploadPendingFile } from '../files/index.js';
import type { FilesEnv } from '../files/index.js';
import { AppError, readJson } from '../shared/http.js';
import { getBalance } from './ledger.js';
import {
  MAX_ITEM_ID_LENGTH,
  MAX_ITEM_NAME_LENGTH,
  MAX_ITEM_PRICE,
  MIN_ITEM_PRICE,
  STARTING_COINS,
  getDayKey,
} from './settings.js';
import type { TimeZoneEnv } from './settings.js';

export type ItemKind = 'wallpaper' | 'decoration';

export interface ItemRow {
  id: string;
  name: string;
  kind: ItemKind;
  price: number;
  art: string | null;
  file_id: string | null;
  is_for_sale: number;
  created_at: number;
  updated_at: number;
}

export interface OwnedItemView {
  id: string;
  name: string;
  kind: ItemKind;
  art: string | null;
  hasPicture: boolean;
}

export interface ShopItemView extends OwnedItemView {
  price: number;
  isForSale: boolean;
  isOwned: boolean;
}

export interface ItemsEnv extends FilesEnv, TimeZoneEnv {}

const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const DECIMAL_INT_PATTERN = /^\d+$/;
const INVISIBLE_OR_CONTROL_PATTERN = /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

function toOwnedItemView(row: ItemRow): OwnedItemView {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    art: row.art,
    hasPicture: row.file_id !== null,
  };
}

function toShopItemView(row: ItemRow, isOwned: boolean): ShopItemView {
  return {
    ...toOwnedItemView(row),
    price: row.price,
    isForSale: row.is_for_sale === 1,
    isOwned,
  };
}

function parseItemId(raw: string | null): string {
  const id = (raw ?? '').trim();
  if (!id || id.length > MAX_ITEM_ID_LENGTH || !SAFE_ID_PATTERN.test(id)) {
    throw new AppError(400, 'INVALID_ITEM', 'Item id must use letters, numbers, dashes, or underscores.');
  }
  return id;
}

function parseItemName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'INVALID_ITEM', 'Item name must be text.');
  }
  const name = raw.trim();
  if (!name || name.length > MAX_ITEM_NAME_LENGTH || INVISIBLE_OR_CONTROL_PATTERN.test(name)) {
    throw new AppError(400, 'INVALID_ITEM', 'Item name must be 1 to 64 visible characters.');
  }
  return name;
}

function parseItemKind(raw: unknown): ItemKind {
  if (raw !== 'wallpaper' && raw !== 'decoration') {
    throw new AppError(400, 'INVALID_ITEM', 'Item kind must be wallpaper or decoration.');
  }
  return raw;
}

function parseItemPrice(raw: unknown): number {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!DECIMAL_INT_PATTERN.test(trimmed)) {
      throw new AppError(400, 'INVALID_ITEM', 'Item price must be a whole number from 0 to 1000.');
    }
    value = Number(trimmed);
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < MIN_ITEM_PRICE || value > MAX_ITEM_PRICE) {
    throw new AppError(400, 'INVALID_ITEM', 'Item price must be a whole number from 0 to 1000.');
  }
  return value;
}

export async function getItemRow(env: ItemsEnv, itemId: string): Promise<ItemRow | null> {
  return env.DB.prepare(
    `SELECT id, name, kind, price, art, file_id, is_for_sale, created_at, updated_at
     FROM shop_items
     WHERE id = ?`
  )
    .bind(itemId)
    .first<ItemRow>();
}

export async function isItemOwnedBy(env: ItemsEnv, accountId: string, item: ItemRow): Promise<boolean> {
  if (item.price === 0) return true;
  const row = await env.DB.prepare(
    'SELECT 1 AS found FROM owned_items WHERE account_id = ? AND item_id = ?'
  )
    .bind(accountId, item.id)
    .first<{ found: number }>();
  return row !== null;
}

/** Public export: every item an account can use, including free ones. */
export async function listOwnedItems(env: ItemsEnv, accountId: string): Promise<OwnedItemView[]> {
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.name, s.kind, s.price, s.art, s.file_id, s.is_for_sale, s.created_at, s.updated_at
     FROM shop_items s
     LEFT JOIN owned_items o ON o.item_id = s.id AND o.account_id = ?
     WHERE s.price = 0 OR o.item_id IS NOT NULL
     ORDER BY s.price ASC, s.name ASC`
  )
    .bind(accountId)
    .all<ItemRow>();
  return results.map(toOwnedItemView);
}

/** Lists shop items for GET /coins/items. Kids only see items that are for sale or owned. */
export async function listShopItems(
  env: ItemsEnv,
  who: { id: string; role: 'admin' | 'kid' }
): Promise<ShopItemView[]> {
  const query =
    who.role === 'admin'
      ? `SELECT s.id, s.name, s.kind, s.price, s.art, s.file_id, s.is_for_sale, s.created_at, s.updated_at,
                CASE WHEN s.price = 0 OR o.item_id IS NOT NULL THEN 1 ELSE 0 END AS is_owned
         FROM shop_items s
         LEFT JOIN owned_items o ON o.item_id = s.id AND o.account_id = ?
         ORDER BY s.price ASC, s.name ASC`
      : `SELECT s.id, s.name, s.kind, s.price, s.art, s.file_id, s.is_for_sale, s.created_at, s.updated_at,
                CASE WHEN s.price = 0 OR o.item_id IS NOT NULL THEN 1 ELSE 0 END AS is_owned
         FROM shop_items s
         LEFT JOIN owned_items o ON o.item_id = s.id AND o.account_id = ?
         WHERE s.is_for_sale = 1 OR s.price = 0 OR o.item_id IS NOT NULL
         ORDER BY s.price ASC, s.name ASC`;

  const { results } = await env.DB.prepare(query)
    .bind(who.id)
    .all<ItemRow & { is_owned: number }>();

  return results.map((row) => toShopItemView(row, row.is_owned === 1));
}

/**
 * Atomically charges coins and grants ownership in one D1 batch.
 * Statement 1 checks price > 0, is_for_sale = 1, not already owned, and balance >= price.
 * Statement 2 inserts into owned_items only if Statement 1's specific ledger row was inserted.
 */
export async function buyItem(
  env: ItemsEnv,
  accountId: string,
  itemId: string
): Promise<{ balance: number; item: ShopItemView }> {
  const item = await getItemRow(env, itemId);
  if (!item) {
    throw new AppError(404, 'NOT_FOUND', 'That item could not be found.');
  }
  if (item.price === 0 || (await isItemOwnedBy(env, accountId, item))) {
    throw new AppError(409, 'ALREADY_OWNED', 'You already own that item.');
  }
  if (item.is_for_sale !== 1) {
    throw new AppError(409, 'NOT_FOR_SALE', 'That item is not for sale right now.');
  }

  const now = Date.now();
  const dayKey = getDayKey(now, env);
  const ledgerId = crypto.randomUUID();
  const source = `buy:${item.id}`;

  const [, grantResult] = await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO coin_ledger (id, account_id, amount, source, day_key, created_at)
       SELECT ?, ?, -i.price, ?, ?, ?
       FROM shop_items i
       WHERE i.id = ?
         AND i.is_for_sale = 1
         AND i.price > 0
         AND NOT EXISTS (
           SELECT 1 FROM owned_items o WHERE o.account_id = ? AND o.item_id = i.id
         )
         AND (? + COALESCE((SELECT SUM(amount) FROM coin_ledger WHERE account_id = ?), 0)) >= i.price`
    ).bind(
      ledgerId,
      accountId,
      source,
      dayKey,
      now,
      item.id,
      accountId,
      STARTING_COINS,
      accountId
    ),
    env.DB.prepare(
      `INSERT OR IGNORE INTO owned_items (account_id, item_id, purchased_at)
       SELECT ?, i.id, ?
       FROM shop_items i
       WHERE i.id = ?
         AND EXISTS (
           SELECT 1 FROM coin_ledger l
           WHERE l.id = ? AND l.account_id = ? AND l.source = ? AND l.amount = -i.price
         )`
    ).bind(accountId, now, item.id, ledgerId, accountId, source),
  ]);

  if ((grantResult.meta.changes ?? 0) === 1) {
    const balance = await getBalance(env, accountId);
    const fresh = (await getItemRow(env, item.id)) ?? item;
    return { balance, item: toShopItemView(fresh, true) };
  }

  // Re-check why the atomic batch declined so we return the exact error code.
  const latest = await getItemRow(env, item.id);
  if (!latest) {
    throw new AppError(404, 'NOT_FOUND', 'That item could not be found.');
  }
  if (latest.price === 0 || (await isItemOwnedBy(env, accountId, latest))) {
    throw new AppError(409, 'ALREADY_OWNED', 'You already own that item.');
  }
  if (latest.is_for_sale !== 1) {
    throw new AppError(409, 'NOT_FOR_SALE', 'That item is not for sale right now.');
  }
  throw new AppError(409, 'NOT_ENOUGH_COINS', 'You do not have enough coins for that item.');
}

/**
 * Adds a new shop item with an uploaded picture (admin only).
 * Checks the double-tap id before uploading the picture.
 */
export async function createItem(
  request: Request,
  env: ItemsEnv,
  adminId: string
): Promise<ShopItemView> {
  const url = new URL(request.url);
  const id = parseItemId(url.searchParams.get('id'));
  const name = parseItemName(url.searchParams.get('name'));
  const kind = parseItemKind(url.searchParams.get('kind'));
  const price = parseItemPrice(url.searchParams.get('price'));

  // Double-tap check before uploading.
  const existing = await getItemRow(env, id);
  if (existing) {
    return toShopItemView(existing, await isItemOwnedBy(env, adminId, existing));
  }

  const file = await uploadPendingFile(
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

  const now = Date.now();
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO shop_items (id, name, kind, price, art, file_id, is_for_sale, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, ?, 1, ?, ?)`
      ).bind(id, name, kind, price, file.id, now, now),
      ...planCommitFile(env, file.id).statements,
    ]);
  } catch (err) {
    // Handle concurrent double-tap race: return the already-saved item if it now exists.
    const saved = await getItemRow(env, id);
    if (saved) {
      return toShopItemView(saved, await isItemOwnedBy(env, adminId, saved));
    }
    throw err;
  }

  const created = await getItemRow(env, id);
  if (!created) {
    throw new AppError(500, 'SERVER_ERROR', 'Could not save that item.');
  }
  return toShopItemView(created, await isItemOwnedBy(env, adminId, created));
}

interface UpdateItemBody {
  name?: unknown;
  price?: unknown;
  isForSale?: unknown;
}

/** Updates an existing shop item (admin only). Items are never deleted. */
export async function updateItem(
  request: Request,
  env: ItemsEnv,
  adminId: string,
  itemId: string
): Promise<ShopItemView> {
  const existing = await getItemRow(env, itemId);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'That item could not be found.');
  }

  const body = await readJson<UpdateItemBody>(request);
  const nextName = body.name === undefined ? existing.name : parseItemName(body.name);
  const nextPrice = body.price === undefined ? existing.price : parseItemPrice(body.price);

  let nextForSale = existing.is_for_sale;
  if (body.isForSale !== undefined) {
    if (typeof body.isForSale !== 'boolean') {
      throw new AppError(400, 'INVALID_ITEM', 'isForSale must be true or false.');
    }
    nextForSale = body.isForSale ? 1 : 0;
  }

  await env.DB.prepare(
    `UPDATE shop_items
     SET name = ?, price = ?, is_for_sale = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(nextName, nextPrice, nextForSale, Date.now(), itemId)
    .run();

  const updated = (await getItemRow(env, itemId)) ?? existing;
  const isOwned = await isItemOwnedBy(env, adminId, updated);
  return toShopItemView(updated, isOwned);
}
